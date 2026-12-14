// Package auth manages optional GitHub sign-in and database-backed sessions.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	databaseTimeout = 3 * time.Second
	attemptTTL      = 5 * time.Minute
	maxAttempts     = 1024
)

type attempt struct {
	binding  [32]byte
	verifier string
	expires  time.Time
}

// Service owns auth routes and exposes a session guard for future features.
type Service struct {
	config
	store sessionStore
	db    *postgres
	oauth githubClient
	now   func() time.Time

	mu            sync.Mutex
	attempts      map[string]attempt
	exchange      chan struct{}
	sessionChecks chan struct{}
}

func New(ctx context.Context, getenv func(string) string) (*Service, error) {
	c, err := readConfig(getenv)
	if err != nil {
		return nil, err
	}
	s := newService(c, nil)
	if c.enabled {
		db, err := openStore(ctx, getenv("CHROMASTONE_AUTH_DATABASE_URL"))
		if err != nil {
			return nil, err
		}
		op, cancel := context.WithTimeout(ctx, databaseTimeout)
		defer cancel()
		if _, err := db.pool.Exec(op, `SELECT u.id, u.github_id, u.login, s.token_hash, s.expires_at
            FROM auth_users u JOIN auth_sessions s ON s.user_id = u.id LIMIT 0`); err != nil {
			db.pool.Close()
			return nil, errors.New("authentication database or migrations unavailable")
		}
		s.db, s.store = db, db
	}
	return s, nil
}

func newService(c config, store sessionStore) *Service {
	return &Service{
		config: c, store: store, oauth: newGitHub(c), now: time.Now,
		attempts: make(map[string]attempt), exchange: make(chan struct{}, 8), sessionChecks: make(chan struct{}, 8),
	}
}

func (s *Service) Enabled() bool { return s.enabled }

func (s *Service) Close() {
	if s.db != nil {
		s.db.pool.Close()
	}
}

func (s *Service) RunCleanup(ctx context.Context) {
	if s.db != nil {
		s.db.runCleanup(ctx)
	}
}

func (s *Service) Wrap(next http.Handler) http.Handler {
	routes := http.NewServeMux()
	routes.HandleFunc("GET /api/auth/status", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, struct {
			Enabled bool `json:"enabled"`
		}{s.enabled})
	})
	routes.HandleFunc("GET /api/auth/github/login", s.login)
	routes.HandleFunc("GET "+callbackPath, s.complete)
	routes.HandleFunc("GET /api/auth/me", s.me)
	routes.HandleFunc("POST /api/auth/logout", s.logout)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/auth/") {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Path != "/api/auth/status" && !s.enabled {
			http.NotFound(w, r)
			return
		}
		if s.enabled && r.Host != s.host {
			http.Error(w, "unexpected authentication origin", http.StatusForbidden)
			return
		}
		routes.ServeHTTP(w, r)
	})
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) {
	if !requireGET(w, r) {
		return
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		http.Error(w, "unexpected authentication origin", http.StatusForbidden)
		return
	}
	state, verifier, binding := nonce(), nonce(), nonce()
	now := s.now()
	entry := attempt{sha256.Sum256([]byte(binding)), verifier, now.Add(attemptTTL)}
	s.mu.Lock()
	for key, candidate := range s.attempts {
		if !now.Before(candidate.expires) {
			delete(s.attempts, key)
		}
	}
	full := len(s.attempts) >= maxAttempts
	if !full {
		if previous, err := r.Cookie(s.cookieName("oauth")); err == nil {
			// Replace only the previous attempt proved by this browser below.
			if oldState, oldBinding, ok := splitAttempt(previous.Value); ok {
				s.consumeLocked(oldState, oldBinding, now)
			}
		}
		s.attempts[state] = entry
	}
	s.mu.Unlock()
	if full {
		http.Error(w, "sign-in temporarily busy", http.StatusServiceUnavailable)
		return
	}
	s.setCookie(w, "oauth", state+"."+binding, attemptTTL)
	digest := sha256.Sum256([]byte(verifier))
	http.Redirect(w, r, s.oauth.authorize(state, base64.RawURLEncoding.EncodeToString(digest[:])), http.StatusSeeOther)
}

