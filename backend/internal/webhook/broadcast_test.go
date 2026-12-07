package webhook

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"
)

func subscribeForTest(t *testing.T, b *Broadcaster, endpoint Endpoint) Subscription {
	t.Helper()
	sub, err := b.Subscribe(endpoint)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(sub.Cancel)
	return sub
}

func TestBroadcasterConcurrentSubscribers(t *testing.T) {
	b := NewBroadcaster()
	now := time.Now().UTC()
	endpoint := Endpoint{ID: "one", ExpiresAt: now.Add(time.Hour)}
	other := Endpoint{ID: "two", ExpiresAt: endpoint.ExpiresAt}
	isolated := subscribeForTest(t, b, other)
	recreated := subscribeForTest(t, b, Endpoint{ID: endpoint.ID, ExpiresAt: now.Add(2 * time.Hour)})

	var workers sync.WaitGroup
	ready := make(chan struct{}, maxEndpointStreams)
	for i := 0; i < maxEndpointStreams; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			sub, err := b.Subscribe(endpoint)
			ready <- struct{}{}
			if err != nil {
				t.Error(err)
				return
			}
			defer sub.Cancel()
			seen := make(map[string]bool)
			for range maxEndpointStreams {
				select {
				case event := <-sub.Events:
					seen[event.ID] = true
				case <-time.After(3 * time.Second):
					t.Error("timed out waiting for an event")
					return
				}
			}
			if len(seen) != maxEndpointStreams {
				t.Errorf("got %d unique events after concurrent publishing", len(seen))
			}
		}()
	}
	for range maxEndpointStreams {
		<-ready
	}
	for i := 0; i < maxEndpointStreams; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			b.publish(endpoint, RequestSummary{ID: fmt.Sprint(i)})
		}()
	}
	workers.Wait()
	if len(isolated.Events) != 0 || len(recreated.Events) != 0 {
		t.Fatal("endpoint-scoped event reached another endpoint or lifetime")
	}
	if b.count != 2 || len(b.subscribers) != 2 {
		t.Fatal("canceled subscribers or empty groups were left behind")
	}
}

func TestBroadcasterSlowConsumerAndConnectionLimits(t *testing.T) {
	b := NewBroadcaster()
	endpoint := Endpoint{ID: "one", ExpiresAt: time.Now().Add(time.Hour)}
	slow := subscribeForTest(t, b, endpoint)
	fast := subscribeForTest(t, b, endpoint)
	for i := 0; i <= subscriberBuffer; i++ {
		summary := RequestSummary{ID: fmt.Sprint(i)}
		b.publish(endpoint, summary)
		select {
		case got := <-fast.Events:
			if got != summary {
				t.Fatalf("fast subscriber got %+v, want %+v", got, summary)
			}
		default:
			t.Fatal("slow subscriber stopped delivery to a faster one")
		}
	}
	select {
	case <-slow.Done:
	default:
		t.Fatal("full subscriber queue did not signal disconnect")
	}
	for range maxEndpointStreams - 2 {
		subscribeForTest(t, b, endpoint)
	}
	if _, err := b.Subscribe(endpoint); !errors.Is(err, ErrStreamLimit) {
		t.Fatalf("per-endpoint limit error = %v", err)
	}
	slow.Cancel()
	slow.Cancel()
	replacement := subscribeForTest(t, b, endpoint)

	for i := maxEndpointStreams; i < maxStreams; i++ {
		subscribeForTest(t, b, Endpoint{ID: fmt.Sprint(i), ExpiresAt: endpoint.ExpiresAt})
	}
	if _, err := b.Subscribe(Endpoint{ID: "other", ExpiresAt: endpoint.ExpiresAt}); !errors.Is(err, ErrStreamLimit) {
		t.Fatalf("global limit error = %v", err)
	}
	b.Close()
	b.Close()
	select {
	case <-replacement.Done:
	default:
		t.Fatal("shutdown did not signal active subscribers")
	}
	if _, err := b.Subscribe(endpoint); !errors.Is(err, ErrBroadcasterClosed) {
		t.Fatalf("subscribe during shutdown error = %v", err)
	}
}

func TestHistoryPublishesOnlyRetainedCaptures(t *testing.T) {
	now := time.Now().UTC()
	registry := NewRegistry(1)
	endpoint := createHistoryEndpoint(t, registry, now)
	b := NewBroadcaster()
	sub := subscribeForTest(t, b, endpoint)
	record := CapturedRequest{ID: "new", EndpointID: endpoint.ID, Method: "PUT", ReceivedAt: now, RawBody: []byte("secret")}
	history := NewHistoryStoreWithEvents(registry, retainedBytes(record), b)
	storeCapture(t, history, record)
	select {
	case got := <-sub.Events:
		if got != record.summary() {
			t.Fatalf("event summary = %+v", got)
		}
		if _, found := history.Get(endpoint.ID, got.ID); !found {
			t.Fatal("published an event before storing the record")
		}
	default:
		t.Fatal("no event for retained capture")
	}
	record.ID = "old"
	record.ReceivedAt = now.Add(-time.Second)
	storeCapture(t, history, record)
	record.RawBody = append(record.RawBody, '!')
	if err := history.Capture(context.Background(), record); !errors.Is(err, errHistoryRecordTooLarge) {
		t.Fatalf("expected budget rejection, got %v", err)
	}
	select {
	case got := <-sub.Events:
		t.Fatalf("published a capture outside the retained window: %+v", got)
	default:
	}
}
