package api

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

type healthResponse struct {
	Status string `json:"status"`
}

// NewHandler returns the HTTP handler for the public API routes.
func NewHandler() http.Handler {
	return NewHandlerWithRegistry(webhook.NewRegistry(webhook.DefaultRegistryCapacity))
}

// NewHandlerWithRegistry builds the API handler with a supplied endpoint registry.
// It is primarily useful for deterministic tests and custom in-process limits.
func NewHandlerWithRegistry(registry *webhook.Registry) http.Handler {
	return NewHandlerWithRegistryAndLimiter(registry, newDefaultCreationRateLimiter())
}

// NewHandlerWithConfig builds the API handler using the supplied endpoint registry
// and endpoint-creation rate-limit configuration.
func NewHandlerWithConfig(registry *webhook.Registry, config CreationRateLimitConfig) (http.Handler, error) {
	limiter, err := NewCreationRateLimiter(config)
	if err != nil {
		return nil, err
	}
	return NewHandlerWithDependencies(registry, limiter, discardCaptureSink()), nil
}

// NewHandlerWithRegistryAndLimiter builds the API handler with explicit dependencies.
func NewHandlerWithRegistryAndLimiter(registry *webhook.Registry, limiter *CreationRateLimiter) http.Handler {
	return NewHandlerWithDependencies(registry, limiter, discardCaptureSink())
}

// NewHandlerWithCaptureSink builds the API handler with a supplied request-capture sink.
func NewHandlerWithCaptureSink(registry *webhook.Registry, sink webhook.CaptureSink) http.Handler {
	return NewHandlerWithDependencies(registry, newDefaultCreationRateLimiter(), sink)
}

// NewHandlerWithDependencies builds the API handler with explicit registry,
// rate-limiter, and request-capture sink dependencies.
func NewHandlerWithDependencies(registry *webhook.Registry, limiter *CreationRateLimiter, sink webhook.CaptureSink) http.Handler {
	return newMux(registry, limiter, sink)
}

// NewHandlerWithHistory wires capture and authenticated history to the same store.
func NewHandlerWithHistory(registry *webhook.Registry, limiter *CreationRateLimiter, history *webhook.HistoryStore) http.Handler {
	return newHistoryMux(registry, limiter, history)
}

// NewHandlerWithEvents adds live streams to the capture and history API.
func NewHandlerWithEvents(registry *webhook.Registry, limiter *CreationRateLimiter, history *webhook.HistoryStore, events *webhook.Broadcaster) http.Handler {
	mux := newHistoryMux(registry, limiter, history)
	registerEventRoute(mux, registry, events, streamHeartbeat)
	return mux
}

func newHistoryMux(registry *webhook.Registry, limiter *CreationRateLimiter, history *webhook.HistoryStore) *http.ServeMux {
	mux := newMux(registry, limiter, history)
	registerHistoryRoutes(mux, registry, history, newHistoryReadLimits())
	return mux
}

func newMux(registry *webhook.Registry, limiter *CreationRateLimiter, sink webhook.CaptureSink) *http.ServeMux {
	if sink == nil {
		sink = discardCaptureSink()
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/health", health)
	registerEndpointRoutes(mux, registry, limiter, fixedRate(300, time.Hour, 1))
	registerWebhookCaptureRoute(mux, registry, sink)
	return mux
}

func discardCaptureSink() webhook.CaptureSink {
	return webhook.CaptureSinkFunc(func(context.Context, webhook.CapturedRequest) error { return nil })
}

func health(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(healthResponse{Status: "ok"}); err != nil {
		// The response may already be partially written, so there is no useful
		// recovery action to take here.
		return
	}
}
