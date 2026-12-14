package auth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

type memorySession struct {
	account user
	expires time.Time
}

type memoryStore struct {
	now      func() time.Time
	sessions map[string]memorySession
	users    map[int64]user
}

func (m *memoryStore) signIn(_ context.Context, u user, previous, token []byte, expires time.Time) error {
	u.ID = m.users[u.GitHubID].ID
	if u.ID == 0 {
		u.ID = int64(len(m.users) + 1)
	}
	m.users[u.GitHubID] = u
	delete(m.sessions, string(previous))
	m.sessions[string(token)] = memorySession{u, expires}
	return nil
}

func (m *memoryStore) find(_ context.Context, token []byte) (user, error) {
	entry := m.sessions[string(token)]
	if !m.now().Before(entry.expires) {
		return user{}, errNoSession
	}
	return m.users[entry.account.GitHubID], nil
}

func (m *memoryStore) revoke(_ context.Context, token []byte) error {
	delete(m.sessions, string(token))
	return nil
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type fixture struct {
	t         *testing.T
	service   *Service
	store     *memoryStore
	handler   http.Handler
	challenge string
	profile   string
	failToken bool
	httpCalls int
}

func setup(t *testing.T) *fixture {
	t.Helper()
	now := time.Unix(1_800_000_000, 0)
	store := &memoryStore{func() time.Time { return now }, map[string]memorySession{}, map[int64]user{}}
	c := config{enabled: true, origin: "https://beta.example", host: "beta.example",
		callback: "https://beta.example" + callbackPath, clientID: "id", secret: "test-secret", maxAge: time.Hour}
	s := newService(c, store)
	s.now = store.now
	f := &fixture{t: t, service: s, store: store, handler: s.Wrap(http.NotFoundHandler()), profile: "original"}
	s.oauth.http.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		f.httpCalls++
		status := http.StatusOK
		var body string
		switch req.URL.String() {
		case githubExchange:
			if req.Method != http.MethodPost || req.ParseForm() != nil {
				t.Fatal("invalid token exchange method or form")
			}
			sum := sha256.Sum256([]byte(req.Form.Get("code_verifier")))
			if base64.RawURLEncoding.EncodeToString(sum[:]) != f.challenge ||
				req.Form.Get("client_secret") != c.secret || req.Form.Get("redirect_uri") != c.callback {
				t.Fatal("invalid PKCE or callback configuration in exchange")
			}
			if f.failToken {
				return nil, errors.New("provider error containing sensitive details")
			}
			body = `{"access_token":"provider-token","token_type":"bearer","scope":""}`
			if req.Form.Get("code") == "pkce-failure" {
				status, body = http.StatusBadRequest, `{"error":"incorrect_code_verifier"}`
			}
			if req.Form.Get("code") == "over-scoped" {
				body = `{"access_token":"provider-token","token_type":"bearer","scope":"repo"}`
			}
		case githubProfile:
			if req.Method != http.MethodGet || req.Header.Get("Authorization") != "Bearer provider-token" {
				t.Fatal("invalid profile lookup")
			}
			body = `{"id":515,"login":"` + f.profile + `","email":"ignored@example.com"}`
		default:
			t.Fatalf("unexpected GitHub endpoint %s", req.URL)
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	return f
}

func (f *fixture) call(method, path, origin string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	f.t.Helper()
	req := httptest.NewRequest(method, f.service.origin+path, nil)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	for _, cookie := range cookies {
		req.AddCookie(cookie)
	}
	res := httptest.NewRecorder()
	f.handler.ServeHTTP(res, req)
	return res
}

func (f *fixture) start() (string, *http.Cookie) {
	f.t.Helper()
	res := f.call(http.MethodGet, "/api/auth/github/login?next=https://untrusted.example", "")
	destination, err := url.Parse(res.Header().Get("Location"))
	if res.Code != http.StatusSeeOther || err != nil || destination.Scheme != "https" ||
		destination.Host != "github.com" || destination.Path != "/login/oauth/authorize" ||
		destination.Query().Get("code_challenge_method") != "S256" || destination.Query().Get("scope") != "" ||
		destination.Query().Get("redirect_uri") != f.service.callback {
		f.t.Fatal("invalid login redirect", res.Code, err)
	}
	f.challenge = destination.Query().Get("code_challenge")
	return destination.Query().Get("state"), res.Result().Cookies()[0]
}

func (f *fixture) finish(previous ...*http.Cookie) *http.Cookie {
	f.t.Helper()
	state, browser := f.start()
	res := f.call(http.MethodGet, callbackPath+"?code=valid&state="+state+"&next=//untrusted.example", "", append(previous, browser)...)
	if res.Code != http.StatusSeeOther || res.Header().Get("Location") != "/" {
		f.t.Fatal("login did not complete", res.Code)
	}
	for _, cookie := range res.Result().Cookies() {
		if cookie.Name == f.service.cookieName("session") {
			return cookie
		}
	}
	f.t.Fatal("missing session cookie")
	return nil
}

func TestSessionLifecycle(t *testing.T) {
	f := setup(t)
	first := f.finish()
	id := f.store.users[515].ID
	if !first.Secure || !first.HttpOnly || first.Domain != "" || first.Path != "/" ||
		first.SameSite != http.SameSiteLaxMode || first.MaxAge != 3600 || !strings.HasPrefix(first.Name, "__Host-") {
		t.Fatal("invalid production cookie attributes")
	}
	me := f.call(http.MethodGet, "/api/auth/me", "", first)
	if me.Code != 200 || me.Body.String() != "{\"login\":\"original\",\"avatar\":\"https://avatars.githubusercontent.com/u/515?s=64\"}\n" ||
		me.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("unexpected public account response", me.Code, me.Body.String())
	}
	f.profile = "renamed"
	second := f.finish(first)
	if first.Value == second.Value || f.store.users[515].ID != id || f.store.users[515].Login != "renamed" || len(f.store.sessions) != 1 {
		t.Fatal("returning login failed to update account or rotate session")
	}
	for _, old := range []*http.Cookie{first, {Name: first.Name, Value: "malformed"}} {
		if got := f.call(http.MethodGet, "/api/auth/me", "", old).Code; got != 401 {
			t.Fatal("invalid session status", got)
		}
	}
	if got := f.call(http.MethodGet, "/api/auth/me", "").Code; got != 401 {
		t.Fatal("missing session status", got)
	}
	for _, origin := range []string{"", "null", "https://evil.example", "https://other.beta.example"} {
		if got := f.call(http.MethodPost, "/api/auth/logout", origin, second).Code; got != 403 || len(f.store.sessions) != 1 {
			t.Fatal("cross-origin logout", got)
		}
	}
	logout := f.call(http.MethodPost, "/api/auth/logout", f.service.origin, second)
	if logout.Code != 204 || logout.Result().Cookies()[0].MaxAge >= 0 || len(f.store.sessions) != 0 {
		t.Fatal("logout did not clear cookie and revoke session")
	}
	expiring := f.finish()
	f.store.now = func() time.Time { return f.service.now().Add(time.Hour) }
	if got := f.call(http.MethodGet, "/api/auth/me", "", expiring).Code; got != 401 {
		t.Fatal("expired session status", got)
	}
}

func TestOAuthFailuresAndReplay(t *testing.T) {
	for _, name := range []string{"invalid-state", "duplicate-state", "wrong-browser", "expired", "replayed", "denied", "provider", "pkce", "scope"} {
		t.Run(name, func(t *testing.T) {
			f := setup(t)
			state, browser := f.start()
			query := "?code=valid&state=" + state
			expectedCalls := 0
			switch name {
			case "invalid-state":
				query = "?code=valid&state=invalid"
			case "duplicate-state":
				query += "&state=" + state
			case "wrong-browser":
				browser.Value = state + "." + nonce()
			case "expired":
				now := f.service.now().Add(attemptTTL)
				f.service.now = func() time.Time { return now }
			case "replayed":
				f.call(http.MethodGet, callbackPath+query, "", browser)
				expectedCalls = 2
			case "denied":
				query = "?state=" + state + "&error=access_denied"
			case "provider":
				f.failToken = true
				expectedCalls = 1
			case "pkce":
				query = "?code=pkce-failure&state=" + state
				expectedCalls = 1
			case "scope":
				query = "?code=over-scoped&state=" + state
				expectedCalls = 1
			}
			res := f.call(http.MethodGet, callbackPath+query, "", browser)
			if res.Code != 303 || res.Header().Get("Location") != "/?auth=failed" || f.httpCalls != expectedCalls {
				t.Fatal("unexpected callback outcome", res.Code, f.httpCalls)
			}
			if strings.Contains(res.Body.String(), "sensitive") || (name != "replayed" && len(f.store.sessions) != 0) {
				t.Fatal("callback leaked error details or signed user in")
			}
		})
	}
}

func TestDisabledAndGuard(t *testing.T) {
	f := setup(t)
	disabled, err := New(t.Context(), func(string) string { return "" })
	if err != nil {
		t.Fatal(err)
	}
	f.handler = disabled.Wrap(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) }))
	for path, want := range map[string]int{"/api/auth/status": 200, "/api/auth/github/login": 404, "/api/auth/me": 404, "/anonymous": 204} {
		res := f.call(http.MethodGet, path, "")
		if res.Code != want || (path == "/api/auth/status" && res.Body.String() != "{\"enabled\":false}\n") {
			t.Fatal(path, res.Code)
		}
	}
	f.handler = f.service.Wrap(http.NotFoundHandler())
	session := f.finish()
	f.handler = f.service.RequireSession(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, ok := UserID(r.Context())
		if !ok || id != f.store.users[515].ID {
			t.Fatal("internal user ID missing")
		}
		w.WriteHeader(204)
	}))
	if f.call(http.MethodPost, "/protected", f.service.origin, session).Code != 204 ||
		f.call(http.MethodPost, "/protected", "", session).Code != 403 ||
		f.call(http.MethodPost, "/protected", f.service.origin).Code != 401 {
		t.Fatal("session guard failed")
	}
}

