package api

import (
	"encoding/json"
	"net/http"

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
	return NewHandlerWithRegistryAndLimiter(registry, limiter), nil
}

// NewHandlerWithRegistryAndLimiter builds the API handler with explicit dependencies.
func NewHandlerWithRegistryAndLimiter(registry *webhook.Registry, limiter *CreationRateLimiter) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", health)
	registerEndpointRoutes(mux, registry, limiter)
	return mux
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
