package runner

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const testHost = "runner-fixture.example.com"

type resolveFunc func(context.Context, string, string) ([]netip.Addr, error)

func (f resolveFunc) LookupNetIP(ctx context.Context, network, host string) ([]netip.Addr, error) {
	return f(ctx, network, host)
}

func fixture(t *testing.T, upstream *httptest.Server) *Service {
	t.Helper()
	values := map[string]string{"CHROMASTONE_RUNNER_ENABLED": "true", "CHROMASTONE_RUNNER_ALLOWED_HOSTS": testHost}
	s, err := NewFromEnv(func(key string) string { return values[key] })
	if err != nil {
		t.Fatal(err)
	}
	s.dns = resolveFunc(func(_ context.Context, network, host string) ([]netip.Addr, error) {
		if network != "ip" || host != testHost+"." {
			return nil, errors.New("unexpected DNS query")
		}
		return []netip.Addr{netip.MustParseAddr("::ffff:93.184.215.14"), netip.MustParseAddr("2606:4700::1111")}, nil
	})
	s.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
		var port string
		if upstream != nil {
			port = "80"
			if upstream.TLS != nil {
				port = "443"
			}
		}
		if network != "tcp" || address != net.JoinHostPort("93.184.215.14", port) || upstream == nil {
			t.Errorf("unexpected dial: %s %s", network, address)
			return nil, errors.New("unexpected dial")
		}
		// Remap the verified literal only at the last socket boundary of this fixture.
		return (&net.Dialer{}).DialContext(ctx, "tcp", upstream.Listener.Addr().String())
	}
	return s
}

func invoke(t *testing.T, s *Service, ctx context.Context, peer string, input executionRequest) *httptest.ResponseRecorder {
	t.Helper()
	// The real client always writes an array, including when no headers are present.
	if input.Headers == nil {
		input.Headers = requestHeaders{}
	}
	payload, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest(http.MethodPost, ExecutePath, bytes.NewReader(payload)).WithContext(ctx)
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Cookie", "browser-cookie=never-forward")
	r.Header.Set("Authorization", "Bearer browser-credential")
	w := httptest.NewRecorder()
	s.executeRequest(w, r, peer, func() (func(), bool) { return func() {}, true })
	return w
}

func checkResult(t *testing.T, w *httptest.ResponseRecorder) result {
	t.Helper()
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body)
	}
	if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Set-Cookie") != "" {
		t.Fatalf("unexpected browser transport headers: %v", w.Header())
	}
	var response result
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	return response
}

func checkFailure(t *testing.T, w *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	var value struct{ Error failure }
	err := json.Unmarshal(w.Body.Bytes(), &value)
	if w.Code != status || err != nil || value.Error.Code != code || value.Error.Message == "" || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected %d %s, got %d %s (%v)", status, code, w.Code, w.Body, err)
	}
}

func TestExecutionMethodsContentAndUpstreamStatus(t *testing.T) {
	t.Setenv("HTTP_PROXY", "http://127.0.0.1:1")
	t.Setenv("NO_PROXY", "")
	type received struct {
		method, host, path, body, auth, cookie, media, encoding string
	}
	requests := make(chan received, 1)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		requests <- received{r.Method, r.Host, r.URL.RequestURI(), string(data), r.Header.Get("Authorization"),
			r.Header.Get("Cookie"), r.Header.Get("Content-Type"), r.Header.Get("Accept-Encoding")}
		w.Header().Add("Set-Cookie", "upstream=safe-fixture")
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusTeapot)
		_, _ = io.WriteString(w, `{"result":false}`)
	}))
	defer upstream.Close()
	s := fixture(t, upstream)
	tests := []struct{ method, body, media string }{
		{"GET", "", ""}, {"POST", "key=one+two&key=three", "application/x-www-form-urlencoded"},
		{"PUT", `{"n":1}`, "application/json"}, {"PATCH", "a\nb", "text/plain"},
		{"DELETE", "", ""}, {"HEAD", "", ""}, {"OPTIONS", "", ""},
	}
	for _, test := range tests {
		t.Run(test.method, func(t *testing.T) {
			headers := requestHeaders{{Name: "Authorization", Value: "Bearer explicit-fixture"}}
			if test.media != "" {
				headers = append(headers, header{Name: "Content-Type", Value: test.media})
			}
			w := invoke(t, s, context.Background(), "client", executionRequest{
				Method: test.method, URL: "http://" + testHost + ":80/path?tag=one&tag=%2B", Body: test.body, Headers: headers,
			})
			response := checkResult(t, w)
			got := <-requests
			want := received{test.method, testHost, "/path?tag=one&tag=%2B", test.body, "Bearer explicit-fixture", "", test.media, "identity"}
			if got != want {
				t.Fatalf("upstream request: %+v, want %+v", got, want)
			}
			if response.Status != 418 || response.StatusText != "I'm a teapot" || response.DurationMS < 0 {
				t.Fatalf("unexpected upstream status: %+v", response)
			}
			if (test.method == "HEAD" && response.BodyState != "empty") ||
				(test.method != "HEAD" && (response.Body != `{"result":false}` || response.BodyBytes != 16)) {
				t.Fatalf("unexpected response body: %+v", response)
			}
		})
	}
}

