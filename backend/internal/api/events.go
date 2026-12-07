package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

const (
	streamHeartbeat    = 15 * time.Second
	streamWriteTimeout = 5 * time.Second
)

func registerEventRoute(mux *http.ServeMux, registry *webhook.Registry, broadcaster *webhook.Broadcaster, heartbeat time.Duration) {
	mux.HandleFunc("/api/endpoints/{id}/events", authorizedEndpointGET(registry, func(w http.ResponseWriter, r *http.Request, endpoint webhook.Endpoint) {
		subscription, err := broadcaster.Subscribe(endpoint)
		switch {
		case errors.Is(err, webhook.ErrStreamLimit):
			w.Header().Set("Retry-After", "3")
			writeAPIError(w, http.StatusTooManyRequests, "stream_limit", "event stream connection limit reached")
			return
		case errors.Is(err, webhook.ErrExpired):
			writeAPIError(w, http.StatusGone, "endpoint_expired", "endpoint has expired")
			return
		case err != nil:
			writeAPIError(w, http.StatusServiceUnavailable, "stream_unavailable", "event streaming is unavailable")
			return
		}
		defer subscription.Cancel()

		controller := http.NewResponseController(w)
		// Override the server's absolute write deadline only for this SSE response.
		if err := controller.SetWriteDeadline(time.Time{}); err != nil {
			writeAPIError(w, http.StatusInternalServerError, "stream_unavailable", "event streaming is unavailable")
			return
		}
		defer func() {
			// Bound the final HTTP framing write when the handler returns.
			_ = controller.SetWriteDeadline(time.Now().Add(streamWriteTimeout))
		}()

		ctx, cancel := context.WithDeadline(r.Context(), endpoint.ExpiresAt)
		defer cancel()
		writeFrame := func(frame string) bool {
			select {
			case <-ctx.Done():
				return false
			case <-subscription.Done:
				return false
			default:
			}
			deadline := time.Now().Add(streamWriteTimeout)
			if endpoint.ExpiresAt.Before(deadline) {
				deadline = endpoint.ExpiresAt
			}
			if err := controller.SetWriteDeadline(deadline); err != nil {
				return false
			}
			if _, err := io.WriteString(w, frame); err != nil {
				return false
			}
			if err := controller.Flush(); err != nil {
				return false
			}
			return controller.SetWriteDeadline(time.Time{}) == nil
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("X-Accel-Buffering", "no")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if !writeFrame(": connected\nretry: 3000\n\n") {
			return
		}
		ticker := time.NewTicker(heartbeat)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-subscription.Done:
				return
			case <-ticker.C:
				if !writeFrame(": heartbeat\n\n") {
					return
				}
			case summary := <-subscription.Events:
				data, err := json.Marshal(summary)
				if err != nil || !writeFrame("event: request\ndata: "+string(data)+"\n\n") {
					return
				}
			}
		}
	}))
}