func TestCallbackConfiguration(t *testing.T) {
	env := map[string]string{
		"CHROMASTONE_AUTH_ENABLED": "true", "CHROMASTONE_AUTH_ORIGIN": "https://beta.example",
		"CHROMASTONE_GITHUB_CALLBACK_URL": "https://beta.example" + callbackPath,
		"CHROMASTONE_GITHUB_CLIENT_ID":    "id", "CHROMASTONE_GITHUB_CLIENT_SECRET": "dummy",
	}
	get := func(k string) string { return env[k] }
	for _, callback := range []string{"//evil.example", "https://evil.example" + callbackPath, env["CHROMASTONE_GITHUB_CALLBACK_URL"] + "?next=/"} {
		env["CHROMASTONE_GITHUB_CALLBACK_URL"] = callback
		if _, err := readConfig(get); err == nil {
			t.Fatal("accepted invalid callback", callback)
		}
	}
	env["CHROMASTONE_AUTH_LOCAL"] = "true"
	env["CHROMASTONE_AUTH_ORIGIN"] = "http://evil.example"
	env["CHROMASTONE_GITHUB_CALLBACK_URL"] = env["CHROMASTONE_AUTH_ORIGIN"] + callbackPath
	if _, err := readConfig(get); err == nil {
		t.Fatal("allowed insecure non-loopback configuration")
	}
	env["CHROMASTONE_AUTH_ORIGIN"] = "http://127.0.0.1:8080"
	env["CHROMASTONE_GITHUB_CALLBACK_URL"] = env["CHROMASTONE_AUTH_ORIGIN"] + callbackPath
	c, err := readConfig(get)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	newService(c, nil).setCookie(w, "session", "example", time.Hour)
	if cookie := w.Result().Cookies()[0]; cookie.Secure || !cookie.HttpOnly || strings.HasPrefix(cookie.Name, "__Host-") {
		t.Fatal("unexpected development cookie attributes")
	}
}