func TestRedirectIsInspectableAndNeverFollowed(t *testing.T) {
	var requests atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		w.Header().Set("Location", "http://"+testHost+"/other")
		w.WriteHeader(http.StatusTemporaryRedirect)
	}))
	defer upstream.Close()
	s := fixture(t, upstream)
	response := checkResult(t, invoke(t, s, context.Background(), "client", executionRequest{Method: "GET", URL: upstreamURL()}))
	if requests.Load() != 1 || response.Status != 307 || len(response.Headers) == 0 {
		t.Fatalf("unexpected redirect handling: %+v, %d upstream requests", response, requests.Load())
	}
}

func upstreamURL() string { return "http://" + testHost + "/test" }

func TestTLSVerificationAndNoRetry(t *testing.T) {
	upstream := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("request reached an upstream with an untrusted certificate")
	}))
	defer upstream.Close()
	s := fixture(t, upstream)
	dial := s.dial
	var attempts atomic.Int32
	s.dial = func(ctx context.Context, network, addr string) (net.Conn, error) {
		attempts.Add(1)
		return dial(ctx, network, addr)
	}
	checkFailure(t, invoke(t, s, context.Background(), "client", executionRequest{Method: "PUT", URL: "https://" + testHost}), 502, "network_error")
	if attempts.Load() != 1 {
		t.Fatalf("dialed %d times", attempts.Load())
	}
}

func TestDestinationPolicy(t *testing.T) {
	for _, value := range []string{"127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "100.100.100.200", "169.254.169.254",
		"168.63.129.16", "192.0.2.1", "198.19.0.1", "203.0.113.5", "0.0.0.0", "224.0.0.1", "240.0.0.1", "255.255.255.255",
		"::", "::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "fc00::1", "fe80::1%eth0", "ff00::1", "2001:db8::1",
		"3fff::1", "2002::1", "64:ff9b::1", "2001::1", "100::1"} {
		if publicAddress(netip.MustParseAddr(value)) {
			t.Errorf("allowed special address %s", value)
		}
	}
	for _, value := range []string{"93.184.215.14", "::ffff:93.184.215.14", "2606:4700::1111"} {
		if !publicAddress(netip.MustParseAddr(value)) {
			t.Errorf("blocked public address %s", value)
		}
	}
	s := fixture(t, nil)
	s.dns = resolveFunc(func(_ context.Context, _, _ string) ([]netip.Addr, error) {
		t.Fatal("invalid destination reached DNS")
		return nil, nil
	})
	for _, test := range []struct {
		url, code string
		status    int
	}{
		{"http://other.example.com", "destination_blocked", 403}, {"http://127.0.0.1", "destination_blocked", 403},
		{"http://[::1]", "destination_blocked", 403}, {"http://" + testHost + ".", "destination_blocked", 403},
		{"ftp://" + testHost, "invalid_url", 400}, {"http://" + testHost + ":8080", "invalid_port", 400},
		{"https://" + testHost + ":80", "invalid_port", 400}, {"http://" + testHost + ":", "invalid_port", 400},
		{"http://user:secret@" + testHost, "invalid_url", 400}, {"https://" + testHost + "#fragment", "invalid_url", 400},
		{"http://" + testHost + "/?x=%zz", "invalid_url", 400}, {"//" + testHost, "invalid_url", 400},
	} {
		checkFailure(t, invoke(t, s, context.Background(), test.url, executionRequest{Method: "GET", URL: test.url}), test.status, test.code)
	}
	// A single blocked answer fails the entire DNS result before any connection.
	s.dns = resolveFunc(func(_ context.Context, _, _ string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("93.184.215.14"), netip.MustParseAddr("::ffff:10.0.0.1")}, nil
	})
	checkFailure(t, invoke(t, s, context.Background(), "client", executionRequest{Method: "GET", URL: upstreamURL()}), 403, "destination_blocked")
}

