package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

func TestCreationServiceLimitAcrossPeers(t *testing.T) {
	mux := http.NewServeMux()
	registerEndpointRoutes(mux, webhook.NewRegistry(10), fixedRate(1, time.Minute, 10), fixedRate(2, time.Hour, 1))
	handler := WithIngressLimits(mux, nil)
	for _, step := range []struct {
		peer, forwarded string
		want            int
	}{
		{"192.0.2.1:1000", "", 201},
		{"192.0.2.1:2000", "198.51.100.42", 429},
		{"192.0.2.2:1000", "", 201},
		{"192.0.2.3:1000", "", 429},
	} {
		r := httptest.NewRequest(http.MethodPost, "/api/endpoints", nil)
		r.RemoteAddr = step.peer
		r.Header.Set("X-Forwarded-For", step.forwarded)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		assertAdmission(t, w, step.want)
	}
}

func TestHistoryLimitsAfterAuthorizationAndAcrossRoutes(t *testing.T) {
	registry := webhook.NewRegistry(10)
	history := webhook.NewHistoryStore(registry, webhook.DefaultHistoryMaxBytes)
	create := func(lifetime time.Duration) (string, string) {
		t.Helper()
		endpoint, token, err := registry.Create(time.Now(), lifetime)
		if err != nil {
			t.Fatal(err)
		}
		return "/api/endpoints/" + endpoint.ID + "/requests", token
	}
	first, firstToken := create(time.Hour)
	second, secondToken := create(time.Hour)
	third, thirdToken := create(time.Hour)
	// Use a separate fixture with a controlled past clock for the expired ID.
	endpoint, expiredToken, err := registry.Create(time.Now().Add(-2*time.Hour), time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	expired := "/api/endpoints/" + endpoint.ID + "/requests"
	mux := http.NewServeMux()
	limits := historyReadLimits{fixedRate(1, time.Minute, 10), fixedRate(2, time.Minute, 1), make(chan struct{}, 2)}
	registerHistoryRoutes(mux, registry, history, limits)
	registerEndpointRoutes(mux, registry, newDefaultCreationRateLimiter(), fixedRate(300, time.Hour, 1))
	registerWebhookCaptureRoute(mux, registry, history)
	events := webhook.NewBroadcaster()
	defer events.Close()
	registerEventRoute(mux, registry, events, streamHeartbeat)
	firstEndpoint := strings.TrimSuffix(first, "/requests")
	webhookPath := "/webhooks/" + strings.TrimPrefix(firstEndpoint, "/api/endpoints/")
	for _, step := range []struct {
		method, path, token string
		want                int
	}{
		{"GET", first, secondToken, 401},
		{"POST", first, firstToken, 405},
		{"GET", expired, expiredToken, 410},
		{"GET", first, firstToken, 200},
		{"GET", first + "/item", firstToken, 429},
		{"GET", second + "/missing", secondToken, 404},
		{"GET", third, thirdToken, 429},
		{"GET", third, "", 401},
		{"GET", firstEndpoint, firstToken, 200},
		{"GET", firstEndpoint + "/events", "", 401},
		{"POST", webhookPath, "", 202},
	} {
		r := httptest.NewRequest(step.method, step.path, nil)
		r.Header.Set("Authorization", "Bearer "+step.token)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		assertAdmission(t, w, step.want)
	}
}

func TestHistoryConcurrentReadsReleaseSlots(t *testing.T) {
	limits := historyReadLimits{fixedRate(100, time.Minute, 10), fixedRate(100, time.Minute, 1), make(chan struct{}, 2)}
	entered, release := make(chan struct{}, 32), make(chan struct{})
	handler := limits.guard(func(w http.ResponseWriter, _ *http.Request, _ webhook.Endpoint) {
		entered <- struct{}{}
		<-release
		w.WriteHeader(http.StatusOK)
	})
	call := func() int {
		w := httptest.NewRecorder()
		handler(w, httptest.NewRequest("GET", "/", nil), webhook.Endpoint{ID: "test"})
		return w.Code
	}
	var workers sync.WaitGroup
	for range 2 {
		workers.Add(1)
		go func() {
			defer workers.Done()
			call()
		}()
		<-entered
	}
	var rejected atomic.Int32
	var contenders sync.WaitGroup
	for range 20 {
		contenders.Add(1)
		go func() {
			defer contenders.Done()
			if call() == 429 {
				rejected.Add(1)
			}
		}()
	}
	contenders.Wait()
	close(release)
	workers.Wait()
	if rejected.Load() != 20 || call() != 200 {
		t.Fatal("history concurrency limit did not reject overflow or release its slots")
	}
}

func TestLimiterSweepsIdleKeysAndBoundsConcurrentAdmissions(t *testing.T) {
	now := time.Now()
	limiter := fixedRate(3, time.Minute, 4)
	limiter.Allow("idle", now)
	var accepted atomic.Int32
	var workers sync.WaitGroup
	for range 20 {
		workers.Add(1)
		go func() {
			defer workers.Done()
			if ok, _ := limiter.Allow("active", now.Add(time.Minute)); ok {
				accepted.Add(1)
			}
		}()
	}
	workers.Wait()
	if accepted.Load() != 3 || len(limiter.windows) != 1 {
		t.Fatalf("accepted %d requests with %d retained keys", accepted.Load(), len(limiter.windows))
	}
}

func assertAdmission(t *testing.T, w *httptest.ResponseRecorder, want int) {
	t.Helper()
	if w.Code != want {
		t.Fatalf("status %d, want %d: %s", w.Code, want, w.Body)
	}
	if want == 429 && (w.Header().Get("Retry-After") == "" || w.Header().Get("Cache-Control") != "no-store") {
		t.Fatal("throttled response must supply Retry-After and no-store")
	}
}
