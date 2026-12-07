package api

import (
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

type requestHistoryResponse struct {
	Requests   []webhook.RequestSummary `json:"requests"`
	NextOffset *int                     `json:"next_offset,omitempty"`
}

type historyReadLimits struct {
	perEndpoint, global *CreationRateLimiter
	inFlight            chan struct{}
}

func newHistoryReadLimits() historyReadLimits {
	return historyReadLimits{
		perEndpoint: fixedRate(120, time.Minute, webhook.DefaultRegistryCapacity),
		global:      fixedRate(1200, time.Minute, 1),
		inFlight:    make(chan struct{}, 16),
	}
}

func (limits historyReadLimits) guard(next func(http.ResponseWriter, *http.Request, webhook.Endpoint)) func(http.ResponseWriter, *http.Request, webhook.Endpoint) {
	return func(w http.ResponseWriter, r *http.Request, endpoint webhook.Endpoint) {
		select {
		case limits.inFlight <- struct{}{}:
			defer func() { <-limits.inFlight }()
		default:
			rejectHistoryRead(w, time.Second)
			return
		}
		now := time.Now()
		if allowed, delay := limits.perEndpoint.Allow(endpoint.ID, now); !allowed {
			rejectHistoryRead(w, delay)
			return
		}
		if allowed, delay := limits.global.Allow("all", now); !allowed {
			rejectHistoryRead(w, delay)
			return
		}
		next(w, r, endpoint)
	}
}

func rejectHistoryRead(w http.ResponseWriter, delay time.Duration) {
	w.Header().Set("Retry-After", retryAfterHeader(delay))
	writeAPIError(w, http.StatusTooManyRequests, "history_limited", "request history is busy; try again later")
}

func registerHistoryRoutes(mux *http.ServeMux, registry *webhook.Registry, history *webhook.HistoryStore, limits historyReadLimits) {
	mux.HandleFunc("/api/endpoints/{id}/requests", authorizedEndpointGET(registry, limits.guard(func(w http.ResponseWriter, r *http.Request, endpoint webhook.Endpoint) {
		query, err := url.ParseQuery(r.URL.RawQuery)
		limit, validLimit := historyPageValue(query["limit"], 20, 1)
		offset, validOffset := historyPageValue(query["offset"], 0, 0)
		if err != nil || !validLimit || !validOffset {
			writeAPIError(w, http.StatusBadRequest, "invalid_pagination", "limit must be 1–50 and offset must be 0–50")
			return
		}

		requests, hasMore := history.List(endpoint.ID, offset, limit)
		response := requestHistoryResponse{Requests: requests}
		if hasMore {
			next := offset + len(requests)
			response.NextOffset = &next
		}
		writeJSON(w, http.StatusOK, response)
	})))

	mux.HandleFunc("/api/endpoints/{id}/requests/{requestId}", authorizedEndpointGET(registry, limits.guard(func(w http.ResponseWriter, r *http.Request, endpoint webhook.Endpoint) {
		request, found := history.Get(endpoint.ID, r.PathValue("requestId"))
		if !found {
			writeAPIError(w, http.StatusNotFound, "request_not_found", "request not found")
			return
		}
		if request.RawBody == nil {
			request.RawBody = []byte{}
		}
		writeJSON(w, http.StatusOK, request)
	})))
}

func historyPageValue(values []string, fallback, minValue int) (int, bool) {
	switch len(values) {
	case 0:
		return fallback, true
	case 1:
		value, err := strconv.Atoi(values[0])
		return value, err == nil && value >= minValue && value <= webhook.MaxRequestsPerEndpoint
	default:
		return 0, false
	}
}
