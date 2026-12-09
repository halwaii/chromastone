package runner

import (
	"encoding/json"
	"mime"
	"net"
	"net/http"
	"strconv"
	"time"
)

const StatusPath = "/api/runner/status"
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

func (s *Service) Execute(w http.ResponseWriter, r *http.Request, clientIP string) {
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
	writeJSON(w, http.StatusOK, response)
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

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	// No request values or upstream errors are logged, including encoding and write failures.
	_ = json.NewEncoder(w).Encode(value)
}