func (s *Service) complete(w http.ResponseWriter, r *http.Request) {
	if !requireGET(w, r) {
		return
	}
	failure := func() { http.Redirect(w, r, "/?auth=failed", http.StatusSeeOther) }
	query, err := url.ParseQuery(r.URL.RawQuery)
	browser, cookieErr := r.Cookie(s.cookieName("oauth"))
	if err != nil || cookieErr != nil || len(query["state"]) != 1 || len(query["code"]) > 1 || len(query["error"]) > 1 {
		failure()
		return
	}
	state, binding, ok := splitAttempt(browser.Value)
	if !ok || subtle.ConstantTimeCompare([]byte(state), []byte(query.Get("state"))) != 1 {
		failure()
		return
	}
	s.mu.Lock()
	entry, ok := s.consumeLocked(state, binding, s.now())
	s.mu.Unlock()
	if !ok {
		failure()
		return
	}
	s.setCookie(w, "oauth", "", -1)
	if query.Get("error") != "" || query.Get("code") == "" || len(query.Get("code")) > 512 {
		failure()
		return
	}
	select {
	case s.exchange <- struct{}{}:
		defer func() { <-s.exchange }()
	default:
		failure()
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	account, err := s.oauth.identity(ctx, query.Get("code"), entry.verifier)
	if err != nil {
		failure()
		return
	}
	session := nonce()
	op, finish := context.WithTimeout(r.Context(), databaseTimeout)
	defer finish()
	if err := s.store.signIn(op, account, s.sessionHash(r), hash(session), s.now().Add(s.maxAge)); err != nil {
		failure()
		return
	}
	s.setCookie(w, "session", session, s.maxAge)
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

func (s *Service) consumeLocked(state, binding string, now time.Time) (attempt, bool) {
	entry, ok := s.attempts[state]
	digest := sha256.Sum256([]byte(binding))
	if !ok || !now.Before(entry.expires) || subtle.ConstantTimeCompare(digest[:], entry.binding[:]) != 1 {
		return attempt{}, false
	}
	delete(s.attempts, state)
	return entry, true
}

func splitAttempt(value string) (state, binding string, ok bool) {
	if len(value) != 87 || value[43] != '.' {
		return "", "", false
	}
	return value[:43], value[44:], true
}

func (s *Service) me(w http.ResponseWriter, r *http.Request) {
	account, ok := s.authenticate(w, r)
	if ok {
		writeJSON(w, struct {
			Login  string `json:"login"`
			Avatar string `json:"avatar"`
		}{account.Login, "https://avatars.githubusercontent.com/u/" + strconv.FormatInt(account.GitHubID, 10) + "?s=64"})
	}
}

func (s *Service) logout(w http.ResponseWriter, r *http.Request) {
	if !s.validOrigin(r) {
		http.Error(w, "unexpected authentication origin", http.StatusForbidden)
		return
	}
	if token := s.sessionHash(r); token != nil {
		release := s.limitSessionWork(w)
		if release == nil {
			return
		}
		defer release()
		ctx, cancel := context.WithTimeout(r.Context(), databaseTimeout)
		defer cancel()
		if err := s.store.revoke(ctx, token); err != nil {
			http.Error(w, "authentication temporarily unavailable", http.StatusServiceUnavailable)
			return
		}
	}
	s.setCookie(w, "session", "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) validOrigin(r *http.Request) bool {
	origins := r.Header.Values("Origin")
	return r.Host == s.host && len(origins) == 1 && origins[0] == s.origin
}

type accountKey struct{}

// UserID returns the internal account ID attached by RequireSession.
func UserID(ctx context.Context) (int64, bool) {
	id, ok := ctx.Value(accountKey{}).(int64)
	return id, ok
}

// RequireSession guards a same-origin endpoint and validates the origin for writes.
func (s *Service) RequireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Host != s.host || (r.Method != http.MethodGet && r.Method != http.MethodHead && !s.validOrigin(r)) {
			http.Error(w, "unexpected authentication origin", http.StatusForbidden)
			return
		}
		account, ok := s.authenticate(w, r)
		if ok {
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), accountKey{}, account.ID)))
		}
	})
}

// limitSessionWork bounds requests waiting for the shared database pool.
func (s *Service) limitSessionWork(w http.ResponseWriter) func() {
	select {
	case s.sessionChecks <- struct{}{}:
		return func() { <-s.sessionChecks }
	default:
		w.Header().Set("Retry-After", "1")
		http.Error(w, "authentication temporarily busy", http.StatusTooManyRequests)
		return nil
	}
}

func (s *Service) authenticate(w http.ResponseWriter, r *http.Request) (user, bool) {
	if s.enabled {
		if token := s.sessionHash(r); token != nil {
			release := s.limitSessionWork(w)
			if release == nil {
				return user{}, false
			}
			defer release()
			ctx, cancel := context.WithTimeout(r.Context(), databaseTimeout)
			defer cancel()
			account, err := s.store.find(ctx, token)
			if err == nil {
				return account, true
			}
			if !errors.Is(err, errNoSession) {
				http.Error(w, "authentication temporarily unavailable", http.StatusServiceUnavailable)
				return user{}, false
			}
		}
	}
	http.Error(w, "sign-in required", http.StatusUnauthorized)
	return user{}, false
}

func (s *Service) sessionHash(r *http.Request) []byte {
	cookie, err := r.Cookie(s.cookieName("session"))
	if err != nil || len(cookie.Value) != 43 {
		return nil
	}
	if _, err := base64.RawURLEncoding.Strict().DecodeString(cookie.Value); err != nil {
		return nil
	}
	return hash(cookie.Value)
}

func (s *Service) cookieName(name string) string {
	if s.local {
		return "chromastone-" + name
	}
	return "__Host-chromastone-" + name
}

func (s *Service) setCookie(w http.ResponseWriter, name, value string, age time.Duration) {
	maxAge := -1
	if age > 0 {
		maxAge = int(age / time.Second)
	}
	http.SetCookie(w, &http.Cookie{
		Name: s.cookieName(name), Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: !s.local, SameSite: http.SameSiteLaxMode,
	})
}

func nonce() string {
	var bytes [32]byte
	rand.Read(bytes[:])
	return base64.RawURLEncoding.EncodeToString(bytes[:])
}

func requireGET(w http.ResponseWriter, r *http.Request) bool {
	if r.Method == http.MethodGet {
		return true
	}
	w.Header().Set("Allow", http.MethodGet)
	http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	return false
}

func hash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func writeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}
