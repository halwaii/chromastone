package api

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

func createStreamEndpoint(t *testing.T, registry *webhook.Registry, lifetime time.Duration) (webhook.Endpoint, string) {
	t.Helper()
	endpoint, token, err := registry.Create(time.Now(), lifetime)
	if err != nil {
		t.Fatal(err)
	}
	return endpoint, token
}

func streamPath(endpoint webhook.Endpoint) string {
	return "/api/endpoints/" + endpoint.ID + "/events"
}

func openEventStream(t *testing.T, ctx context.Context, server *httptest.Server, path, token string) *bufio.Reader {
	t.Helper()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, server.URL+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+token)
	client := *server.Client()
	client.Timeout = 8 * time.Second
	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = response.Body.Close() })
	if response.StatusCode != http.StatusOK ||
		response.Header.Get("Content-Type") != "text/event-stream" ||
		response.Header.Get("Cache-Control") != "no-store" ||
		response.Header.Get("X-Accel-Buffering") != "no" {
		t.Fatalf("event stream status = %d, headers = %v", response.StatusCode, response.Header)
	}
	reader := bufio.NewReader(response.Body)
	if frame := readEventFrame(t, reader); frame != ": connected\nretry: 3000\n\n" {
		t.Fatalf("unexpected initial frame %q", frame)
	}
	return reader
}

func readEventFrame(t *testing.T, reader *bufio.Reader) string {
	t.Helper()
	var frame strings.Builder
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatal(err)
		}
		frame.WriteString(line)
		if line == "\n" {
			return frame.String()
		}
	}
}

func TestEventStreamAuthorization(t *testing.T) {
	registry := webhook.NewRegistry(2)
	b := webhook.NewBroadcaster()
	first, token := createStreamEndpoint(t, registry, time.Hour)
	_, otherToken := createStreamEndpoint(t, registry, time.Hour)
	handler := NewHandlerWithEvents(registry, newDefaultCreationRateLimiter(), webhook.NewHistoryStoreWithEvents(registry, webhook.DefaultHistoryMaxBytes, b), b)
	for _, test := range []struct {
		method, path, token string
		code                int
	}{
		{http.MethodGet, streamPath(first), "", http.StatusUnauthorized},
		{http.MethodGet, streamPath(first), "bad-token", http.StatusUnauthorized},
		{http.MethodGet, streamPath(first), otherToken, http.StatusUnauthorized},
		{http.MethodGet, streamPath(first) + "?token=" + url.QueryEscape(token), "", http.StatusUnauthorized},
		{http.MethodGet, "/api/endpoints/unknown/events", token, http.StatusNotFound},
		{http.MethodPost, streamPath(first), token, http.StatusMethodNotAllowed},
	} {
		response := historyRequest(handler, test.method, test.path, test.token)
		requireHistoryStatus(t, response, test.code)
		if response.Code == http.StatusUnauthorized && response.Header().Get("WWW-Authenticate") != "Bearer" {
			t.Fatal("missing bearer challenge")
		}
	}
}

func TestEventStreamsDeliverOnlyEndpointSummaries(t *testing.T) {
	registry := webhook.NewRegistry(2)
	b := webhook.NewBroadcaster()
	history := webhook.NewHistoryStoreWithEvents(registry, webhook.DefaultHistoryMaxBytes, b)
	handler := NewHandlerWithEvents(registry, newDefaultCreationRateLimiter(), history, b)
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	t.Cleanup(b.Close)
	first, firstToken := createStreamEndpoint(t, registry, time.Hour)
	second, secondToken := createStreamEndpoint(t, registry, time.Hour)
	a := openEventStream(t, context.Background(), server, streamPath(first), firstToken)
	z := openEventStream(t, context.Background(), server, streamPath(second), secondToken)

	for _, test := range []struct {
		endpoint webhook.Endpoint
		reader   *bufio.Reader
	}{
		{first, a},
		{second, z},
	} {
		request := httptest.NewRequest(http.MethodPut, "/webhooks/"+test.endpoint.ID+"?secret=query", strings.NewReader("secret-body"))
		request.Header.Set("X-Sensitive", "secret-header")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != http.StatusAccepted {
			t.Fatalf("capture status = %d", response.Code)
		}
		var capture captureAcceptedResponse
		if err := json.Unmarshal(response.Body.Bytes(), &capture); err != nil {
			t.Fatal(err)
		}
		frame := readEventFrame(t, test.reader)
		data, ok := strings.CutPrefix(frame, "event: request\ndata: ")
		if !ok || strings.Contains(frame, "secret") {
			t.Fatalf("expected only a request summary, got %q", frame)
		}
		var summary webhook.RequestSummary
		if err := json.Unmarshal([]byte(data), &summary); err != nil {
			t.Fatal(err)
		}
		if summary.ID != capture.RequestID || summary.Method != http.MethodPut ||
			summary.BodySizeBytes != len("secret-body") || !summary.ReceivedAt.Equal(capture.ReceivedAt) {
			t.Fatalf("unexpected summary %+v", summary)
		}
	}
}

