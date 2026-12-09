package runner

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
)

type header struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type requestHeaders []header

func (h *requestHeaders) UnmarshalJSON(data []byte) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if token, err := decoder.Token(); err != nil || token != json.Delim('[') {
		return errors.New("headers must be an array")
	}
	for decoder.More() {
		if len(*h) >= 128 {
			return errors.New("too many headers")
		}
		var entry header
		if err := decoder.Decode(&entry); err != nil {
			return err
		}
		*h = append(*h, entry)
	}
	_, err := decoder.Token()
	return err
}

type executionRequest struct {
	Method  string         `json:"method"`
	URL     string         `json:"url"`
	Headers requestHeaders `json:"headers"`
	Body    string         `json:"body"`
}

func readRequest(w http.ResponseWriter, r *http.Request, c config) (executionRequest, *failure) {
	// A JSON string can grow up to sixfold when escaped. Allow bounded envelope overhead.
	wireLimit := int64(6*(c.requestBytes+c.urlBytes+c.headerBytes) + (16 << 10))
	if r.ContentLength > wireLimit {
		return executionRequest{}, fail(413, "request_too_large", "Request exceeds the size limit.")
	}
	r.Body = http.MaxBytesReader(w, r.Body, wireLimit)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var input *executionRequest
	err := decoder.Decode(&input)
	if err == nil && input != nil {
		err = decoder.Decode(new(json.RawMessage))
		if err == io.EOF {
			return *input, nil
		}
	}
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return executionRequest{}, fail(413, "request_too_large", "Request exceeds the size limit.")
	}
	return executionRequest{}, fail(400, "invalid_request", "Send one JSON request with method, URL, body text and up to 128 header rows.")
}

func (input executionRequest) validateContents(c config, host string) (http.Header, *failure) {
	switch input.Method {
	case http.MethodGet, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodHead, http.MethodOptions:
	default:
		return nil, fail(400, "invalid_method", "Choose GET, POST, PUT, PATCH, DELETE, HEAD, or OPTIONS.")
	}
	if len(input.Body) > c.requestBytes {
		return nil, fail(413, "request_too_large", "Request body exceeds the size limit.")
	}
	if input.Body != "" && (input.Method == http.MethodGet || input.Method == http.MethodHead) {
		return nil, fail(400, "invalid_body", "GET and HEAD require an empty request body.")
	}
	headers := make(http.Header)
	// Reserve space for Host, Content-Length, Connection, Accept-Encoding and Go's default User-Agent.
	remaining := c.headerBytes - 128 - len(host)
	for _, field := range input.Headers {
		remaining -= len(field.Name) + len(field.Value) + 4
		if remaining < 0 {
			return nil, fail(413, "headers_too_large", "Request headers exceed the size limit.")
		}
		if !validHeaderName(field.Name) || !validHeaderValue(field.Value) || blockedHeader(field.Name) {
			return nil, fail(400, "invalid_header", "A request header is invalid or reserved for the transport.")
		}
		if len(headers.Values(field.Name)) != 0 {
			return nil, fail(400, "invalid_header", "Each request header name can appear only once.")
		}
		headers.Set(field.Name, field.Value)
	}
	if remaining < 0 {
		return nil, fail(413, "headers_too_large", "Request headers exceed the size limit.")
	}
	contentType := headers.Get("Content-Type")
	if contentType != "" {
		kind, _, err := mime.ParseMediaType(contentType)
		if err != nil {
			return nil, fail(400, "invalid_header", "Content-Type is invalid.")
		}
		if (kind == "application/json" || strings.HasSuffix(kind, "+json")) && input.Body != "" && !json.Valid([]byte(input.Body)) {
			return nil, fail(400, "invalid_body", "The request body is invalid JSON.")
		}
	}
	headers.Set("Accept-Encoding", "identity")
	return headers, nil
}

func validHeaderName(name string) bool {
	if name == "" {
		return false
	}
	for _, ch := range name {
		if !(ch >= 'a' && ch <= 'z' || ch >= 'A' && ch <= 'Z' || ch >= '0' && ch <= '9' || strings.ContainsRune("!#$%&'*+-.^_`|~", ch)) {
			return false
		}
	}
	return true
}

func validHeaderValue(value string) bool {
	for i := range len(value) {
		if value[i] != '\t' && (value[i] < 0x20 || value[i] == 0x7f) {
			return false
		}
	}
	return true
}

func blockedHeader(name string) bool {
	// Some upstream gateways treat underscores as hyphens during normalization.
	name = strings.ReplaceAll(strings.ToLower(name), "_", "-")
	switch name {
	case "host", "connection", "keep-alive", "content-length", "transfer-encoding", "te", "trailer", "upgrade",
		"expect", "accept-encoding", "content-encoding", "forwarded", "via", "x-real-ip", "true-client-ip",
		"client-ip", "x-client-ip", "x-cluster-client-ip", "x-rewrite-url", "cdn-loop", "fastly-client-ip",
		"x-http-method", "x-http-method-override", "x-method-override", "origin", "referer", "alt-used":
		return true
	}
	for _, prefix := range []string{"proxy-", "x-proxy-", "x-forwarded", "forwarded-", "x-original-", "sec-", "cf-", "x-envoy-", "x-railway-"} {
		if strings.HasPrefix(name, prefix) {
			return true
		}
	}
	return false
}
