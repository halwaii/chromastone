package api

import (
	"net/http"
	"net/netip"
	"time"
)

// WithOAuthLoginLimits admits at most 100 new attempts per minute across the
// process, well below the pending-map capacity over an attempt's five-minute TTL.
func WithOAuthLoginLimits(next http.Handler, proxies []netip.Prefix) http.Handler {
	peer := fixedRate(5, time.Minute, 1000)
	global := fixedRate(100, time.Minute, 1)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/auth/github/login" {
			now := time.Now()
			allowed, delay := peer.Allow(requestClientIP(r, proxies), now)
			if allowed {
				allowed, delay = global.Allow("global", now)
			}
			if !allowed {
				w.Header().Set("Cache-Control", "no-store")
				w.Header().Set("Retry-After", retryAfterHeader(delay))
				http.Error(w, "too many sign-in requests", http.StatusTooManyRequests)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
