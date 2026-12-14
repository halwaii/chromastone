package runner

import (
	"context"
	"encoding/json"
	"errors"
	"mime"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const StatusPath = "/api/runner/status"
const UsagePath = "/api/runner/usage"
const ExecutePath = "/api/runner/execute"

type failure struct {
	status  int
	Code    string `json:"code"`
	Message string `json:"message"`
}

func fail(status int, code, message string) *failure {
	return &failure{status: status, Code: code, Message: message}
}

type Service struct {
	config    config
	dns       resolver
	dial      dialContext
	admission admission
	hosted    *hosted
	db        *pgxpool.Pool
	metrics   runnerMetrics
}

func NewFromEnv(getenv func(string) string) (*Service, error) {
	c, err := readConfig(getenv)
	if err != nil {
		return nil, err
	}
	return &Service{
		config:    c,
		dns:       &net.Resolver{PreferGo: true},
		dial:      (&net.Dialer{}).DialContext,
		admission: admission{clients: make(map[string]clientWindow)},
	}, nil
}

func (s *Service) Status(w http.ResponseWriter, r *http.Request) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Enabled bool `json:"enabled"`
	}{s.config.enabled})
}

func (s *Service) Enabled() bool { return s.config.enabled }

func (s *Service) eligible(w http.ResponseWriter, r *http.Request, id int64) bool {
	if s.hosted == nil {
		reject(w, r, fail(503, "runner_unavailable", "Hosted API Runner is temporarily unavailable."))
		return false
	}
	if _, ok := s.hosted.eligible[id]; !ok || id <= 0 {
		reject(w, r, fail(403, "beta_ineligible", "This account is not eligible for Hosted Mode."))
		return false
	}
	return true
}

func (s *Service) Usage(w http.ResponseWriter, r *http.Request, id int64) {
	if !requireMethod(w, r, http.MethodGet) {
		return
	}
	if !s.config.enabled {
		reject(w, r, fail(503, "runner_disabled", "Hosted API Runner execution is disabled."))
		return
	}
	if !s.eligible(w, r, id) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), quotaTimeout)
	defer cancel()
	value, err := s.hosted.store.read(ctx, id, s.hosted.limits)
	if err != nil {
		reject(w, r, fail(503, "runner_unavailable", "Hosted usage is temporarily unavailable."))
		return
	}
	writeJSON(w, http.StatusOK, value)
}

func (s *Service) Execute(w http.ResponseWriter, r *http.Request, clientIP string, id int64) {
	if s.config.enabled && r.Method == http.MethodPost && !s.eligible(w, r, id) {
		s.metrics.rejected.Add(1)
		return
	}
	s.executeRequest(w, r, clientIP, func() (func(), bool) {
		h := s.hosted
		release := h.slots.acquire(id, s.config.perClient, s.config.concurrent)
		if release == nil {
			retryAfter(w, time.Second)
			reject(w, r, fail(429, "concurrency_limit", "Too many Hosted Mode requests are in flight."))
			return nil, false
		}
		ctx, cancel := context.WithTimeout(r.Context(), quotaTimeout)
		reset, err := h.store.reserve(ctx, id, h.limits)
		cancel()
		if err != nil {
			release()
			if errors.Is(err, errQuota) {
				s.metrics.exhausted.Add(1)
				retryAfter(w, time.Until(reset))
				reject(w, r, fail(429, "quota_exhausted", "Today's Hosted Mode quota is exhausted."))
			} else {
				reject(w, r, fail(503, "runner_unavailable", "Hosted usage is temporarily unavailable."))
			}
			return nil, false
		}
		return release, true
	})
}

func retryAfter(w http.ResponseWriter, delay time.Duration) {
	seconds := max(1, int64((delay+time.Second-1)/time.Second))
	w.Header().Set("Retry-After", strconv.FormatInt(seconds, 10))
}

func (s *Service) executeRequest(w http.ResponseWriter, r *http.Request, clientIP string, reserve func() (func(), bool)) {
	admitted := false
	defer func() {
		if !admitted {
			s.metrics.rejected.Add(1)
		}
	}()
	if !requireMethod(w, r, http.MethodPost) {
		return
	}
	if !s.config.enabled {
		reject(w, r, fail(503, "runner_disabled", "Hosted API Runner execution is disabled."))
		return
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		reject(w, r, fail(403, "cross_origin", "Send requests from the Chromastone workspace."))
		return
	}
	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" || len(r.Header.Values("Content-Encoding")) != 0 {
		reject(w, r, fail(415, "invalid_content_type", "Use an uncompressed application/json request."))
		return
	}
	release, retry := s.admission.acquire(s.config, clientIP, time.Now())
	if release == nil {
		w.Header().Set("Retry-After", strconv.FormatInt(int64((retry+time.Second-1)/time.Second), 10))
		reject(w, r, fail(429, "rate_limited", "The API Runner is busy or its request budget is exhausted. Try again later."))
		return
	}
	defer release()
	releaseQuota, allowed := reserve()
	if !allowed {
		return
	}
	defer releaseQuota()
	admitted = true
	s.metrics.admitted.Add(1)
	started := time.Now()
	completed := false
	defer func() {
		s.metrics.latencyMillis.Add(uint64(time.Since(started).Milliseconds()))
		switch {
		case completed:
			s.metrics.completed.Add(1)
		case errors.Is(r.Context().Err(), context.Canceled):
			s.metrics.cancelled.Add(1)
		default:
			s.metrics.failed.Add(1)
		}
	}()
	input, invalid := readRequest(w, r, s.config)
	if invalid != nil {
		reject(w, r, invalid)
		return
	}
	response, invalid := s.execute(r.Context(), input)
	if invalid != nil {
		writeFailure(w, invalid)
		return
	}
	s.metrics.captureBytes.Add(uint64(response.BodyBytes))
	completed = writeJSON(w, http.StatusOK, response) == nil
}

func requireMethod(w http.ResponseWriter, r *http.Request, method string) bool {
	if r.Method == method {
		return true
	}
	w.Header().Set("Allow", method)
	reject(w, r, fail(405, "method_not_allowed", "Method not allowed."))
	return false
}

func reject(w http.ResponseWriter, r *http.Request, problem *failure) {
	if r.ProtoMajor == 1 {
		w.Header().Set("Connection", "close")
	}
	writeFailure(w, problem)
}

func writeFailure(w http.ResponseWriter, problem *failure) {
	writeJSON(w, problem.status, struct {
		Error *failure `json:"error"`
	}{problem})
}

func writeJSON(w http.ResponseWriter, status int, value any) error {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	// No request values or upstream errors are logged, including encoding and write failures.
	return json.NewEncoder(w).Encode(value)
}
