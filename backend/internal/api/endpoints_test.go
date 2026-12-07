package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

func TestCreateEndpoint(t *testing.T) {
	handler := NewHandler()
	response := createEndpoint(t, handler)

	if response.Code != http.StatusCreated {
		t.Fatalf("status code = %d, want %d", response.Code, http.StatusCreated)
	}
	if got := response.Header().Get("Content-Type"); got != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", got)
	}
	if got := response.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}

	var body createEndpointResponse
	if err := json.NewDecoder(response.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Endpoint.ID == "" {
		t.Error("endpoint ID is empty")
	}
	if body.Endpoint.WebhookPath != "/webhooks/"+body.Endpoint.ID {
		t.Errorf("webhook_path = %q, want /webhooks/{id}", body.Endpoint.WebhookPath)
	}
	if body.ManagementToken == "" {
		t.Error("management token is empty")
	}
	if got := body.Endpoint.ExpiresAt.Sub(body.Endpoint.CreatedAt); got != webhook.DefaultEndpointLifetime {
		t.Errorf("endpoint lifetime = %s, want %s", got, webhook.DefaultEndpointLifetime)
	}
}

func TestGetEndpointRequiresManagementTokenAndOmitsIt(t *testing.T) {
	handler := NewHandler()
	created := createEndpoint(t, handler)
	var creation createEndpointResponse
	if err := json.NewDecoder(created.Body).Decode(&creation); err != nil {
		t.Fatalf("decode creation response: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/api/endpoints/"+creation.Endpoint.ID, nil)
	req.Header.Set("Authorization", "Bearer "+creation.ManagementToken)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status code = %d, want %d; body: %s", rec.Code, http.StatusOK, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "management_token") || strings.Contains(rec.Body.String(), creation.ManagementToken) {
		t.Fatal("retrieval response must not disclose the management token")
	}
	var body getEndpointResponse
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode retrieval response: %v", err)
	}
	if body.Endpoint.ID != creation.Endpoint.ID {
		t.Errorf("retrieved endpoint ID = %q, want %q", body.Endpoint.ID, creation.Endpoint.ID)
	}
}

func TestGetEndpointRejectsMissingOrInvalidManagementToken(t *testing.T) {
	handler := NewHandler()
	created := createEndpoint(t, handler)
	var creation createEndpointResponse
	if err := json.NewDecoder(created.Body).Decode(&creation); err != nil {
		t.Fatalf("decode creation response: %v", err)
	}

	for _, test := range []struct {
		name string
		auth string
	}{
		{name: "missing"},
		{name: "invalid", auth: "Bearer invalid-token"},
		{name: "wrong scheme", auth: "Basic invalid-token"},
	} {
		t.Run(test.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/endpoints/"+creation.Endpoint.ID, nil)
			if test.auth != "" {
				req.Header.Set("Authorization", test.auth)
			}
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)

			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status code = %d, want %d", rec.Code, http.StatusUnauthorized)
			}
			if got := rec.Header().Get("WWW-Authenticate"); got != "Bearer" {
				t.Errorf("WWW-Authenticate = %q, want Bearer", got)
			}
			assertJSONError(t, rec, "unauthorized")
		})
	}
}

func TestGetUnknownEndpoint(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/endpoints/unknown", nil)
	req.Header.Set("Authorization", "Bearer supplied-token")
	rec := httptest.NewRecorder()
	NewHandler().ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status code = %d, want %d", rec.Code, http.StatusNotFound)
	}
	assertJSONError(t, rec, "endpoint_not_found")
}

func TestGetExpiredEndpoint(t *testing.T) {
	registry := webhook.NewRegistry(1)
	now := time.Now()
	endpoint, token, err := registry.Create(now.Add(-2*time.Hour), time.Hour)
	if err != nil {
		t.Fatalf("seed expired endpoint: %v", err)
	}
	handler := NewHandlerWithRegistry(registry)
	req := httptest.NewRequest(http.MethodGet, "/api/endpoints/"+endpoint.ID, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusGone {
		t.Fatalf("status code = %d, want %d", rec.Code, http.StatusGone)
	}
	assertJSONError(t, rec, "endpoint_expired")
}

func TestCreateEndpointReturnsCapacityError(t *testing.T) {
	handler := NewHandlerWithRegistry(webhook.NewRegistry(1))
	first := createEndpoint(t, handler)
	if first.Code != http.StatusCreated {
		t.Fatalf("first create status = %d, want %d", first.Code, http.StatusCreated)
	}
	second := createEndpoint(t, handler)
	if second.Code != http.StatusServiceUnavailable {
		t.Fatalf("second create status = %d, want %d", second.Code, http.StatusServiceUnavailable)
	}
	assertJSONError(t, second, "registry_full")
}

func TestEndpointRoutesRejectUnsupportedMethodsAsJSON(t *testing.T) {
	for _, test := range []struct {
		name   string
		method string
		path   string
		allow  string
	}{
		{name: "collection GET", method: http.MethodGet, path: "/api/endpoints", allow: http.MethodPost},
		{name: "item POST", method: http.MethodPost, path: "/api/endpoints/some-id", allow: http.MethodGet},
	} {
		t.Run(test.name, func(t *testing.T) {
			req := httptest.NewRequest(test.method, test.path, nil)
			rec := httptest.NewRecorder()
			NewHandler().ServeHTTP(rec, req)

			if rec.Code != http.StatusMethodNotAllowed {
				t.Fatalf("status code = %d, want %d", rec.Code, http.StatusMethodNotAllowed)
			}
			if got := rec.Header().Get("Allow"); got != test.allow {
				t.Errorf("Allow = %q, want %q", got, test.allow)
			}
			assertJSONError(t, rec, "method_not_allowed")
		})
	}
}

func createEndpoint(t *testing.T, handler http.Handler) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/endpoints", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func assertJSONError(t *testing.T, response *httptest.ResponseRecorder, wantCode string) {
	t.Helper()
	if got := response.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", got)
	}
	var body apiError
	if err := json.NewDecoder(response.Body).Decode(&body); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if body.Error.Code != wantCode {
		t.Errorf("error code = %q, want %q", body.Error.Code, wantCode)
	}
}
