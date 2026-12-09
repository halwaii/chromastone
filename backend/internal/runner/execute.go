package runner

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/http"
	"strings"
	"time"
)

func (s *Service) execute(ctx context.Context, input executionRequest) (result, *failure) {
	u, port, invalid := s.config.parseDestination(input.URL)
	if invalid != nil {
		return result{}, invalid
	}
	headers, invalid := input.validateContents(s.config, u.Hostname())
	if invalid != nil {
		return result{}, invalid
	}
	started := time.Now()
	ctx, cancel := context.WithTimeout(ctx, s.config.deadline)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, input.Method, u.String(), strings.NewReader(input.Body))
	if err != nil {
		return result{}, fail(400, "invalid_url", "Destination URL is invalid.")
	}
	req.Header = headers
	req.GetBody = nil
	address, invalid := resolveDestination(ctx, s.dns, u.Hostname())
	if ctx.Err() != nil {
		return result{}, executionFailure(ctx)
	}
	if invalid != nil {
		return result{}, invalid
	}
	transport := &http.Transport{
		// The transport retains the original hostname for Host and TLS verification.
		// The underlying dial uses a vetted literal and performs no DNS lookup or fallback.
		DialContext: func(_ context.Context, network, target string) (net.Conn, error) {
			if network != "tcp" || target != net.JoinHostPort(u.Hostname(), port) {
				return nil, errors.New("invalid dial destination")
			}
			return s.dial(ctx, "tcp", net.JoinHostPort(address.String(), port))
		},
		DisableCompression:     true,
		DisableKeepAlives:      true,
		TLSNextProto:           map[string]func(string, *tls.Conn) http.RoundTripper{},
		TLSHandshakeTimeout:    s.config.deadline,
		MaxResponseHeaderBytes: int64(s.config.headerBytes),
	}
	defer transport.CloseIdleConnections()
	// A fresh HTTP/1 transport and one RoundTrip avoid reused-connection retries and redirects.
	upstream, err := transport.RoundTrip(req)
	if err != nil {
		return result{}, executionFailure(ctx)
	}
	defer upstream.Body.Close()
	response, invalid := capture(upstream, s.config.bodyBytes)
	if ctx.Err() != nil {
		return result{}, executionFailure(ctx)
	}
	response.DurationMS = time.Since(started).Milliseconds()
	return response, invalid
}

func executionFailure(ctx context.Context) *failure {
	switch ctx.Err() {
	case context.DeadlineExceeded:
		return fail(504, "timeout", "The destination did not respond within the execution deadline.")
	case context.Canceled:
		return fail(408, "cancelled", "The execution was cancelled.")
	default:
		return fail(502, "network_error", "Could not complete the request to the destination.")
	}
}
