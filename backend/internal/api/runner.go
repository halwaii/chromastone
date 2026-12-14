package api

import (
	"net/http"
	"net/netip"

	"github.com/halwaii/chromastone/backend/internal/auth"
	"github.com/halwaii/chromastone/backend/internal/runner"
)

// WithRunner mounts public availability and guarded Hosted Mode endpoints.
func WithRunner(next http.Handler, service *runner.Service, proxies []netip.Prefix, sessions *auth.Service) http.Handler {
	execute := func(w http.ResponseWriter, r *http.Request) {
		id, _ := auth.UserID(r.Context())
		service.Execute(w, r, requestClientIP(r, proxies), id)
	}
	usage := func(w http.ResponseWriter, r *http.Request) {
		id, _ := auth.UserID(r.Context())
		service.Usage(w, r, id)
	}
	securedExecute, securedUsage := sessions.RequireSession(http.HandlerFunc(execute)), sessions.RequireSession(http.HandlerFunc(usage))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case runner.StatusPath:
			service.Status(w, r)
		case runner.ExecutePath:
			if service.Enabled() && r.Method == http.MethodPost {
				securedExecute.ServeHTTP(w, r)
			} else {
				execute(w, r)
			}
		case runner.UsagePath:
			if service.Enabled() && r.Method == http.MethodGet {
				securedUsage.ServeHTTP(w, r)
			} else {
				usage(w, r)
			}
		default:
			next.ServeHTTP(w, r)
		}
	})
}
