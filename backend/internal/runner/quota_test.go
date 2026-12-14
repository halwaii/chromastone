package runner

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/auth"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAccountSlotsRelease(t *testing.T) {
	slots := accountSlots{active: make(map[int64]int)}
	first, second := slots.acquire(1, 2, 3), slots.acquire(1, 2, 3)
	if first == nil || second == nil || slots.acquire(1, 2, 3) != nil {
		t.Fatal("account limit not enforced")
	}
	third := slots.acquire(2, 2, 3)
	if third == nil || slots.acquire(3, 2, 3) != nil {
		t.Fatal("global limit not enforced")
	}
	first()
	next := slots.acquire(1, 2, 3)
	if next == nil {
		t.Fatal("release did not restore capacity")
	}
	next()
	second()
	third()
	if len(slots.active) != 0 || slots.total != 0 {
		t.Fatal("retained released slots")
	}
}

func TestPostgresQuotaPersistence(t *testing.T) {
	dsn := os.Getenv("CHROMASTONE_AUTH_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires an isolated PostgreSQL test database")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := fmt.Sprintf("runner_test_%d", time.Now().UnixNano())
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+quoted); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		// The outer pool is closed at function exit, so use an independent cleanup connection.
		cleanup, done := context.WithTimeout(context.Background(), 5*time.Second)
		defer done()
		conn, err := pgx.Connect(cleanup, dsn)
		if err != nil {
			t.Error(err)
			return
		}
		defer conn.Close(cleanup)
		if _, err := conn.Exec(cleanup, "DROP SCHEMA "+quoted+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	isolated := dsn + " search_path=" + schema
	if address, err := url.Parse(dsn); err == nil && (address.Scheme == "postgres" || address.Scheme == "postgresql") {
		query := address.Query()
		query.Set("search_path", schema)
		address.RawQuery = query.Encode()
		isolated = address.String()
	}
	if err := auth.Migrate(ctx, isolated); err != nil {
		t.Fatal(err)
	}
	cfg, err := pgxpool.ParseConfig(isolated)
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 3
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var ids [3]int64
	for i := range ids {
		if err := pool.QueryRow(ctx, "INSERT INTO auth_users(github_id,login) VALUES($1,'fixture') RETURNING id", i+1).Scan(&ids[i]); err != nil {
			t.Fatal(err)
		}
	}
	q := postgresQuota{pool}
	limits := quotaLimits{account: 2, global: 10, bytes: 300, reservation: 100}
	type reservationSample struct {
		err     error
		latency time.Duration
	}
	outcomes := make(chan reservationSample, 24)
	start := time.Now()
	before := pool.Stat()
	var group sync.WaitGroup
	for i := range cap(outcomes) {
		group.Go(func() {
			begin := time.Now()
			_, err := q.reserve(ctx, ids[i%2], limits)
			outcomes <- reservationSample{err, time.Since(begin)}
		})
	}
	group.Wait()
	close(outcomes)
	admitted := 0
	var delays []time.Duration
	for outcome := range outcomes {
		delays = append(delays, outcome.latency)
		err := outcome.err
		if err == nil {
			admitted++
		} else if !errors.Is(err, errQuota) {
			t.Fatal(err)
		}
	}
	if admitted != 3 {
		t.Fatalf("got %d reservations, want 3", admitted)
	}

	after := pool.Stat()
	t.Logf("postgres contenders=24 admitted=%d elapsed=%v p50=%v p95=%v p99=%v pool_max=%d pool_acquires=%d pool_waits=%d empty_acquire_wait=%v conns_after=%d",
		admitted, time.Since(start), percentile(delays, 50), percentile(delays, 95), percentile(delays, 99), after.MaxConns(),
		after.AcquireCount()-before.AcquireCount(), after.EmptyAcquireCount()-before.EmptyAcquireCount(),
		after.EmptyAcquireWaitTime()-before.EmptyAcquireWaitTime(), after.TotalConns())
	if after.AcquiredConns() != 0 {
		t.Fatal("reservation leaked a database connection")
	}
	pool.Close()
	restarted, err := pgxpool.New(ctx, isolated)
	if err != nil {
		t.Fatal(err)
	}
	defer restarted.Close()
	q = postgresQuota{restarted}
	reset, err := q.reserve(ctx, ids[2], limits)
	if !errors.Is(err, errQuota) {
		t.Fatalf("reservation survived restart incorrectly: %v", err)
	}
	snapshot, err := q.read(ctx, ids[2], limits)
	if err != nil || snapshot.Remaining != 0 || snapshot.ResetAt != reset {
		t.Fatalf("usage: %+v %v", snapshot, err)
	}
	if reset.Location() != time.UTC || reset.Hour() != 0 || reset.Minute() != 0 {
		t.Fatal("reset must be midnight UTC")
	}

	if _, err := restarted.Exec(ctx, "UPDATE runner_daily_global SET day = day - 1"); err != nil {
		t.Fatal(err)
	}
	if _, err := restarted.Exec(ctx, "UPDATE runner_daily_account SET day = day - 1"); err != nil {
		t.Fatal(err)
	}
	limits.global, limits.bytes = 2, 1000
	for _, id := range ids[:2] {
		if _, err := q.reserve(ctx, id, limits); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := q.reserve(ctx, ids[2], limits); !errors.Is(err, errQuota) {
		t.Fatalf("global limit: %v", err)
	}
	limits.global = 3
	if _, err := q.reserve(ctx, ids[0], limits); err != nil {
		t.Fatal(err)
	}
	limits.global = 4
	if _, err := q.reserve(ctx, ids[0], limits); !errors.Is(err, errQuota) {
		t.Fatalf("account limit: %v", err)
	}
	if _, err := q.reserve(ctx, ids[2], limits); err != nil {
		t.Fatalf("account rejection consumed global attempt: %v", err)
	}
	testHostedSessionGuard(t, ctx, isolated, restarted, ids)
}

func testHostedSessionGuard(t *testing.T, ctx context.Context, dsn string, pool *pgxpool.Pool, ids [3]int64) {
	t.Helper()
	origin := "http://127.0.0.1:8080"
	env := map[string]string{
		"CHROMASTONE_AUTH_ENABLED": "true", "CHROMASTONE_AUTH_LOCAL": "true",
		"CHROMASTONE_AUTH_ORIGIN": origin, "CHROMASTONE_GITHUB_CALLBACK_URL": origin + "/api/auth/github/callback",
		"CHROMASTONE_GITHUB_CLIENT_ID": "fixture", "CHROMASTONE_GITHUB_CLIENT_SECRET": "fixture",
		"CHROMASTONE_AUTH_DATABASE_URL": dsn, "CHROMASTONE_RUNNER_ACCOUNT_IDS": fmt.Sprint(ids[0]),
	}
	getenv := func(key string) string { return env[key] }
	tokens := [2]string{}
	for i := range tokens {
		var raw [32]byte
		raw[0] = byte(i + 1)
		tokens[i] = base64.RawURLEncoding.EncodeToString(raw[:])
		hash := sha256.Sum256([]byte(tokens[i]))
		if _, err := pool.Exec(ctx, "INSERT INTO auth_sessions VALUES ($1, $2, now() + interval '1 hour')", hash[:], ids[i]); err != nil {
			t.Fatal(err)
		}
	}
	sessions, err := auth.New(ctx, getenv)
	if err != nil {
		t.Fatal(err)
	}
	defer sessions.Close()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Cookie") != "" {
			t.Error("session cookie forwarded")
		}
		w.WriteHeader(204)
	}))
	defer upstream.Close()
	service := fixture(t, upstream)
	if err := service.ConfigureHosted(ctx, false, getenv); err == nil {
		t.Fatal("enabled Hosted Mode without auth")
	}
	if err := service.ConfigureHosted(ctx, true, getenv); err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	handler := sessions.RequireSession(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, _ := auth.UserID(r.Context())
		service.Execute(w, r, "test-client", id)
	}))
	for _, tc := range []struct {
		token, origin string
		status        int
	}{
		{"", origin, 401},
		{tokens[0], "https://foreign.example", 403},
		{tokens[1], origin, 403},
		{tokens[0], origin, 200},
	} {
		r := httptest.NewRequest(http.MethodPost, origin+ExecutePath, strings.NewReader(
			`{"method":"GET","url":"http://`+testHost+`","headers":[]}`))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Content-Type", "application/json")
		if tc.token != "" {
			r.AddCookie(&http.Cookie{Name: "chromastone-session", Value: tc.token})
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Fatalf("expected %d, got %d: %s", tc.status, w.Code, w.Body)
		}
	}
}
