package api

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"
)

const maxConcurrentIngest = 64

type clientIPKey struct{}

// TrustedProxyCIDRs parses the IP ranges of proxies directly controlled by the operator.
func TrustedProxyCIDRs(value string) ([]netip.Prefix, error) {
	if strings.TrimSpace(value) == "" {
		return nil, nil
	}
	var prefixes []netip.Prefix
	for _, part := range strings.Split(value, ",") {
		prefix, err := netip.ParsePrefix(strings.TrimSpace(part))
		if err != nil || prefix.Bits() == 0 || prefix.Addr().Is4In6() {
			return nil, errors.New("CHROMASTONE_TRUSTED_PROXY_CIDRS must contain explicit IPv4 or IPv6 CIDRs")
		}
		prefixes = append(prefixes, prefix.Masked())
	}
	return prefixes, nil
}

func proxyContains(proxies []netip.Prefix, ip netip.Addr) bool {
	for _, proxy := range proxies {
		if proxy.Contains(ip) {
			return true
		}
	}
	return false
}

func requestClientIP(r *http.Request, proxies []netip.Prefix) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return ""
	}
	peer, err := netip.ParseAddr(host)
	if err != nil {
		return ""
	}
	peer = peer.WithZone("").Unmap()
	if !proxyContains(proxies, peer) {
		return peer.String()
	}
	// A trusted edge must append the actual peer or overwrite the header.
	// Walk from that end so a client cannot supply its own leftmost identity.
	chain := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(chain) - 1; i >= 0; i-- {
		hop, err := netip.ParseAddr(strings.TrimSpace(chain[i]))
		if err != nil || hop.Zone() != "" {
			break
		}
		hop = hop.Unmap()
		if !proxyContains(proxies, hop) {
			return hop.String()
		}
	}
	return peer.String()
}

// WithIngressLimits bounds webhook intake before the receiver allocates a body.
func WithIngressLimits(next http.Handler, proxies []netip.Prefix) http.Handler {
	perClient := fixedRate(120, time.Minute, DefaultRateLimiterClientCapacity)
	global := fixedRate(1200, time.Minute, 1)
	return guardIngress(next, proxies, perClient, global, make(chan struct{}, maxConcurrentIngest))
}

func guardIngress(next http.Handler, proxies []netip.Prefix, perClient, global *CreationRateLimiter, inFlight chan struct{}) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/endpoints" && r.Method == http.MethodPost {
			ip := requestClientIP(r, proxies)
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), clientIPKey{}, ip)))
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/webhooks/") {
			next.ServeHTTP(w, r)
			return
		}

		now := time.Now()
		if allowed, delay := perClient.Allow(requestClientIP(r, proxies), now); !allowed {
			rejectIngest(w, r, delay)
			return
		}
		if allowed, delay := global.Allow("all", now); !allowed {
			rejectIngest(w, r, delay)
			return
		}
		select {
		case inFlight <- struct{}{}:
			defer func() { <-inFlight }()
			next.ServeHTTP(w, r)
		default:
			rejectIngest(w, r, time.Second)
		}
	})
}

func rejectIngest(w http.ResponseWriter, r *http.Request, delay time.Duration) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Retry-After", retryAfterHeader(delay))
	if r.ProtoMajor == 1 {
		// Close rejected uploads instead of draining their bodies for keep-alive.
		w.Header().Set("Connection", "close")
	}
	writeAPIError(w, http.StatusTooManyRequests, "ingestion_limited", "webhook intake is busy; try again later")
}

// WithFrontend serves the public HTML pages, robots policy and built assets, and passes other paths
// to the API unchanged, including the live stream writer.
func WithFrontend(next http.Handler, files fs.FS) (http.Handler, error) {
	info, err := fs.Stat(files, "index.html")
	if err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("CHROMASTONE_STATIC_DIR must contain the built index.html")
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		switch name {
		case "":
			name = "index.html"
		case "privacy":
			name = "privacy.html"
		case "robots.txt":
		default:
			if !strings.HasPrefix(name, "assets/") {
				next.ServeHTTP(w, r)
				return
			}
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if !fs.ValidPath(name) || strings.ContainsAny(name, "\\:") {
			http.NotFound(w, r)
			return
		}
		file, err := files.Open(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		content, seekable := file.(io.ReadSeeker)
		if err != nil || !info.Mode().IsRegular() || !seekable {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeContent(w, r, name, info.ModTime(), content)
	}), nil
}

func WithSecurityHeaders(next http.Handler) http.Handler {
	return WithSecurityHeadersForAuth(next, false)
}

func WithSecurityHeadersForAuth(next http.Handler, authEnabled bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		scriptSources := "'self'"
		workerAsset := strings.TrimPrefix(r.URL.Path, "/assets/")
		if strings.HasPrefix(workerAsset, "sql.worker-") && strings.HasSuffix(workerAsset, ".js") && !strings.Contains(workerAsset, "/") {
			// The worker response has its own CSP. Only that module needs WASM compilation.
			scriptSources += " 'wasm-unsafe-eval'"
		}
		connectSources := "'self'"
		if strings.HasPrefix(workerAsset, "runner-direct.worker-") && strings.HasSuffix(workerAsset, ".js") && !strings.Contains(workerAsset, "/") {
			connectSources = "https: http:"
		}
		if r.URL.Path == "/" && (r.Method == http.MethodGet || r.Method == http.MethodHead) {
			connectSources += " https://gateway.umami.is/api/send"
		}
		imageSources := "'self' data:"
		if authEnabled && r.URL.Path == "/" {
			imageSources += " https://avatars.githubusercontent.com"
		}
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src "+scriptSources+"; worker-src 'self'; style-src 'self'; connect-src "+connectSources+"; img-src "+imageSources+"; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		next.ServeHTTP(w, r)
	})
}
