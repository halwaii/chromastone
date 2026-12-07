package webhook

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

func createHistoryEndpoint(t *testing.T, registry *Registry, now time.Time) Endpoint {
	t.Helper()
	endpoint, _, err := registry.Create(now, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return endpoint
}

func storeCapture(t *testing.T, history *HistoryStore, record CapturedRequest) {
	t.Helper()
	if err := history.Capture(context.Background(), record); err != nil {
		t.Fatal(err)
	}
}

func TestHistoryEndpointLimitAndOrdering(t *testing.T) {
	now := time.Now().UTC()
	registry := NewRegistry(2)
	first := createHistoryEndpoint(t, registry, now)
	second := createHistoryEndpoint(t, registry, now)
	history := NewHistoryStore(registry, DefaultHistoryMaxBytes)
	// Complete oldest delivery last to exercise receipt ordering.
	for i := 50; i >= 0; i-- {
		storeCapture(t, history, CapturedRequest{
			ID: fmt.Sprint(i), EndpointID: first.ID, ReceivedAt: now.Add(time.Duration(i) * time.Nanosecond),
		})
	}
	storeCapture(t, history, CapturedRequest{ID: "other", EndpointID: second.ID, ReceivedAt: now})

	page, more := history.List(first.ID, 0, MaxRequestsPerEndpoint)
	if len(page) != 50 || more || page[0].ID != "50" || page[49].ID != "1" {
		t.Fatalf("unexpected history page: %+v, more=%v", page, more)
	}
	if _, found := history.Get(first.ID, "0"); found {
		t.Fatal("oldest request is still retained")
	}
	if _, found := history.Get(second.ID, "other"); !found {
		t.Fatal("per-endpoint limit evicted another endpoint's history")
	}
}

func TestHistoryGlobalBudget(t *testing.T) {
	now := time.Now().UTC()
	registry := NewRegistry(2)
	a := createHistoryEndpoint(t, registry, now)
	b := createHistoryEndpoint(t, registry, now)
	oldest := CapturedRequest{
		ID: "first", EndpointID: a.ID, ReceivedAt: now, Method: "POST",
		Headers: http.Header{"X-Test": {"header"}}, Query: url.Values{"q": {"value"}},
		RawBody: []byte{0, 0xff},
	}
	size := retainedBytes(oldest)
	if size <= int64(historyRecordOverhead+len(oldest.RawBody)+len(oldest.ID)+len(a.ID)+len(oldest.Method)) {
		t.Fatal("headers and query values were not counted")
	}
	next := oldest
	next.ID, next.EndpointID, next.ReceivedAt = "other", b.ID, now.Add(time.Nanosecond)
	history := NewHistoryStore(registry, size+retainedBytes(next)-1)
	storeCapture(t, history, oldest)
	storeCapture(t, history, next)
	if _, found := history.Get(a.ID, oldest.ID); found || len(history.byEndpoint) != 1 {
		t.Fatal("global budget failed to evict the oldest record and its empty bucket")
	}
	if history.usedBytes != retainedBytes(next) {
		t.Fatalf("accounted usage = %d, want %d", history.usedBytes, retainedBytes(next))
	}
	storeCapture(t, history, oldest)
	if history.usedBytes != retainedBytes(next) {
		t.Fatal("late insertion displaced newer history or corrupted accounting")
	}

	for name, enlarge := range map[string]func(*CapturedRequest){
		"body":   func(r *CapturedRequest) { r.RawBody = make([]byte, size*2) },
		"header": func(r *CapturedRequest) { r.Headers = http.Header{"X-Large": {strings.Repeat("x", int(size*2))}} },
		"query":  func(r *CapturedRequest) { r.Query = url.Values{"q": {strings.Repeat("x", int(size*2))}} },
		"metadata": func(r *CapturedRequest) {
			r.Method = strings.Repeat("x", int(size*2))
		},
	} {
		t.Run(name, func(t *testing.T) {
			large := next
			enlarge(&large)
			if err := history.Capture(context.Background(), large); !errors.Is(err, errHistoryRecordTooLarge) {
				t.Fatalf("oversized record error = %v", err)
			}
			if _, found := history.Get(b.ID, next.ID); !found {
				t.Fatal("oversized record displaced retained history")
			}
		})
	}
}

func TestHistoryCopiesRecordsAndClearsExpiredHistory(t *testing.T) {
	now := time.Now().UTC()
	registry := NewRegistry(1)
	endpoint := createHistoryEndpoint(t, registry, now)
	history := NewHistoryStore(registry, DefaultHistoryMaxBytes)
	history.now = func() time.Time { return now }
	record := CapturedRequest{
		ID: "request", EndpointID: endpoint.ID, RawBody: []byte{0, 0xff}, ReceivedAt: now,
		Headers: http.Header{"X-Test": {"header"}}, Query: url.Values{"q": {"value"}},
	}
	storeCapture(t, history, record)
	record.RawBody[0], record.Headers["X-Test"][0], record.Query["q"][0] = 0xff, "changed", "changed"
	for i := 0; i < 2; i++ {
		got, found := history.Get(endpoint.ID, record.ID)
		if !found || !bytes.Equal(got.RawBody, []byte{0, 0xff}) || got.Headers.Get("X-Test") != "header" || got.Query.Get("q") != "value" {
			t.Fatalf("retained record changed: %+v", got)
		}
		got.RawBody[0], got.Headers["X-Test"][0], got.Query["q"][0] = 0xff, "changed", "changed"
	}

	now = endpoint.ExpiresAt
	if _, found := history.Get(endpoint.ID, record.ID); found {
		t.Fatal("expired record is visible before cleanup")
	}
	if page, _ := history.List(endpoint.ID, 0, 20); len(page) != 0 {
		t.Fatal("expired list is visible before cleanup")
	}
	history.removeExpired(now)
	if len(history.byEndpoint) != 0 || len(history.oldest) != 0 || history.usedBytes != 0 {
		t.Fatal("cleanup did not release expired records and their budget")
	}
	if err := history.Capture(context.Background(), record); !errors.Is(err, ErrExpired) {
		t.Fatalf("capture after expiry error = %v", err)
	}
}

func TestHistoryConcurrentAccess(t *testing.T) {
	now := time.Now().UTC()
	registry := NewRegistry(1)
	endpoint := createHistoryEndpoint(t, registry, now)
	history := NewHistoryStore(registry, DefaultHistoryMaxBytes)
	var workers sync.WaitGroup
	for i := 0; i < 100; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			id := fmt.Sprint(i)
			record := CapturedRequest{ID: id, EndpointID: endpoint.ID, ReceivedAt: now, RawBody: []byte(id)}
			if err := history.Capture(context.Background(), record); err != nil {
				t.Error(err)
			}
			history.List(endpoint.ID, 0, 20)
			history.Get(endpoint.ID, id)
			history.removeExpired(now)
		}()
	}
	workers.Wait()
	if got := len(history.oldest); got != MaxRequestsPerEndpoint {
		t.Fatalf("retained %d requests, want %d", got, MaxRequestsPerEndpoint)
	}
	var total int64
	for _, record := range history.oldest {
		total += record.bytes
	}
	if total != history.usedBytes {
		t.Fatalf("retained bytes = %d, accounted %d", total, history.usedBytes)
	}
}
