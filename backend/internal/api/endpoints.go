package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

type endpointMetadata struct {
	ID          string    `json:"id"`
	CreatedAt   time.Time `json:"created_at"`
	ExpiresAt   time.Time `json:"expires_at"`
	WebhookPath string    `json:"webhook_path"`
}

type createEndpointResponse struct {
	Endpoint        endpointMetadata `json:"endpoint"`
	ManagementToken string           `json:"management_token"`
}

type getEndpointResponse struct {
	Endpoint endpointMetadata `json:"endpoint"`
}

type apiError struct {
	Error apiErrorDetail `json:"error"`
}

type apiErrorDetail struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func registerEndpointRoutes(mux *http.ServeMux, registry *webhook.Registry, limiter, global *CreationRateLimiter) {
	mux.HandleFunc("/api/endpoints", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", http.MethodPost)
			writeAPIError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}

		now := time.Now()
		if allowed, retryAfter := limiter.Allow(endpointCreationPeer(r), now); !allowed {
			w.Header().Set("Retry-After", retryAfterHeader(retryAfter))
			writeAPIError(w, http.StatusTooManyRequests, "rate_limited", "endpoint creation rate limit exceeded")
			return
		}

		if allowed, retryAfter := global.Allow("all", now); !allowed {
			w.Header().Set("Retry-After", retryAfterHeader(retryAfter))
			writeAPIError(w, http.StatusTooManyRequests, "rate_limited", "service endpoint creation is busy; try again later")
			return
		}
		endpoint, managementToken, err := registry.Create(now, webhook.DefaultEndpointLifetime)
		if errors.Is(err, webhook.ErrCapacityReached) {
			writeAPIError(w, http.StatusServiceUnavailable, "registry_full", "endpoint capacity reached; try again later")
			return
		}
		if err != nil {
			writeAPIError(w, http.StatusInternalServerError, "endpoint_creation_failed", "could not create endpoint")
			return
		}

		writeJSON(w, http.StatusCreated, createEndpointResponse{
			Endpoint:        endpointMetadataFor(endpoint),
			ManagementToken: managementToken,
		})
	})

	mux.HandleFunc("/api/endpoints/{id}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", http.MethodGet)
			writeAPIError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}

		if endpoint, ok := authorizeEndpoint(w, r, registry); ok {
			writeJSON(w, http.StatusOK, getEndpointResponse{Endpoint: endpointMetadataFor(endpoint)})
		}
	})

	// Keep malformed or extra path segments under the API namespace in the same JSON format.
	mux.HandleFunc("/api/endpoints/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		writeAPIError(w, http.StatusNotFound, "endpoint_not_found", "endpoint not found")
	})
}

func authorizeEndpoint(w http.ResponseWriter, r *http.Request, registry *webhook.Registry) (webhook.Endpoint, bool) {
	endpoint, err := registry.GetAuthorized(r.PathValue("id"), bearerToken(r), time.Now())
	switch {
	case errors.Is(err, webhook.ErrUnauthorized):
		w.Header().Set("WWW-Authenticate", "Bearer")
		writeAPIError(w, http.StatusUnauthorized, "unauthorized", "a valid management token is required")
	case errors.Is(err, webhook.ErrNotFound):
		writeAPIError(w, http.StatusNotFound, "endpoint_not_found", "endpoint not found")
	case errors.Is(err, webhook.ErrExpired):
		writeAPIError(w, http.StatusGone, "endpoint_expired", "endpoint has expired")
	case err != nil:
		writeAPIError(w, http.StatusInternalServerError, "endpoint_lookup_failed", "could not retrieve endpoint")
	default:
		return endpoint, true
	}
	return webhook.Endpoint{}, false
}

func authorizedEndpointGET(registry *webhook.Registry, handler func(http.ResponseWriter, *http.Request, webhook.Endpoint)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", http.MethodGet)
			writeAPIError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		if endpoint, ok := authorizeEndpoint(w, r, registry); ok {
			handler(w, r, endpoint)
		}
	}
}

func endpointMetadataFor(endpoint webhook.Endpoint) endpointMetadata {
	return endpointMetadata{
		ID:          endpoint.ID,
		CreatedAt:   endpoint.CreatedAt,
		ExpiresAt:   endpoint.ExpiresAt,
		WebhookPath: "/webhooks/" + endpoint.ID,
	}
}

func bearerToken(r *http.Request) string {
	parts := strings.Fields(r.Header.Get("Authorization"))
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return ""
	}
	return parts[1]
}

func writeAPIError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, apiError{Error: apiErrorDetail{Code: code, Message: message}})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