func TestValidationAndLimits(t *testing.T) {
	s := fixture(t, nil)
	s.config.requestBytes = 8
	for _, name := range []string{"Connection", "Host", "Content-Length", "Te", "Expect", "Upgrade", "Proxy-Authorization",
		"Forwarded", "X_Forwarded_For", "X-Original-URL", "Content-Encoding", "Accept-Encoding", "bad header"} {
		checkFailure(t, invoke(t, s, context.Background(), name, executionRequest{Method: "POST", URL: upstreamURL(), Headers: requestHeaders{{name, "fixture"}}}), 400, "invalid_header")
	}
	for _, test := range []struct {
		method, body, code string
		headers            requestHeaders
		status             int
	}{
		{"CONNECT", "", "invalid_method", nil, 400}, {"TRACE", "", "invalid_method", nil, 400},
		{"GET", "data", "invalid_body", nil, 400}, {"POST", "123456789", "request_too_large", nil, 413},
		{"POST", "bad-json", "invalid_body", requestHeaders{{"Content-Type", "application/json"}}, 400},
		{"POST", "", "invalid_header", requestHeaders{{"X-Note", "ok\r\nInvalid: yes"}}, 400},
		{"POST", "", "invalid_header", requestHeaders{{"X-Note", ""}, {"x-note", "duplicate"}}, 400},
		{"POST", "", "headers_too_large", requestHeaders{{"X-Note", strings.Repeat("x", s.config.headerBytes)}}, 413},
	} {
		checkFailure(t, invoke(t, s, context.Background(), test.code, executionRequest{
			Method: test.method, URL: upstreamURL(), Body: test.body, Headers: test.headers,
		}), test.status, test.code)
	}
	checkFailure(t, invoke(t, s, context.Background(), "long", executionRequest{Method: "GET", URL: upstreamURL() + strings.Repeat("x", s.config.urlBytes)}), 400, "invalid_url")
	checkFailure(t, invoke(t, s, context.Background(), "expanded", executionRequest{Method: "GET", URL: upstreamURL() + strings.Repeat("é", 1000)}), 400, "invalid_url")

	for _, test := range []struct {
		data, kind, site, code string
		status                 int
	}{
		{`{"url":"x"} {}`, "application/json", "", "invalid_request", 400},
		{`{"headers":[` + strings.Repeat("{},", 128) + `{}]}`, "application/json", "", "invalid_request", 400},
		{strings.Repeat(" ", 256<<10), "application/json", "", "request_too_large", 413},
		{"{}", "text/plain", "", "invalid_content_type", 415}, {"{}", "application/json", "cross-site", "cross_origin", 403},
	} {
		r := httptest.NewRequest(http.MethodPost, ExecutePath, strings.NewReader(test.data))
		r.ContentLength = -1 // Exercise the streaming envelope cap.
		r.Header.Set("Content-Type", test.kind)
		r.Header.Set("Sec-Fetch-Site", test.site)
		w := httptest.NewRecorder()
		s.executeRequest(w, r, "other", func() (func(), bool) { return func() {}, true })
		checkFailure(t, w, test.status, test.code)
	}
}

func TestResponseBounds(t *testing.T) {
	for _, test := range []struct {
		body, media, encoding, state, display string
		truncated                             bool
		captured                              int
	}{
		{"a€b", "text/plain", "", "text", "a", true, 3}, {"abc", "text/plain", "", "text", "abc", false, 3},
		{"test", "application/octet-stream", "", "unsupported", "", true, 3},
		{"abc", "text/plain", "gzip", "unsupported", "", false, 3},
		{"abc", "text/plain; charset=iso-8859-1", "", "unsupported", "", false, 3},
		{"", "", "", "empty", "", false, 0},
	} {
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			if test.media != "" {
				w.Header().Set("Content-Type", test.media)
			}
			if test.encoding != "" {
				w.Header().Set("Content-Encoding", test.encoding)
			}
			_, _ = io.WriteString(w, test.body)
		}))
		s := fixture(t, upstream)
		s.config.bodyBytes = 3
		response := checkResult(t, invoke(t, s, context.Background(), "client", executionRequest{Method: "GET", URL: upstreamURL()}))
		upstream.Close()
		if response.BodyBytes != test.captured || response.Body != test.display || response.Truncated != test.truncated || response.BodyState != test.state {
			t.Fatalf("invalid capture: %+v for %+v", response, test)
		}
	}
	largeHeaders := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-Large", strings.Repeat("x", 20<<10))
		w.WriteHeader(200)
	}))
	defer largeHeaders.Close()
	checkFailure(t, invoke(t, fixture(t, largeHeaders), context.Background(), "client", executionRequest{Method: "GET", URL: upstreamURL()}), 502, "network_error")
}

