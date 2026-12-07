package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/webhook"
)

func historyRequest(handler http.Handler, method, path, token string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, nil)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response
}

func requireHistoryStatus(t *testing.T, response *httptest.ResponseRecorder, status int) {
	t.Helper()
	if response.Code != status || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("status = %d, cache-control = %q, want %d and no-store; body = %s",
			response.Code, response.Header().Get("Cache-Control"), status, response.Body)
	}
}

func TestRequestHistoryRetrievalAndIsolation(t *testing.T) {
	registry := webhook.NewRegistry(2)
	history := webhook.NewHistoryStore(registry, webhook.DefaultHistoryMaxBytes)
	handler := NewHandlerWithHistory(registry, newDefaultCreationRateLimiter(), history)
	create := func() createEndpointResponse {
		t.Helper()
		response := createEndpoint(t, handler)
		var result createEndpointResponse
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	first, second := create(), create()
	firstPath := "/api/endpoints/" + first.Endpoint.ID + "/requests"
	secondPath := "/api/endpoints/" + second.Endpoint.ID + "/requests"
	empty := historyRequest(handler, http.MethodGet, secondPath, second.ManagementToken)
	requireHistoryStatus(t, empty, http.StatusOK)
	if strings.TrimSpace(empty.Body.String()) != `{"requests":[]}` {
		t.Fatalf("empty history = %s", empty.Body)
	}

	payload := []byte{0, 0xff, 0x80, 0x0a}
	send := func(body []byte) string {
		t.Helper()
		request := httptest.NewRequest(http.MethodPut, first.Endpoint.WebhookPath+"?key=a&key=b", bytes.NewReader(body))
		request.Header.Set("Cookie", "secret=value")
		request.Header.Set("X-Custom", "custom value")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != http.StatusAccepted {
			t.Fatalf("capture = %d %s", response.Code, response.Body)
		}
		var accepted captureAcceptedResponse
		if err := json.Unmarshal(response.Body.Bytes(), &accepted); err != nil {
			t.Fatal(err)
		}
		return accepted.RequestID
	}
	binaryID := send(payload)
	emptyID := send(nil)
	detailPath := firstPath + "/" + binaryID

	for _, path := range []string{firstPath, detailPath} {
		for _, token := range []string{"", "invalid", second.ManagementToken} {
			response := historyRequest(handler, http.MethodGet, path, token)
			requireHistoryStatus(t, response, http.StatusUnauthorized)
			if response.Header().Get("WWW-Authenticate") != "Bearer" {
				t.Fatal("missing Bearer challenge")
			}
		}
		requireHistoryStatus(t, historyRequest(handler, http.MethodPost, path, first.ManagementToken), http.StatusMethodNotAllowed)
	}
	requireHistoryStatus(t, historyRequest(handler, http.MethodGet, secondPath+"/"+binaryID, second.ManagementToken), http.StatusNotFound)

	firstPage := historyRequest(handler, http.MethodGet, firstPath+"?limit=1", first.ManagementToken)
	requireHistoryStatus(t, firstPage, http.StatusOK)
	var page requestHistoryResponse
	if err := json.Unmarshal(firstPage.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if len(page.Requests) != 1 || page.Requests[0].ID != emptyID || page.NextOffset == nil || *page.NextOffset != 1 {
		t.Fatalf("unexpected first page: %s", firstPage.Body)
	}
	nextPage := historyRequest(handler, http.MethodGet, firstPath+"?limit=1&offset=1", first.ManagementToken)
	requireHistoryStatus(t, nextPage, http.StatusOK)
	page = requestHistoryResponse{}
	if err := json.Unmarshal(nextPage.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if len(page.Requests) != 1 || page.Requests[0].ID != binaryID ||
		page.Requests[0].BodySizeBytes != len(payload) || page.NextOffset != nil ||
		strings.Contains(nextPage.Body.String(), "raw_body") || strings.Contains(nextPage.Body.String(), "headers") {
		t.Fatalf("unexpected second page: %s", nextPage.Body)
	}
	for _, query := range []string{"limit=0", "limit=51", "limit=", "offset=-1", "offset=51", "limit=1&limit=2", "offset=%ZZ"} {
		response := historyRequest(handler, http.MethodGet, firstPath+"?"+query, first.ManagementToken)
		requireHistoryStatus(t, response, http.StatusBadRequest)
		assertJSONError(t, response, "invalid_pagination")
	}

	detail := historyRequest(handler, http.MethodGet, detailPath, first.ManagementToken)
	requireHistoryStatus(t, detail, http.StatusOK)
	var record webhook.CapturedRequest
	if err := json.Unmarshal(detail.Body.Bytes(), &record); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(record.RawBody, payload) || record.EndpointID != first.Endpoint.ID ||
		record.Headers.Get("Cookie") != "[REDACTED]" || record.Headers.Get("X-Custom") != "custom value" ||
		len(record.Query["key"]) != 2 {
		t.Fatalf("unexpected detail: %+v", record)
	}
	emptyDetail := historyRequest(handler, http.MethodGet, firstPath+"/"+emptyID, first.ManagementToken)
	requireHistoryStatus(t, emptyDetail, http.StatusOK)
	if !strings.Contains(emptyDetail.Body.String(), `"raw_body":""`) {
		t.Fatalf("empty body encoding = %s", emptyDetail.Body)
	}
}

func TestRequestHistoryRejectsExpiredEndpoint(t *testing.T) {
	for _, suffix := range []string{"/requests", "/requests/capture"} {
		t.Run(suffix, func(t *testing.T) {
			registry := webhook.NewRegistry(1)
			endpoint, token, err := registry.Create(time.Now().Add(-time.Hour), time.Minute)
			if err != nil {
				t.Fatal(err)
			}
			history := webhook.NewHistoryStore(registry, webhook.DefaultHistoryMaxBytes)
			handler := NewHandlerWithHistory(registry, newDefaultCreationRateLimiter(), history)
			path := "/api/endpoints/" + endpoint.ID + suffix
			response := historyRequest(handler, http.MethodGet, path, token)
			requireHistoryStatus(t, response, http.StatusGone)
			assertJSONError(t, response, "endpoint_expired")
			response = historyRequest(handler, http.MethodGet, path, token)
			requireHistoryStatus(t, response, http.StatusNotFound)
		})
	}
}
