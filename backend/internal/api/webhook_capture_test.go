package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

func TestWebhookCapturePreservesRequestWithoutManagementToken(t *testing.T) {
	registry := webhook.NewRegistry(2)
	endpoint, _, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("create endpoint: %v", err)
	}

	var captured []webhook.CapturedRequest
	sink := webhook.CaptureSinkFunc(func(_ context.Context, request webhook.CapturedRequest) error {
		captured = append(captured, request)
		return nil
	})
	handler := NewHandlerWithCaptureSink(registry, sink)
	body := []byte{0x00, 0xff, 0x7b, 0x80, 0x0a}
	req := httptest.NewRequest(http.MethodPost, "/webhooks/"+endpoint.ID+"?tag=first&tag=second&empty=", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("X-Capture-Test", "present")
	// No management Authorization token is sent: webhook delivery is public.
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusAccepted {
		t.Fatalf("status code = %d, want %d; body: %s", rec.Code, http.StatusAccepted, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	if got := rec.Header().Get("WWW-Authenticate"); got != "" {
		t.Errorf("WWW-Authenticate = %q, want no authentication challenge", got)
	}
	if len(captured) != 1 {
		t.Fatalf("captured requests = %d, want 1", len(captured))
	}

	got := captured[0]
	if got.ID == "" {
		t.Error("captured request ID is empty")
	}
	if got.EndpointID != endpoint.ID {
		t.Errorf("endpoint ID = %q, want %q", got.EndpointID, endpoint.ID)
	}
	if got.Method != http.MethodPost {
		t.Errorf("method = %q, want %q", got.Method, http.MethodPost)
	}
	if !bytes.Equal(got.RawBody, body) {
		t.Errorf("raw body = %v, want %v", got.RawBody, body)
	}
	if got.Headers.Get("Content-Type") != "application/octet-stream" || got.Headers.Get("X-Capture-Test") != "present" {
		t.Errorf("headers were not preserved: %#v", got.Headers)
	}
	if values := got.Query["tag"]; len(values) != 2 || values[0] != "first" || values[1] != "second" {
		t.Errorf("query values = %#v, want both repeated values", values)
	}
	if values := got.Query["empty"]; len(values) != 1 || values[0] != "" {
		t.Errorf("empty query value = %#v, want one empty value", values)
	}
	if got.ReceivedAt.IsZero() {
		t.Error("received timestamp is zero")
	}

	var response captureAcceptedResponse
	if err := json.NewDecoder(rec.Body).Decode(&response); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if response.RequestID != got.ID {
		t.Errorf("response request ID = %q, want %q", response.RequestID, got.ID)
	}
	if response.ReceivedAt.IsZero() {
		t.Error("response timestamp is zero")
	}
	if bytes.Contains(rec.Body.Bytes(), body) || bytes.Contains(rec.Body.Bytes(), []byte("management_token")) {
		t.Error("response must not expose the request body or management credential field")
	}
}

func TestWebhookCaptureAcceptsStandardMethods(t *testing.T) {
	registry := webhook.NewRegistry(1)
	endpoint, _, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("create endpoint: %v", err)
	}
	var captures int
	sink := webhook.CaptureSinkFunc(func(context.Context, webhook.CapturedRequest) error {
		captures++
		return nil
	})
	handler := NewHandlerWithCaptureSink(registry, sink)

	for _, method := range []string{
		http.MethodGet,
		http.MethodHead,
		http.MethodPost,
		http.MethodPut,
		http.MethodPatch,
		http.MethodDelete,
		http.MethodConnect,
		http.MethodOptions,
		http.MethodTrace,
	} {
		t.Run(method, func(t *testing.T) {
			req := httptest.NewRequest(method, "/webhooks/"+endpoint.ID, nil)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusAccepted {
				t.Errorf("status code = %d, want %d", rec.Code, http.StatusAccepted)
			}
		})
	}
	if captures != 9 {
		t.Errorf("captured requests = %d, want 9", captures)
	}
}

func TestWebhookCaptureRedactsCredentialHeaders(t *testing.T) {
	registry := webhook.NewRegistry(1)
	endpoint, managementToken, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("create endpoint: %v", err)
	}
	var captured webhook.CapturedRequest
	handler := NewHandlerWithCaptureSink(registry, webhook.CaptureSinkFunc(func(_ context.Context, request webhook.CapturedRequest) error {
		captured = request
		return nil
	}))
	req := httptest.NewRequest(http.MethodPost, "/webhooks/"+endpoint.ID, nil)
	req.Header.Set("Authorization", "Bearer "+managementToken)
	req.Header.Set("Proxy-Authorization", "Basic proxy-secret")
	req.Header.Set("Cookie", "session=secret")
	req.Header.Set("Set-Cookie", "session=secret")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusAccepted {
		t.Fatalf("status code = %d, want %d", rec.Code, http.StatusAccepted)
	}
	if captured.Headers.Get("Authorization") != "[REDACTED]" {
		t.Errorf("Authorization header = %q, want redacted", captured.Headers.Get("Authorization"))
	}
	if captured.Headers.Get("Proxy-Authorization") != "[REDACTED]" {
		t.Errorf("Proxy-Authorization header = %q, want redacted", captured.Headers.Get("Proxy-Authorization"))
	}
	if captured.Headers.Get("Cookie") != "[REDACTED]" || captured.Headers.Get("Set-Cookie") != "[REDACTED]" {
		t.Errorf("cookie headers were not redacted: %#v", captured.Headers)
	}
	if strings.Contains(rec.Body.String(), managementToken) {
		t.Error("management token was exposed in the response")
	}
}

