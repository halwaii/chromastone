package webhook

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// MaxRequestBodyBytes is the largest accepted webhook request body (256 KiB).
const MaxRequestBodyBytes = 256 << 10

// CapturedRequest is the bounded representation of one incoming webhook delivery.
type CapturedRequest struct {
	ID         string      `json:"id"`
	EndpointID string      `json:"endpoint_id"`
	Method     string      `json:"method"`
	Headers    http.Header `json:"headers"`
	Query      url.Values  `json:"query"`
	RawBody    []byte      `json:"raw_body"`
	ReceivedAt time.Time   `json:"received_at"`
}

func (r CapturedRequest) summary() RequestSummary {
	return RequestSummary{
		ID: r.ID, Method: r.Method, ReceivedAt: r.ReceivedAt, BodySizeBytes: len(r.RawBody),
	}
}

// NewCapturedRequest assigns an unguessable request ID and copies request data
// so a sink can retain the record independently of the live HTTP request.
func NewCapturedRequest(endpointID, method string, headers http.Header, query url.Values, body []byte, receivedAt time.Time) (CapturedRequest, error) {
	idBytes := make([]byte, 16)
	if _, err := rand.Read(idBytes); err != nil {
		return CapturedRequest{}, fmt.Errorf("generate capture request ID: %w", err)
	}

	copiedQuery := make(url.Values, len(query))
	for key, values := range query {
		copiedQuery[key] = append([]string(nil), values...)
	}

	return CapturedRequest{
		ID:         hex.EncodeToString(idBytes),
		EndpointID: endpointID,
		Method:     method,
		Headers:    cloneCaptureHeaders(headers),
		Query:      copiedQuery,
		RawBody:    append([]byte(nil), body...),
		ReceivedAt: receivedAt.UTC(),
	}, nil
}

func cloneCaptureHeaders(headers http.Header) http.Header {
	cloned := headers.Clone()
	for key := range cloned {
		switch strings.ToLower(key) {
		case "authorization", "proxy-authorization", "cookie", "set-cookie":
			cloned[key] = []string{"[REDACTED]"}
		}
	}
	return cloned
}

// CaptureSink separates HTTP parsing from retention and request-history storage.
type CaptureSink interface {
	Capture(context.Context, CapturedRequest) error
}

// CaptureSinkFunc adapts a function to the CaptureSink interface.
type CaptureSinkFunc func(context.Context, CapturedRequest) error

func (f CaptureSinkFunc) Capture(ctx context.Context, request CapturedRequest) error {
	return f(ctx, request)
}
