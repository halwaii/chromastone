package webhook

import (
	"errors"
	"sync"
	"time"
)

const (
	subscriberBuffer   = 16
	maxEndpointStreams = 8
	maxStreams         = 256
)

var (
	ErrStreamLimit       = errors.New("event stream connection limit reached")
	ErrBroadcasterClosed = errors.New("event broadcaster is closed")
)

// Subscription delivers live summaries until Done closes. The consumer must
// call Cancel when it exits, including after Done closes, to release its slot.
type Subscription struct {
	Events <-chan RequestSummary
	Done   <-chan struct{}
	Cancel func()
}

type eventSubscriber struct {
	events chan RequestSummary
	done   chan struct{}
}

// Broadcaster delivers best-effort live events to bounded groups of subscribers.
// Endpoint values include their lifetime so a reused ID cannot share a group.
type Broadcaster struct {
	mu          sync.Mutex
	closed      bool
	count       int
	subscribers map[Endpoint]map[*eventSubscriber]struct{}
}

func NewBroadcaster() *Broadcaster {
	return &Broadcaster{subscribers: make(map[Endpoint]map[*eventSubscriber]struct{})}
}

func (b *Broadcaster) Subscribe(endpoint Endpoint) (Subscription, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed {
		return Subscription{}, ErrBroadcasterClosed
	}
	if !time.Now().Before(endpoint.ExpiresAt) {
		return Subscription{}, ErrExpired
	}
	group := b.subscribers[endpoint]
	if b.count >= maxStreams || len(group) >= maxEndpointStreams {
		return Subscription{}, ErrStreamLimit
	}
	if group == nil {
		group = make(map[*eventSubscriber]struct{})
		b.subscribers[endpoint] = group
	}
	subscriber := &eventSubscriber{
		events: make(chan RequestSummary, subscriberBuffer),
		done:   make(chan struct{}),
	}
	group[subscriber] = struct{}{}
	b.count++
	return Subscription{
		Events: subscriber.events,
		Done:   subscriber.done,
		Cancel: func() {
			b.mu.Lock()
			defer b.mu.Unlock()
			group := b.subscribers[endpoint]
			if _, exists := group[subscriber]; !exists {
				return
			}
			subscriber.stop()
			delete(group, subscriber)
			if len(group) == 0 {
				delete(b.subscribers, endpoint)
			}
			b.count--
		},
	}, nil
}

func (b *Broadcaster) publish(endpoint Endpoint, summary RequestSummary) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for subscriber := range b.subscribers[endpoint] {
		select {
		case <-subscriber.done:
			continue
		default:
		}
		select {
		case subscriber.events <- summary:
		default:
			subscriber.stop()
		}
	}
}

// Close signals streams to exit and prevents new subscriptions during shutdown.
func (b *Broadcaster) Close() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.closed = true
	for _, group := range b.subscribers {
		for subscriber := range group {
			subscriber.stop()
		}
	}
}

// stop is called only while the broadcaster lock is held.
func (s *eventSubscriber) stop() {
	select {
	case <-s.done:
	default:
		close(s.done)
	}
}