func TestWebhookCaptureRejectsUnknownEndpoint(t *testing.T) {
	handler := NewHandlerWithCaptureSink(webhook.NewRegistry(1), webhook.CaptureSinkFunc(func(context.Context, webhook.CapturedRequest) error {
		t.Fatal("capture sink called for unknown endpoint")
		return nil
	}))
	req := httptest.NewRequest(http.MethodPost, "/webhooks/unknown", bytes.NewBufferString("body"))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status code = %d, want %d", rec.Code, http.StatusNotFound)
	}
	assertJSONError(t, rec, "endpoint_not_found")
}

func TestWebhookCaptureRejectsExpiredEndpoint(t *testing.T) {
	registry := webhook.NewRegistry(1)
	endpoint, _, err := registry.Create(time.Now().Add(-2*time.Hour), time.Hour)
	if err != nil {
		t.Fatalf("create expired endpoint: %v", err)
	}
	handler := NewHandlerWithCaptureSink(registry, webhook.CaptureSinkFunc(func(context.Context, webhook.CapturedRequest) error {
		t.Fatal("capture sink called for expired endpoint")
		return nil
	}))
	req := httptest.NewRequest(http.MethodPost, "/webhooks/"+endpoint.ID, nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusGone {
		t.Fatalf("status code = %d, want %d", rec.Code, http.StatusGone)
	}
	assertJSONError(t, rec, "endpoint_expired")
}

func TestWebhookCaptureRejectsOversizedBody(t *testing.T) {
	registry := webhook.NewRegistry(1)
	endpoint, _, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("create endpoint: %v", err)
	}
	handler := NewHandlerWithCaptureSink(registry, webhook.CaptureSinkFunc(func(context.Context, webhook.CapturedRequest) error {
		t.Fatal("capture sink called for oversized body")
		return nil
	}))
	body := bytes.Repeat([]byte("x"), webhook.MaxRequestBodyBytes+1)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/"+endpoint.ID, bytes.NewReader(body))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status code = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
	}
	assertJSONError(t, rec, "request_body_too_large")
}

func TestWebhookCaptureAcceptsMaximumBodySize(t *testing.T) {
	registry := webhook.NewRegistry(1)
	endpoint, _, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("create endpoint: %v", err)
	}
	var got webhook.CapturedRequest
	handler := NewHandlerWithCaptureSink(registry, webhook.CaptureSinkFunc(func(_ context.Context, request webhook.CapturedRequest) error {
		got = request
		return nil
	}))
	body := bytes.Repeat([]byte{0xA5}, webhook.MaxRequestBodyBytes)
	req := httptest.NewRequest(http.MethodPut, "/webhooks/"+endpoint.ID, bytes.NewReader(body))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusAccepted {
		t.Fatalf("status code = %d, want %d; body: %s", rec.Code, http.StatusAccepted, rec.Body.String())
	}
	if !bytes.Equal(got.RawBody, body) {
		t.Errorf("captured body length = %d, want %d", len(got.RawBody), len(body))
	}
}

func TestWebhookCaptureReturnsUnavailableWhenSinkFails(t *testing.T) {
	registry := webhook.NewRegistry(1)
	endpoint, _, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("create endpoint: %v", err)
	}
	handler := NewHandlerWithCaptureSink(registry, webhook.CaptureSinkFunc(func(context.Context, webhook.CapturedRequest) error {
		return errors.New("private storage detail")
	}))
	req := httptest.NewRequest(http.MethodPost, "/webhooks/"+endpoint.ID, bytes.NewBufferString("secret body"))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status code = %d, want %d", rec.Code, http.StatusServiceUnavailable)
	}
	if strings.Contains(rec.Body.String(), "private storage detail") || strings.Contains(rec.Body.String(), "secret body") {
		t.Error("capture errors and request bodies must not be exposed")
	}
}

func TestCapturedRequestIDsAreUnique(t *testing.T) {
	first, err := webhook.NewCapturedRequest("endpoint", http.MethodGet, nil, nil, nil, time.Now())
	if err != nil {
		t.Fatalf("create first request: %v", err)
	}
	second, err := webhook.NewCapturedRequest("endpoint", http.MethodGet, nil, nil, nil, time.Now())
	if err != nil {
		t.Fatalf("create second request: %v", err)
	}
	if first.ID == "" || second.ID == "" || first.ID == second.ID {
		t.Errorf("request IDs must be unique and non-empty: %q, %q", first.ID, second.ID)
	}
}
