package auth

import (
	"context"
	"embed"
	"errors"
	"io/fs"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrations embed.FS

var errNoSession = errors.New("session not found")

type user struct {
	ID       int64  `json:"-"`
	GitHubID int64  `json:"-"`
	Login    string `json:"login"`
}

type sessionStore interface {
	signIn(context.Context, user, []byte, []byte, time.Time) error
	find(context.Context, []byte) (user, error)
	revoke(context.Context, []byte) error
}

type postgres struct{ pool *pgxpool.Pool }

func openStore(ctx context.Context, dsn string) (*postgres, error) {
	if dsn == "" {
		return nil, errors.New("CHROMASTONE_AUTH_DATABASE_URL is required")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, errors.New("invalid CHROMASTONE_AUTH_DATABASE_URL")
	}
	cfg.MaxConns = 5
	cfg.MinConns = 0
	cfg.MinIdleConns = 0
	cfg.ConnConfig.ConnectTimeout = 3 * time.Second
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, errors.New("could not initialize authentication database pool")
	}
	return &postgres{pool}, nil
}

// Migrate applies the embedded, ordered migrations in a single transaction.
func Migrate(ctx context.Context, dsn string) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	db, err := openStore(ctx, dsn)
	if err != nil {
		return err
	}
	defer db.pool.Close()
	if err := db.migrate(ctx); err != nil {
		return errors.New("authentication database migration failed")
	}
	return nil
}

func (db *postgres) migrate(ctx context.Context) error {
	files, err := fs.ReadDir(migrations, "migrations")
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, db.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(128194311, 1)"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "CREATE TABLE IF NOT EXISTS auth_migrations (version text PRIMARY KEY)"); err != nil {
			return err
		}
		for _, file := range files {
			var applied bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM auth_migrations WHERE version = $1)", file.Name()).Scan(&applied); err != nil {
				return err
			}
			if applied {
				continue
			}
			sql, err := migrations.ReadFile("migrations/" + file.Name())
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(sql)); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, "INSERT INTO auth_migrations (version) VALUES ($1)", file.Name()); err != nil {
				return err
			}
		}
		return nil
	})
}

func (db *postgres) signIn(ctx context.Context, profile user, previous, token []byte, expires time.Time) error {
	return pgx.BeginFunc(ctx, db.pool, func(tx pgx.Tx) error {
		var id int64
		err := tx.QueryRow(ctx, `
			INSERT INTO auth_users (github_id, login) VALUES ($1, $2)
			ON CONFLICT (github_id) DO UPDATE SET login = EXCLUDED.login
			RETURNING id`, profile.GitHubID, profile.Login).Scan(&id)
		if err != nil {
			return err
		}
		if previous != nil {
			if _, err := tx.Exec(ctx, "DELETE FROM auth_sessions WHERE token_hash = $1", previous); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, "INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", token, id, expires)
		return err
	})
}

func (db *postgres) find(ctx context.Context, token []byte) (user, error) {
	var account user
	err := db.pool.QueryRow(ctx, `
		SELECT u.id, u.github_id, u.login FROM auth_sessions s
		JOIN auth_users u ON s.user_id = u.id
		WHERE s.token_hash = $1 AND s.expires_at > now()`, token).Scan(&account.ID, &account.GitHubID, &account.Login)
	if errors.Is(err, pgx.ErrNoRows) {
		err = errNoSession
	}
	return account, err
}

func (db *postgres) revoke(ctx context.Context, token []byte) error {
	_, err := db.pool.Exec(ctx, "DELETE FROM auth_sessions WHERE token_hash = $1", token)
	return err
}

func (db *postgres) cleanup(ctx context.Context) (int64, error) {
	tag, err := db.pool.Exec(ctx, `
		DELETE FROM auth_sessions WHERE token_hash IN (
			SELECT token_hash FROM auth_sessions WHERE expires_at <= now()
			ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
		)`)
	return tag.RowsAffected(), err
}

func (db *postgres) runCleanup(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			op, cancel := context.WithTimeout(ctx, databaseTimeout)
			_, err := db.cleanup(op)
			cancel()
			if err != nil && ctx.Err() == nil {
				slog.Warn("authentication session cleanup failed")
			}
		}
	}
}
