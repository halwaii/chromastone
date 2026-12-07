package api

import (
	"net/http"
	"net/url"
	"strconv"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

type requestHistoryResponse struct {
	Requests   []webhook.RequestSummary `json:"requests"`
	NextOffset *int                     `json:"next_offset,omitempty"`
}

func registerHistoryRoutes(mux *http.ServeMux, registry *webhook.Registry, history *webhook.HistoryStore) {
	authorizedGET := func(handler func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if r.Method != http.MethodGet {
				w.Header().Set("Allow", http.MethodGet)
				writeAPIError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
				return
			}
			if endpoint, ok := authorizeEndpoint(w, r, registry); ok {
				handler(w, r, endpoint.ID)
			}
		}
	}

	mux.HandleFunc("/api/endpoints/{id}/requests", authorizedGET(func(w http.ResponseWriter, r *http.Request, endpointID string) {
		query, err := url.ParseQuery(r.URL.RawQuery)
		limit, validLimit := historyPageValue(query["limit"], 20, 1)
		offset, validOffset := historyPageValue(query["offset"], 0, 0)
		if err != nil || !validLimit || !validOffset {
			writeAPIError(w, http.StatusBadRequest, "invalid_pagination", "limit must be 1–50 and offset must be 0–50")
			return
		}

		requests, hasMore := history.List(endpointID, offset, limit)
		response := requestHistoryResponse{Requests: requests}
		if hasMore {
			next := offset + len(requests)
			response.NextOffset = &next
		}
		writeJSON(w, http.StatusOK, response)
	}))

	mux.HandleFunc("/api/endpoints/{id}/requests/{requestId}", authorizedGET(func(w http.ResponseWriter, r *http.Request, endpointID string) {
		request, found := history.Get(endpointID, r.PathValue("requestId"))
		if !found {
			writeAPIError(w, http.StatusNotFound, "request_not_found", "request not found")
			return
		}
		if request.RawBody == nil {
			request.RawBody = []byte{}
		}
		writeJSON(w, http.StatusOK, request)
	}))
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