func TestEventStreamOutlivesNormalWriteTimeout(t *testing.T) {
	for _, protocol := range []string{"HTTP/1.1", "HTTP/2"} {
		t.Run(protocol, func(t *testing.T) {
			registry := webhook.NewRegistry(1)
			b := webhook.NewBroadcaster()
			mux := http.NewServeMux()
			registerEventRoute(mux, registry, b, 20*time.Millisecond)
			server := httptest.NewUnstartedServer(mux)
			server.Config.WriteTimeout = 250 * time.Millisecond
			if protocol == "HTTP/2" {
				server.EnableHTTP2 = true
				server.StartTLS()
			} else {
				server.Start()
			}
			t.Cleanup(server.Close)
			t.Cleanup(b.Close)
			endpoint, token := createStreamEndpoint(t, registry, time.Hour)
			reader := openEventStream(t, context.Background(), server, streamPath(endpoint), token)
			started := time.Now()
			for {
				if frame := readEventFrame(t, reader); frame != ": heartbeat\n\n" {
					t.Fatalf("heartbeat = %q", frame)
				}
				if time.Since(started) > 400*time.Millisecond {
					return
				}
			}
		})
	}
}

func TestEventStreamEndsAtExpiry(t *testing.T) {
	registry := webhook.NewRegistry(1)
	b := webhook.NewBroadcaster()
	mux := http.NewServeMux()
	registerEventRoute(mux, registry, b, time.Hour)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	t.Cleanup(b.Close)
	endpoint, token := createStreamEndpoint(t, registry, time.Second)
	reader := openEventStream(t, context.Background(), server, streamPath(endpoint), token)
	if _, err := reader.ReadByte(); err != io.EOF {
		t.Fatalf("expired stream read = %v, want EOF", err)
	}
	requireHistoryStatus(t, historyRequest(mux, http.MethodGet, streamPath(endpoint), token), http.StatusGone)
}

func TestEventStreamsExitOnCancellationAndShutdown(t *testing.T) {
	registry := webhook.NewRegistry(1)
	b := webhook.NewBroadcaster()
	mux := http.NewServeMux()
	registerEventRoute(mux, registry, b, time.Hour)
	finished := make(chan struct{}, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mux.ServeHTTP(w, r)
		finished <- struct{}{}
	}))
	t.Cleanup(server.Close)
	t.Cleanup(b.Close)
	endpoint, token := createStreamEndpoint(t, registry, time.Hour)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	openEventStream(t, ctx, server, streamPath(endpoint), token)
	reader := openEventStream(t, context.Background(), server, streamPath(endpoint), token)

	waitForExit := func() {
		t.Helper()
		select {
		case <-finished:
		case <-time.After(3 * time.Second):
			t.Fatal("event handler did not exit and release its subscription")
		}
	}
	cancel()
	waitForExit()
	b.Close()
	waitForExit()
	if _, err := reader.ReadByte(); err != io.EOF {
		t.Fatalf("shutdown stream read = %v, want EOF", err)
	}
	requireHistoryStatus(t, historyRequest(mux, http.MethodGet, streamPath(endpoint), token), http.StatusServiceUnavailable)
}
