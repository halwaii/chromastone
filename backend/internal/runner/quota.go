package runner

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const quotaTimeout = 3 * time.Second

type quotaLimits struct {
	account     int
	global      int
	bytes       int64
	reservation int64
}

type usage struct {
	Remaining int       `json:"remaining"`
	ResetAt   time.Time `json:"resetAt"`
}

type quotaStore interface {
	reserve(context.Context, int64, quotaLimits) (time.Time, error)
	read(context.Context, int64, quotaLimits) (usage, error)
}

var errQuota = errors.New("hosted quota exhausted")

type postgresQuota struct{ pool *pgxpool.Pool }

type hosted struct {
	store    quotaStore
	limits   quotaLimits
	eligible map[int64]struct{}
	slots    accountSlots
}

type accountSlots struct {
	mu     sync.Mutex
	active map[int64]int
	total  int
}

func (s *accountSlots) acquire(id int64, account, global int) func() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.total >= global || s.active[id] >= account {
		return nil
	}
	s.total++
	s.active[id]++
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.total--
		s.active[id]--
		if s.active[id] == 0 {
			delete(s.active, id)
		}
	}
}

type runnerMetrics struct {
	admitted      atomic.Uint64
	rejected      atomic.Uint64
	completed     atomic.Uint64
	failed        atomic.Uint64
	cancelled     atomic.Uint64
	exhausted     atomic.Uint64
	captureBytes  atomic.Uint64
	latencyMillis atomic.Uint64
}

// ConfigureHosted validates the disabled-by-default beta before routes are served.
func (s *Service) ConfigureHosted(ctx context.Context, authEnabled bool, getenv func(string) string) error {
	if !s.config.enabled {
		return nil
	}
	if !authEnabled {
		return errors.New("Hosted API Runner requires enabled authentication")
	}
	h := &hosted{
		eligible: make(map[int64]struct{}),
		slots:    accountSlots{active: make(map[int64]int)},
		limits:   quotaLimits{account: 50, global: 1000, bytes: 768 << 20},
	}
	// Reserve body maxima, both header budgets, URL, and one extra capture byte.
	h.limits.reservation = int64(s.config.requestBytes + s.config.bodyBytes + 2*s.config.headerBytes + s.config.urlBytes + 1)
	for name, target := range map[string]*int{
		"CHROMASTONE_RUNNER_ACCOUNT_DAILY": &h.limits.account,
		"CHROMASTONE_RUNNER_GLOBAL_DAILY":  &h.limits.global,
	} {
		if raw := getenv(name); raw != "" {
			v, err := strconv.Atoi(raw)
			if err != nil || v < 1 || v > *target {
				return fmt.Errorf("%s must be between 1 and %d", name, *target)
			}
			*target = v
		}
	}
	if raw := getenv("CHROMASTONE_RUNNER_GLOBAL_DAILY_BYTES"); raw != "" {
		v, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || v < h.limits.reservation || v > h.limits.bytes {
			return errors.New("invalid Hosted API Runner daily byte budget")
		}
		h.limits.bytes = v
	}
	raw := strings.TrimSpace(getenv("CHROMASTONE_RUNNER_ACCOUNT_IDS"))
	if raw != "" {
		entries := strings.Split(raw, ",")
		if len(entries) > 1000 {
			return errors.New("too many Hosted API Runner account IDs")
		}
		for _, entry := range entries {
			id, err := strconv.ParseInt(strings.TrimSpace(entry), 10, 64)
			if err != nil || id <= 0 {
				return errors.New("Hosted API Runner account IDs must be positive internal IDs")
			}
			h.eligible[id] = struct{}{}
		}
	}

	cfg, err := pgxpool.ParseConfig(getenv("CHROMASTONE_AUTH_DATABASE_URL"))
	if err != nil {
		return errors.New("invalid Hosted API Runner database configuration")
	}
	cfg.MaxConns, cfg.MinConns, cfg.MinIdleConns = 3, 0, 0
	cfg.ConnConfig.ConnectTimeout = quotaTimeout
	op, cancel := context.WithTimeout(ctx, quotaTimeout)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(op, cfg)
	if err != nil {
		return errors.New("Hosted API Runner database unavailable")
	}
	for _, query := range []string{
		"SELECT day, attempts, reserved_bytes FROM runner_daily_global LIMIT 0",
		"SELECT day, account_id, attempts FROM runner_daily_account LIMIT 0",
	} {
		if _, err := pool.Exec(op, query); err != nil {
			pool.Close()
			return errors.New("Hosted API Runner database or migrations unavailable")
		}
	}
	s.db = pool
	h.store = postgresQuota{pool}
	s.hosted = h
	return nil
}

