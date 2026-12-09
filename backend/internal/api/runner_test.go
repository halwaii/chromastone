package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/halwaii/chromastone/backend/internal/runner"
)

func TestRunnerUsesVerifiedClientIP(t *testing.T) {
	env := map[string]string{
		"CHROMASTONE_RUNNER_ENABLED": "true", "CHROMASTONE_RUNNER_ALLOWED_HOSTS": "example.com",
		"CHROMASTONE_RUNNER_CLIENT_REQUESTS_PER_MINUTE": "1",
	}
	service, err := runner.NewFromEnv(func(key string) string { return env[key] })
	if err != nil {
		t.Fatal(err)
	}
	proxies, err := TrustedProxyCIDRs("192.0.2.0/24")
	if err != nil {
		t.Fatal(err)
	}
	handler := WithRunner(NewHandler(), service, proxies)
	for _, test := range []struct {
		peer, forwarded string
		status          int
	}{
		{"198.51.100.1:1234", "198.51.100.2", 403},
		{"198.51.100.1:1234", "198.51.100.3", 429},
		{"192.0.2.1:1234", "198.51.100.2", 403},
		{"192.0.2.1:1234", "198.51.100.3, 198.51.100.2", 429},
		{"192.0.2.1:1234", "198.51.100.3", 403},
	} {
		// The destination fails the allowlist before DNS, but still consumes a client admission.
		request := httptest.NewRequest(http.MethodPost, runner.ExecutePath, strings.NewReader(`{"method":"GET","url":"https://other.example.com/"}`))
		request.RemoteAddr = test.peer
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-Forwarded-For", test.forwarded)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != test.status {
			t.Errorf("peer %s forwarding %s: got %d, want %d", test.peer, test.forwarded, response.Code, test.status)
		}
	}
}
