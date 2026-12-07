package api

import (
	"strconv"
	"sync"
	"testing"
	"time"
)

func TestCreationRateLimiterLimitAndExactExpirationBoundary(t *testing.T) {
	limiter, err := NewCreationRateLimiter(CreationRateLimitConfig{
		Requests:   2,
		Window:     time.Minute,
		MaxClients: 2,
	})
	if err != nil {
		t.Fatalf("NewCreationRateLimiter() error = %v", err)
	}
	start := time.Date(2026, time.December, 7, 12, 0, 0, 0, time.UTC)

	for i := 0; i < 2; i++ {
		if allowed, _ := limiter.Allow("192.0.2.1", start); !allowed {
			t.Fatalf("request %d was unexpectedly denied", i+1)
		}
	}
	if allowed, retryAfter := limiter.Allow("192.0.2.1", start.Add(time.Minute-time.Nanosecond)); allowed {
		t.Fatal("request before window expiration was allowed")
	} else if retryAfter != time.Nanosecond {
		t.Errorf("retry delay = %s, want 1ns", retryAfter)
	}
	if allowed, _ := limiter.Allow("192.0.2.1", start.Add(time.Minute)); !allowed {
		t.Fatal("request at exact window expiration boundary was denied")
	}
}

func TestCreationRateLimiterStateIsBoundedAndExpiredEntriesAreReclaimed(t *testing.T) {
	limiter, err := NewCreationRateLimiter(CreationRateLimitConfig{
		Requests:   1,
		Window:     10 * time.Second,
		MaxClients: 2,
	})
	if err != nil {
		t.Fatalf("NewCreationRateLimiter() error = %v", err)
	}
	start := time.Now()
	for i, peer := range []string{"192.0.2.1", "192.0.2.2"} {
		if allowed, _ := limiter.Allow(peer, start.Add(time.Duration(i)*time.Second)); !allowed {
			t.Fatalf("initial request for %s was unexpectedly denied", peer)
		}
	}
	if allowed, retryAfter := limiter.Allow("192.0.2.3", start.Add(2*time.Second)); allowed {
		t.Fatal("untracked client was allowed while the bounded state table was full")
	} else if retryAfter <= 0 {
		t.Errorf("retry delay = %s, want positive delay", retryAfter)
	}

	// At +11s, both prior windows have expired exactly; a new peer can take a slot.
	if allowed, _ := limiter.Allow("192.0.2.3", start.Add(11*time.Second)); !allowed {
		t.Fatal("new peer was denied after all limiter entries expired")
	}
	if got := len(limiter.windows); got > limiter.maxClients {
		t.Errorf("limiter state size = %d, capacity = %d", got, limiter.maxClients)
	}
}

func TestCreationRateLimiterConcurrentAccess(t *testing.T) {
	const (
		goroutines = 128
		limit      = 9
	)
	limiter, err := NewCreationRateLimiter(CreationRateLimitConfig{
		Requests:   limit,
		Window:     time.Minute,
		MaxClients: 4,
	})
	if err != nil {
		t.Fatalf("NewCreationRateLimiter() error = %v", err)
	}
	now := time.Now()
	var workers sync.WaitGroup
	var allowed int
	var allowedMu sync.Mutex

	for i := 0; i < goroutines; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			if ok, _ := limiter.Allow("192.0.2.10", now); ok {
				allowedMu.Lock()
				allowed++
				allowedMu.Unlock()
			}
		}()
	}
	workers.Wait()
	if allowed != limit {
		t.Errorf("concurrent requests allowed = %d, want %d", allowed, limit)
	}
}

func TestCreationRateLimiterConcurrentPeersStayWithinStateCapacity(t *testing.T) {
	const (
		goroutines = 64
		capacity   = 5
	)
	limiter, err := NewCreationRateLimiter(CreationRateLimitConfig{
		Requests:   1,
		Window:     time.Minute,
		MaxClients: capacity,
	})
	if err != nil {
		t.Fatalf("NewCreationRateLimiter() error = %v", err)
	}
	now := time.Now()
	var workers sync.WaitGroup
	var allowed int
	var allowedMu sync.Mutex

	for i := 0; i < goroutines; i++ {
		workers.Add(1)
		go func(i int) {
			defer workers.Done()
			peer := "192.0.2." + strconv.Itoa(i+1)
			if ok, _ := limiter.Allow(peer, now); ok {
				allowedMu.Lock()
				allowed++
				allowedMu.Unlock()
			}
		}(i)
	}
	workers.Wait()
	if allowed != capacity {
		t.Errorf("concurrent distinct peers allowed = %d, want table capacity %d", allowed, capacity)
	}
	if got := len(limiter.windows); got != capacity {
		t.Errorf("limiter state size = %d, want %d", got, capacity)
	}
}

func TestCreationRateLimiterRejectsInvalidConfiguration(t *testing.T) {
	for _, config := range []CreationRateLimitConfig{
		{Requests: 0, Window: time.Minute, MaxClients: 1},
		{Requests: 1, Window: 0, MaxClients: 1},
		{Requests: 1, Window: time.Minute, MaxClients: 0},
	} {
		if _, err := NewCreationRateLimiter(config); err != ErrInvalidRateLimitConfig {
			t.Errorf("NewCreationRateLimiter(%+v) error = %v, want %v", config, err, ErrInvalidRateLimitConfig)
		}
	}
}