func TestDeadlineAndCancellation(t *testing.T) {
	for _, cancelled := range []bool{false, true} {
		entered := make(chan struct{})
		exited := make(chan struct{})
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(200)
			w.(http.Flusher).Flush()
			close(entered)
			<-r.Context().Done()
			close(exited)
		}))
		s := fixture(t, upstream)
		ctx, cancel := context.WithCancel(context.Background())
		if cancelled {
			go func() { <-entered; cancel() }()
		} else {
			s.config.deadline = 100 * time.Millisecond
		}
		w := invoke(t, s, ctx, "client", executionRequest{Method: "GET", URL: upstreamURL()})
		cancel()
		if cancelled {
			checkFailure(t, w, 408, "cancelled")
		} else {
			checkFailure(t, w, 504, "timeout")
		}
		select {
		case <-exited:
		case <-time.After(2 * time.Second):
			t.Error("upstream connection did not observe cancellation")
		}
		upstream.Close()
	}
}

func TestAdmissionLimitsAndReclamation(t *testing.T) {
	s := fixture(t, nil)
	c := s.config
	c.concurrent, c.perClient, c.clientRate, c.globalRate, c.clients = 2, 1, 2, 3, 2
	now := time.Now()
	allow := func(client string, at time.Time) func() {
		t.Helper()
		release, retry := s.admission.acquire(c, client, at)
		if release == nil || retry != 0 {
			t.Fatalf("admission denied: %s, %v", client, retry)
		}
		return release
	}
	deny := func(client string, at time.Time, want time.Duration) {
		t.Helper()
		if release, retry := s.admission.acquire(c, client, at); release != nil || retry != want {
			t.Fatalf("unexpected admission for %s or retry %v, want %v", client, retry, want)
		}
	}
	first := allow("first", now)
	deny("first", now, time.Second) // Per-client concurrency.
	second := allow("second", now)
	c.clients = 3
	deny("third", now, time.Second) // Global concurrency.
	c.clients = 2
	first()
	second()
	deny("third", now, time.Minute) // A full table fails closed.
	allow("first", now)()
	deny("second", now, time.Hour) // Global budget.
	allow("third", now.Add(time.Hour))()
	allow("third", now.Add(time.Hour))()
	deny("third", now.Add(time.Hour), time.Minute) // Per-client rate.

	s.config.globalRate = c.globalRate
	s.admission.requests = c.globalRate
	w := invoke(t, s, context.Background(), "other", executionRequest{Method: "GET", URL: upstreamURL()})
	checkFailure(t, w, 429, "rate_limited")
	if w.Header().Get("Retry-After") == "" {
		t.Fatal("429 omitted Retry-After")
	}
}

