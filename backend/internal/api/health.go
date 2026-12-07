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
	mux := http.NewServeMux()
	mux.HandleFunc("/health", health)
	registerEndpointRoutes(mux, registry)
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