func (s *Service) Close() {
	if s.db != nil {
		s.db.Close()
	}
}

func (s *Service) RunCleanup(ctx context.Context) {
	if s.db == nil {
		return
	}
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			op, cancel := context.WithTimeout(ctx, quotaTimeout)
			for _, query := range []string{
				`DELETE FROM runner_daily_global WHERE day IN (
                    SELECT day FROM runner_daily_global WHERE day < (now() AT TIME ZONE 'UTC')::date - 30 ORDER BY day LIMIT 100)`,
				`DELETE FROM runner_daily_account WHERE (day, account_id) IN (
                    SELECT day, account_id FROM runner_daily_account WHERE day < (now() AT TIME ZONE 'UTC')::date - 30
                    ORDER BY day, account_id LIMIT 500)`,
			} {
				if _, err := s.db.Exec(op, query); err != nil && ctx.Err() == nil {
					slog.Warn("hosted usage cleanup failed")
				}
			}
			cancel()
			m := &s.metrics
			admitted, rejected, exhausted := m.admitted.Swap(0), m.rejected.Swap(0), m.exhausted.Swap(0)
			bytes, latency := m.captureBytes.Swap(0), m.latencyMillis.Swap(0)
			completed, failed, cancelled := m.completed.Swap(0), m.failed.Swap(0), m.cancelled.Swap(0)
			if admitted != 0 || rejected != 0 || completed != 0 || failed != 0 || cancelled != 0 {
				slog.Info("hosted runner activity", "admitted", admitted, "rejected_before_reservation", rejected,
					"completed", completed, "failed", failed, "cancelled", cancelled, "quota_exhausted", exhausted,
					"captured_body_bytes", bytes, "admitted_handler_ms_total", latency)
			}
		}
	}
}

func (q postgresQuota) reserve(ctx context.Context, id int64, l quotaLimits) (time.Time, error) {
	var reset time.Time
	err := pgx.BeginFunc(ctx, q.pool, func(tx pgx.Tx) error {
		var day time.Time
		if err := tx.QueryRow(ctx, "SELECT (transaction_timestamp() AT TIME ZONE 'UTC')::date").Scan(&day); err != nil {
			return err
		}
		reset = day.UTC().AddDate(0, 0, 1)
		global, err := tx.Exec(ctx, `
            INSERT INTO runner_daily_global (day, attempts, reserved_bytes) VALUES ($1, 1, $2)
            ON CONFLICT (day) DO UPDATE SET attempts = runner_daily_global.attempts + 1,
                reserved_bytes = runner_daily_global.reserved_bytes + EXCLUDED.reserved_bytes
            WHERE runner_daily_global.attempts < $3 AND runner_daily_global.reserved_bytes <= $4 - $2
        `, day, l.reservation, l.global, l.bytes)
		if err != nil {
			return err
		}
		if global.RowsAffected() != 1 {
			return errQuota
		}
		account, err := tx.Exec(ctx, `
            INSERT INTO runner_daily_account (day, account_id, attempts) VALUES ($1, $2, 1)
            ON CONFLICT (day, account_id) DO UPDATE SET attempts = runner_daily_account.attempts + 1
            WHERE runner_daily_account.attempts < $3
        `, day, id, l.account)
		if err != nil {
			return err
		}
		if account.RowsAffected() != 1 {
			return errQuota
		}
		return nil
	})
	return reset, err
}

func (q postgresQuota) read(ctx context.Context, id int64, l quotaLimits) (usage, error) {
	var day time.Time
	var account, global int
	var reserved int64
	err := q.pool.QueryRow(ctx, `
        WITH utc AS (SELECT (now() AT TIME ZONE 'UTC')::date AS day)
        SELECT utc.day, COALESCE(a.attempts, 0), COALESCE(g.attempts, 0), COALESCE(g.reserved_bytes, 0)
        FROM utc LEFT JOIN runner_daily_account a ON a.day = utc.day AND a.account_id = $1
        LEFT JOIN runner_daily_global g ON g.day = utc.day
    `, id).Scan(&day, &account, &global, &reserved)
	remaining := max(0, min(l.account-account, l.global-global, int((l.bytes-reserved)/l.reservation)))
	return usage{remaining, day.UTC().AddDate(0, 0, 1)}, err
}
