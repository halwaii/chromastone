package api

import (
	"errors"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	DefaultEndpointCreateLimit       = 5
	DefaultEndpointCreateWindow      = time.Minute
	DefaultRateLimiterClientCapacity = 10_000
)

var ErrInvalidRateLimitConfig = errors.New("endpoint creation rate-limit configuration must be positive")

// CreationRateLimitConfig controls per-peer endpoint creation limits.
type CreationRateLimitConfig struct {
	Requests   int
	Window     time.Duration
	MaxClients int
}

// DefaultCreationRateLimitConfig returns conservative in-process defaults.
func DefaultCreationRateLimitConfig() CreationRateLimitConfig {
	return CreationRateLimitConfig{
		Requests:   DefaultEndpointCreateLimit,
		Window:     DefaultEndpointCreateWindow,
		MaxClients: DefaultRateLimiterClientCapacity,
	}
}

type creationRateWindow struct {
	startedAt time.Time
	requests  int
}

// CreationRateLimiter is a bounded, per-peer fixed-window limiter.
// A full client table fails closed for untracked peers until the earliest active window expires.
type CreationRateLimiter struct {
	mu         sync.Mutex
	windows    map[string]creationRateWindow
	requests   int
	window     time.Duration
	maxClients int
	nextSweep  time.Time
}

func fixedRate(requests int, window time.Duration, keys int) *CreationRateLimiter {
	return &CreationRateLimiter{windows: make(map[string]creationRateWindow), requests: requests, window: window, maxClients: keys}
}

func newDefaultCreationRateLimiter() *CreationRateLimiter {
	config := DefaultCreationRateLimitConfig()
	return &CreationRateLimiter{
		windows:    make(map[string]creationRateWindow),
		requests:   config.Requests,
		window:     config.Window,
		maxClients: config.MaxClients,
	}
}

// NewCreationRateLimiter creates a limiter with explicit positive configuration values.
func NewCreationRateLimiter(config CreationRateLimitConfig) (*CreationRateLimiter, error) {
	if config.Requests <= 0 || config.Window <= 0 || config.MaxClients <= 0 {
		return nil, ErrInvalidRateLimitConfig
	}

	return &CreationRateLimiter{
		windows:    make(map[string]creationRateWindow),
		requests:   config.Requests,
		window:     config.Window,
		maxClients: config.MaxClients,
	}, nil
}

// Allow records one request for peer and reports whether it is within the configured window.
// The returned retry duration is non-zero when the request should be retried later.
func (l *CreationRateLimiter) Allow(peer string, now time.Time) (bool, time.Duration) {
	if peer == "" {
		peer = "unknown"
	}

	l.mu.Lock()
	defer l.mu.Unlock()
	if !now.Before(l.nextSweep) {
		l.removeExpiredLocked(now)
		l.nextSweep = now.Add(l.window)
	}

	if entry, exists := l.windows[peer]; exists {
		expiresAt := entry.startedAt.Add(l.window)
		if !now.Before(expiresAt) {
			l.windows[peer] = creationRateWindow{startedAt: now, requests: 1}
			return true, 0
		}
		if entry.requests >= l.requests {
			return false, expiresAt.Sub(now)
		}
		entry.requests++
		l.windows[peer] = entry
		return true, 0
	}

	if len(l.windows) >= l.maxClients {
		l.removeExpiredLocked(now)
		if len(l.windows) >= l.maxClients {
			return false, l.untilEarliestExpiryLocked(now)
		}
	}

	l.windows[peer] = creationRateWindow{startedAt: now, requests: 1}
	return true, 0
}

func (l *CreationRateLimiter) removeExpiredLocked(now time.Time) {
	for peer, entry := range l.windows {
		if !now.Before(entry.startedAt.Add(l.window)) {
			delete(l.windows, peer)
		}
	}
}

func (l *CreationRateLimiter) untilEarliestExpiryLocked(now time.Time) time.Duration {
	var earliest time.Time
	for _, entry := range l.windows {
		expiresAt := entry.startedAt.Add(l.window)
		if earliest.IsZero() || expiresAt.Before(earliest) {
			earliest = expiresAt
		}
	}
	if remaining := earliest.Sub(now); remaining > 0 {
		return remaining
	}
	return time.Second
}

func endpointCreationPeer(r *http.Request) string {
	if ip, ok := r.Context().Value(clientIPKey{}).(string); ok {
		return ip
	}
	// RemoteAddr is populated by the HTTP server from the transport connection.
	// Forwarding headers are intentionally ignored because clients can spoof them
	// unless the application is configured with a trusted-proxy policy.
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return strings.TrimSpace(r.RemoteAddr)
	}
	if ip := net.ParseIP(host); ip != nil {
		return ip.String()
	}
	return host
}

func retryAfterHeader(delay time.Duration) string {
	seconds := int64(delay / time.Second)
	if delay%time.Second != 0 {
		seconds++
	}
	if seconds < 1 {
		seconds = 1
	}
	return strconv.FormatInt(seconds, 10)
}