type waitingStore struct {
	sessionStore
	entered chan struct{}
	release chan struct{}
}

func (s waitingStore) find(ctx context.Context, token []byte) (user, error) {
	s.entered <- struct{}{}
	select {
	case <-s.release:
		return s.sessionStore.find(ctx, token)
	case <-ctx.Done():
		return user{}, ctx.Err()
	}
}

func TestSessionGuardBackpressure(t *testing.T) {
	f := setup(t)
	cookie := f.finish()
	wait := waitingStore{f.store, make(chan struct{}, cap(f.service.sessionChecks)), make(chan struct{})}
	f.service.store = wait
	var release sync.Once
	defer release.Do(func() { close(wait.release) })
	f.handler = f.service.RequireSession(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if len(f.service.sessionChecks) == cap(f.service.sessionChecks) {
			t.Error("session check slot remained held during downstream handling")
		}
		w.WriteHeader(204)
	}))
	results := make(chan int, cap(f.service.sessionChecks))
	for range cap(results) {
		go func() { results <- f.call(http.MethodGet, "/protected", "", cookie).Code }()
	}
	for range cap(results) {
		select {
		case <-wait.entered:
		case <-time.After(time.Second):
			t.Fatal("session lookup did not begin")
		}
	}
	res := f.call(http.MethodGet, "/protected", "", cookie)
	if res.Code != 429 || res.Header().Get("Retry-After") != "1" || res.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected bounded backpressure, got %d", res.Code)
	}
	release.Do(func() { close(wait.release) })
	for range cap(results) {
		if code := <-results; code != 204 {
			t.Fatalf("guard returned %d", code)
		}
	}
	if got := f.call(http.MethodGet, "/protected", "", cookie).Code; got != 204 {
		t.Fatalf("guard did not release slots: %d", got)
	}
}
