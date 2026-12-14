package auth

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPostgresMigrationsAndSessions(t *testing.T) {
	dsn := os.Getenv("CHROMASTONE_AUTH_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CHROMASTONE_AUTH_TEST_DATABASE_URL to an isolated PostgreSQL test database")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	admin, err := openStore(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.pool.Close()
	schema := "auth_test_" + strings.ToLower(strings.ReplaceAll(nonce()[:12], "-", "_"))
	name := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.pool.Exec(ctx, "CREATE SCHEMA "+name); err != nil {
		t.Fatal("create isolated test schema", err)
	}
	defer func() {
		cleanup, finish := context.WithTimeout(context.Background(), 5*time.Second)
		defer finish()
		if _, err := admin.pool.Exec(cleanup, "DROP SCHEMA "+name+" CASCADE"); err != nil {
			t.Error("remove test schema", err)
		}
	}()
	cfg := admin.pool.Config()
	cfg.ConnConfig.RuntimeParams["search_path"] = name
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal("open test pool")
	}
	defer pool.Close()
	db := &postgres{pool}

	results := make(chan error, 8)
	for range 2 {
		go func() { results <- db.migrate(ctx) }()
	}
	for range 2 {
		if err := <-results; err != nil {
			t.Fatal("concurrent migrate", err)
		}
	}

	tokens := make([][]byte, cap(results))
	account := user{GitHubID: 515, Login: "initial"}
	for i := range tokens {
		tokens[i] = hash(nonce())
		go func(token []byte) {
			results <- db.signIn(ctx, account, nil, token, time.Now().Add(time.Hour))
		}(tokens[i])
	}
	for range tokens {
		if err := <-results; err != nil {
			t.Fatal("concurrent user upsert", err)
		}
	}
	var users int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM auth_users").Scan(&users); err != nil || users != 1 {
		t.Fatal("expected one account", users, err)
	}
	before, err := db.find(ctx, tokens[0])
	if err != nil {
		t.Fatal(err)
	}
	account.Login = "updated"
	replacement := hash(nonce())
	if err := db.signIn(ctx, account, tokens[0], replacement, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	after, err := db.find(ctx, replacement)
	if err != nil || after.ID != before.ID || after.Login != account.Login {
		t.Fatal("profile update changed identity or failed", err)
	}
	if _, err := db.find(ctx, tokens[0]); !errors.Is(err, errNoSession) {
		t.Fatal("old session still exists", err)
	}
	if err := db.revoke(ctx, replacement); err != nil {
		t.Fatal(err)
	}
	if _, err := db.find(ctx, replacement); !errors.Is(err, errNoSession) {
		t.Fatal("revoked session still exists", err)
	}

	for _, tc := range []struct {
		sql, code string
		args      []any
	}{
		{"INSERT INTO auth_users (github_id, login) VALUES (515, 'duplicate')", "23505", nil},
		{"INSERT INTO auth_sessions VALUES ($1, -1, now())", "23503", []any{hash(nonce())}},
		{"INSERT INTO auth_sessions VALUES ($1, $2, now())", "23514", []any{[]byte{1}, before.ID}},
	} {
		_, err := pool.Exec(ctx, tc.sql, tc.args...)
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != tc.code {
			t.Fatal("expected constraint violation", tc.code, err)
		}
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO auth_sessions
		SELECT decode(lpad(n::text, 64, '0'), 'hex'), $1, now() - interval '1 hour'
		FROM generate_series(1, 501) AS series(n)`, before.ID); err != nil {
		t.Fatal(err)
	}
	expired := make([]byte, 32)
	expired[31] = 1
	if _, err := db.find(ctx, expired); !errors.Is(err, errNoSession) {
		t.Fatal("expired session authenticated", err)
	}
	for _, want := range []int64{500, 1, 0} {
		if found, err := db.cleanup(ctx); err != nil || found != want {
			t.Fatal("cleanup count", found, err)
		}
	}
	if _, err := db.find(ctx, tokens[1]); err != nil {
		t.Fatal("cleanup removed active session", err)
	}
}
