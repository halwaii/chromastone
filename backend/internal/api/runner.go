package api

import (
	"net/http"
	"net/netip"

	"github.com/halwaii/chromastone/backend/internal/runner"
)

// WithRunner mounts the runner API with the same trusted client identity policy as webhook ingress.
func WithRunner(next http.Handler, service *runner.Service, proxies []netip.Prefix) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case runner.StatusPath:
			service.Status(w, r)
		case runner.ExecutePath:
			service.Execute(w, r, requestClientIP(r, proxies))
		default:
			next.ServeHTTP(w, r)
		}
	})
}
