package api

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/halwaii/chromastone/backend/internal/auth"
	"github.com/halwaii/chromastone/backend/internal/runner"
)

func TestRunnerDisabledWithoutAuth(t *testing.T) {
	env := func(string) string { return "" }
	service, err := runner.NewFromEnv(env)
	if err != nil {
		t.Fatal(err)
	}
	sessions, err := auth.New(t.Context(), env)
	if err != nil {
		t.Fatal(err)
	}
	h := WithRunner(NewHandler(), service, nil, sessions)
	for _, tc := range []struct {
		method, path string
		status       int
	}{
		{http.MethodGet, runner.StatusPath, 200},
		{http.MethodGet, runner.UsagePath, 503},
		{http.MethodPost, runner.ExecutePath, 503},
	} {
		res := httptest.NewRecorder()
		h.ServeHTTP(res, httptest.NewRequest(tc.method, tc.path, nil))
		if res.Code != tc.status {
			t.Fatalf("%s: got %d, want %d", tc.path, res.Code, tc.status)
		}
	}
}

func TestOAuthLoginLimitsTrustOnlyConfiguredProxy(t *testing.T) {
	proxies, err := TrustedProxyCIDRs("192.0.2.0/24")
	if err != nil {
		t.Fatal(err)
	}
	h := WithOAuthLoginLimits(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(204)
	}), proxies)
	call := func(peer, forwarded string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/auth/github/login", nil)
		req.RemoteAddr = peer
		req.Header.Set("X-Forwarded-For", forwarded)
		res := httptest.NewRecorder()
		h.ServeHTTP(res, req)
		return res
	}
	for i := range 105 {
		res := call("198.51.100.1:1234", "203.0.113.2")
		if i < 5 && res.Code != 204 || i >= 5 && (res.Code != 429 || res.Header().Get("Retry-After") == "") {
			t.Fatalf("untrusted peer request %d: %d", i, res.Code)
		}
	}
	for i := range 96 {
		res := call("192.0.2.1:1234", "203.0.113."+strconv.Itoa(i+1))
		if i < 95 && res.Code != 204 || i == 95 && res.Code != 429 {
			t.Fatalf("trusted proxy request %d: %d", i, res.Code)
		}
	}
}