func TestConcurrentHandlersReleaseTheirSlots(t *testing.T) {
	s := fixture(t, nil)
	s.config.concurrent, s.config.perClient = 2, 1
	entered := make(chan struct{}, 2)
	s.dns = resolveFunc(func(ctx context.Context, _, _ string) ([]netip.Addr, error) {
		entered <- struct{}{}
		<-ctx.Done()
		return nil, ctx.Err()
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	input := executionRequest{Method: "GET", URL: upstreamURL()}
	done := make(chan *httptest.ResponseRecorder, 2)
	for _, peer := range []string{"first", "second"} {
		go func() { done <- invoke(t, s, ctx, peer, input) }()
		select {
		case <-entered:
		case <-time.After(2 * time.Second):
			t.Fatal("request did not reach the resolver")
		}
		checkFailure(t, invoke(t, s, ctx, peer, input), 429, "rate_limited")
	}
	checkFailure(t, invoke(t, s, ctx, "third", input), 429, "rate_limited")
	cancel()
	for range 2 {
		select {
		case response := <-done:
			checkFailure(t, response, 408, "cancelled")
		case <-time.After(2 * time.Second):
			t.Fatal("request did not release its admission")
		}
	}
	if release, _ := s.admission.acquire(s.config, "third", time.Now()); release == nil {
		t.Fatal("cancelled requests kept their slots")
	} else {
		release()
	}
}

func TestDisabledFlagAndSecretSafeErrors(t *testing.T) {
	s, err := NewFromEnv(func(string) string { return "" })
	if err != nil {
		t.Fatal(err)
	}
	s.dns = resolveFunc(func(_ context.Context, _, _ string) ([]netip.Addr, error) {
		t.Fatal("disabled endpoint contacted DNS")
		return nil, nil
	})
	status := httptest.NewRecorder()
	s.Status(status, httptest.NewRequest(http.MethodGet, StatusPath, nil))
	if status.Code != 200 || strings.TrimSpace(status.Body.String()) != `{"enabled":false}` || status.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("unexpected status: %+v", status)
	}
	checkFailure(t, invoke(t, s, context.Background(), "client", executionRequest{}), 503, "runner_disabled")
	if _, err := NewFromEnv(func(key string) string {
		if key == "CHROMASTONE_RUNNER_ENABLED" {
			return "true"
		}
		return "*.example.com"
	}); err == nil {
		t.Fatal("accepted a wildcard destination")
	}
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	defer slog.SetDefault(previous)
	s = fixture(t, nil)
	s.dial = func(context.Context, string, string) (net.Conn, error) {
		return nil, errors.New("private-dial-detail")
	}
	w := invoke(t, s, context.Background(), "client", executionRequest{Method: "POST", URL: upstreamURL() + "?token=private-query",
		Body: "private-body", Headers: requestHeaders{{"Authorization", "Bearer private-credential"}}})
	checkFailure(t, w, 502, "network_error")
	for _, secret := range []string{"private-query", "private-body", "private-credential", "private-dial-detail", testHost} {
		if strings.Contains(logs.String()+w.Body.String(), secret) {
			t.Errorf("runner disclosed %s", secret)
		}
	}
}

type fakeBudget struct {
	err   error
	calls int
}

func (f *fakeBudget) reserve(context.Context, int64, quotaLimits) (time.Time, error) {
	f.calls++
	return time.Now().Add(time.Hour), f.err
}

func (f *fakeBudget) read(context.Context, int64, quotaLimits) (usage, error) {
	return usage{Remaining: 5}, f.err
}

func TestHostedExecutionKeepsRejectedRequestsOutsideUpstream(t *testing.T) {
	var upstreamCalls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalls.Add(1)
		if r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" {
			t.Error("browser credentials escaped to upstream")
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()
	s := fixture(t, upstream)
	budget := &fakeBudget{}
	s.hosted = &hosted{
		store: budget, eligible: map[int64]struct{}{1: {}},
		slots: accountSlots{active: make(map[int64]int)},
	}
	call := func(id int64, ctx context.Context) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, ExecutePath, strings.NewReader(
			`{"method":"GET","url":"http://`+testHost+`/","headers":[]}`)).WithContext(ctx)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Cookie", "chromastone-session=synthetic")
		r.Header.Set("Authorization", "Bearer synthetic")
		w := httptest.NewRecorder()
		s.Execute(w, r, "fixture", id)
		return w
	}
	checkFailure(t, call(0, t.Context()), 403, "beta_ineligible")
	checkFailure(t, call(2, t.Context()), 403, "beta_ineligible")
	if budget.calls != 0 || upstreamCalls.Load() != 0 {
		t.Fatal("ineligible request entered admission")
	}
	budget.err = errors.New("private database error")
	w := call(1, t.Context())
	checkFailure(t, w, 503, "runner_unavailable")
	if strings.Contains(w.Body.String(), "private database") {
		t.Fatal("error leaked database details")
	}
	budget.err = errQuota
	w = call(1, t.Context())
	checkFailure(t, w, 429, "quota_exhausted")
	if w.Header().Get("Retry-After") == "" || upstreamCalls.Load() != 0 {
		t.Fatal("quota rejection reached upstream or omitted retry")
	}
	budget.err = nil
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	checkFailure(t, call(1, ctx), 408, "cancelled")
	if s.hosted.slots.total != 0 {
		t.Fatal("cancelled request leaked a slot")
	}
	checkResult(t, call(1, t.Context()))
	s.dns = resolveFunc(func(context.Context, string, string) ([]netip.Addr, error) {
		return nil, errors.New("synthetic resolver failure")
	})
	checkFailure(t, call(1, t.Context()), 502, "network_error")
	if upstreamCalls.Load() != 1 || budget.calls != 5 || s.hosted.slots.total != 0 {
		t.Fatal("admission, cancellation accounting, or slot release incorrect")
	}
	m := &s.metrics
	if m.admitted.Load() != 3 || m.rejected.Load() != 4 || m.completed.Load() != 1 ||
		m.failed.Load() != 1 || m.cancelled.Load() != 1 || m.exhausted.Load() != 1 {
		t.Fatal("pre-reservation rejections and admitted outcomes were misclassified")
	}
}
