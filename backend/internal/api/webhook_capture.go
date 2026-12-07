package api

import (
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

type captureAcceptedResponse struct {
	RequestID  string    `json:"request_id"`
	ReceivedAt time.Time `json:"received_at"`
}

func registerWebhookCaptureRoute(mux *http.ServeMux, registry *webhook.Registry, sink webhook.CaptureSink) {
	mux.HandleFunc("/webhooks/{id}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		receivedAt := time.Now().UTC()
		endpoint, err := registry.GetByID(r.PathValue("id"), receivedAt)
		switch {
		case errors.Is(err, webhook.ErrNotFound):
			writeAPIError(w, http.StatusNotFound, "endpoint_not_found", "endpoint not found")
			return
		case errors.Is(err, webhook.ErrExpired):
			writeAPIError(w, http.StatusGone, "endpoint_expired", "endpoint has expired")
			return
		case err != nil:
			writeAPIError(w, http.StatusInternalServerError, "endpoint_lookup_failed", "could not validate endpoint")
			return
		}

		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, webhook.MaxRequestBodyBytes))
		if err != nil {
			var maxBytesError *http.MaxBytesError
			if errors.As(err, &maxBytesError) {
				writeAPIError(w, http.StatusRequestEntityTooLarge, "request_body_too_large", "request body exceeds 256 KiB")
				return
			}
			writeAPIError(w, http.StatusBadRequest, "invalid_request_body", "could not read request body")
			return
		}

		captured, err := webhook.NewCapturedRequest(
			endpoint.ID,
			r.Method,
			r.Header,
			r.URL.Query(),
			body,
			receivedAt,
		)
		if err != nil {
			writeAPIError(w, http.StatusInternalServerError, "capture_id_generation_failed", "could not capture request")
			return
		}
		if err := sink.Capture(r.Context(), captured); err != nil {
			writeAPIError(w, http.StatusServiceUnavailable, "capture_unavailable", "request capture is temporarily unavailable")
			return
		}

		writeJSON(w, http.StatusAccepted, captureAcceptedResponse{
			RequestID:  captured.ID,
			ReceivedAt: captured.ReceivedAt,
		})
	})
}
