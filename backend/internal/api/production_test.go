package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTrustedProxyClientIP(t *testing.T) {
	proxies, err := TrustedProxyCIDRs("10.10.0.0/24, 2001:db8::/64")
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		peer, forwarded, want string
	}{
		{"203.0.113.4:1200", "198.51.100.20", "203.0.113.4"},
		{"10.10.0.4:1200", "192.0.2.99, 198.51.100.20, 10.10.0.5", "198.51.100.20"},
		{"[2001:db8::1]:1200", "::ffff:198.51.100.20", "198.51.100.20"},
		{"10.10.0.4:1200", "198.51.100.20, malformed", "10.10.0.4"},
		{"10.10.0.4:1200", "10.10.0.5", "10.10.0.4"},
		{"10.10.0.4:1200", "", "10.10.0.4"},
	} {
		r := httptest.NewRequest(http.MethodPost, "/webhooks/id", nil)
		r.RemoteAddr = test.peer
		r.Header.Set("X-Forwarded-For", test.forwarded)
		r.Header.Set("Forwarded", "for=192.0.2.99")
		if got := requestClientIP(r, proxies); got != test.want {
			t.Errorf("peer %s, XFF %s: got %s, want %s", test.peer, test.forwarded, got, test.want)
		}
	}
	for _, bad := range []string{"0.0.0.0/0", "::/0", "localhost", "10.10.0.0/24,"} {
		if _, err := TrustedProxyCIDRs(bad); err == nil {
			t.Errorf("accepted proxy configuration %q", bad)
		}
	}
}

func TestIngressLimitsAndRouteIsolation(t *testing.T) {
	proxies, err := TrustedProxyCIDRs("10.10.0.0/24")
	if err != nil {
		t.Fatal(err)
	}
	makeLimiter := func(requests int) *CreationRateLimiter {
		limiter, err := NewCreationRateLimiter(CreationRateLimitConfig{Requests: requests, Window: time.Minute, MaxClients: 4})
		if err != nil {
			t.Fatal(err)
		}
		return limiter
	}
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/endpoints" && endpointCreationPeer(r) != "198.51.100.1" {
			t.Error("verified client IP did not reach the creation limiter")
		}
		w.WriteHeader(http.StatusAccepted)
	})
	slots := make(chan struct{}, 1)
	handler := guardIngress(next, proxies, makeLimiter(1), makeLimiter(2), slots)
	call := func(path, ip string, want int) {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, path, nil)
		r.RemoteAddr = "10.10.0.5:1234"
		r.Header.Set("X-Forwarded-For", ip)
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, r)
		if res.Code != want || (want == 429 && (res.Header().Get("Retry-After") == "" || res.Header().Get("Connection") != "close")) {
			t.Fatalf("%s: got %d and retry %q, want %d", path, res.Code, res.Header().Get("Retry-After"), want)
		}
	}
	call("/webhooks/first", "198.51.100.1", http.StatusAccepted)
	call("/webhooks/second", "198.51.100.1", http.StatusTooManyRequests)
	call("/webhooks/first", "198.51.100.2", http.StatusAccepted)
	call("/webhooks/first", "198.51.100.3", http.StatusTooManyRequests)
	call("/api/endpoints", "198.51.100.1", http.StatusAccepted)
	call("/health", "198.51.100.1", http.StatusAccepted)
	slots <- struct{}{}
	handler = guardIngress(next, proxies, makeLimiter(1), makeLimiter(2), slots)
	call("/webhooks/first", "198.51.100.2", http.StatusTooManyRequests)
}

func TestFrontendAndSecurityHeadersPreserveAPIPaths(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0755); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{
		"index.html": "<html>chromastone</html>", "privacy.html": "<html>Privacy and Retention</html>",
		"robots.txt": "User-agent: *", "assets/index.js": "console.log('ui')", "private.txt": "internal file",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) })
	handler, err := WithFrontend(next, os.DirFS(dir))
	if err != nil {
		t.Fatal(err)
	}
	handler = WithSecurityHeaders(handler)
	for _, test := range []struct {
		path string
		code int
	}{
		{"/", 200}, {"/privacy", 200}, {"/robots.txt", 200}, {"/privacy.html", 418}, {"/privacy/extra", 418},
		{"/private.txt", 418}, {"/assets/index.js", 200}, {"/assets/", 404}, {"/assets/../index.html", 404},
		{"/assets/nonexistent.js", 404}, {"/api/endpoints/id/events", 418}, {"/webhooks/id", 418}, {"/health", 418},
	} {
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, httptest.NewRequest(http.MethodGet, test.path, nil))
		policy := res.Header().Get("Content-Security-Policy")
		connect := "connect-src 'self';"
		if test.path == "/" {
			connect = "connect-src 'self' https://gateway.umami.is/api/send;"
		}
		if !strings.Contains(policy, "; "+connect) || !strings.Contains(policy, "; script-src 'self';") ||
			strings.Contains(policy, "unsafe-") || strings.Contains(policy, "*") || strings.Contains(policy, "cloud.umami.is") {
			t.Errorf("%s: unexpected script or connection policy %q", test.path, policy)
		}
		if res.Code != test.code || !strings.Contains(policy, "frame-ancestors 'none'") || !strings.Contains(policy, "worker-src 'self'") ||
			res.Header().Get("X-Content-Type-Options") != "nosniff" || res.Header().Get("Referrer-Policy") != "no-referrer" {
			t.Errorf("%s: got status %d and headers %v", test.path, res.Code, res.Header())
		}
		if test.path == "/assets/index.js" && !strings.Contains(res.Header().Get("Content-Type"), "javascript") {
			t.Error("JavaScript asset has incorrect content type")
		}
		if test.path == "/privacy" && !strings.Contains(res.Body.String(), "Privacy and Retention") {
			t.Error("privacy route did not serve its own HTML")
		}
		if test.path == "/robots.txt" && !strings.HasPrefix(res.Header().Get("Content-Type"), "text/plain") {
			t.Error("robots.txt has incorrect content type")
		}
	}
	if _, err := WithFrontend(next, os.DirFS(filepath.Join(dir, "assets"))); err == nil {
		t.Fatal("frontend started without its entrypoint")
	}
}

func TestWASMCompilationPolicyIsScopedToSQLWorker(t *testing.T) {
	handler := WithSecurityHeaders(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	for _, test := range []struct {
		path string
		wasm bool
	}{
		{"/assets/sql.worker-AbC123.js", true},
		{"/", false}, {"/privacy", false}, {"/assets/json.worker-AbC123.js", false},
		{"/assets/sqlite3-AbC123.wasm", false}, {"/assets/sql.worker-AbC123/index.js", false}, {"/api/sql.worker-AbC123.js", false},
	} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, test.path, nil))
		policy := response.Header().Get("Content-Security-Policy")
		if strings.Contains(policy, "'wasm-unsafe-eval'") != test.wasm || strings.Contains(policy, "'unsafe-eval'") {
			t.Errorf("%s: unexpected policy %q", test.path, policy)
		}
	}
}

func TestBrowserDirectConnectionPolicyIsScopedToWorker(t *testing.T) {
	handler := WithSecurityHeaders(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	for _, path := range []string{"/", "/privacy", "/assets/sql.worker-test.js", "/api/runner/execute", "/assets/runner-direct.worker-test.js"} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		got := strings.Contains(response.Header().Get("Content-Security-Policy"), "; connect-src https: http:;")
		if got != (path == "/assets/runner-direct.worker-test.js") {
			t.Errorf("%s: unexpected connection policy", path)
		}
	}
}
