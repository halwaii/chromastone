package runner

import (
	"bytes"
	"io"
	"mime"
	"net/http"
	"sort"
	"strings"
	"unicode/utf8"
)

type result struct {
	Status     int      `json:"status"`
	StatusText string   `json:"status_text"`
	DurationMS int64    `json:"duration_ms"`
	BodyBytes  int      `json:"body_bytes"`
	Headers    []header `json:"headers"`
	Body       string   `json:"body"`
	BodyState  string   `json:"body_state"`
	Truncated  bool     `json:"truncated"`
}

func capture(upstream *http.Response, maxBytes int) (result, *failure) {
	if upstream.StatusCode < 200 || upstream.StatusCode > 599 {
		return result{}, fail(502, "unsupported_response", "The destination returned an unsupported HTTP status or protocol upgrade.")
	}
	_, statusText, _ := strings.Cut(upstream.Status, " ")
	response := result{
		Status:     upstream.StatusCode,
		StatusText: strings.TrimSpace(statusText),
		Headers:    make([]header, 0, len(upstream.Header)),
		BodyState:  "empty",
	}
	keys := make([]string, 0, len(upstream.Header))
	for name := range upstream.Header {
		keys = append(keys, name)
	}
	sort.Strings(keys)
	for _, name := range keys {
		for _, value := range upstream.Header[name] {
			response.Headers = append(response.Headers, header{Name: name, Value: value})
		}
	}
	data, err := io.ReadAll(io.LimitReader(upstream.Body, int64(maxBytes)+1))
	if err != nil {
		return result{}, fail(502, "network_error", "Could not read the response from the destination.")
	}
	if len(data) == 0 {
		return response, nil
	}
	response.Truncated = len(data) > maxBytes
	if response.Truncated {
		data = data[:maxBytes]
	}
	response.BodyBytes = len(data)
	response.BodyState = "unsupported"
	if !textResponse(upstream.Header) {
		return response, nil
	}
	if response.Truncated {
		// Cut an incomplete UTF-8 rune from the display without changing captured byte accounting.
		start := len(data) - 1
		for start > 0 && !utf8.RuneStart(data[start]) && len(data)-start < utf8.UTFMax {
			start--
		}
		if !utf8.FullRune(data[start:]) {
			data = data[:start]
		}
	}
	if !utf8.Valid(data) || bytes.IndexFunc(data, nonTextControl) >= 0 {
		return response, nil
	}
	response.Body = string(data)
	response.BodyState = "text"
	return response, nil
}

func nonTextControl(ch rune) bool {
	return (ch < ' ' && ch != '\t' && ch != '\n' && ch != '\r') || (ch >= 0x7f && ch <= 0x9f)
}

func textResponse(headers http.Header) bool {
	for _, encoding := range headers.Values("Content-Encoding") {
		if !strings.EqualFold(strings.TrimSpace(encoding), "identity") {
			return false
		}
	}
	kind := headers.Get("Content-Type")
	if kind == "" {
		return true
	}
	kind, params, err := mime.ParseMediaType(kind)
	charset := strings.ToLower(params["charset"])
	if err != nil || (charset != "" && charset != "utf-8" && charset != "us-ascii") {
		return false
	}
	return strings.HasPrefix(kind, "text/") || strings.HasSuffix(kind, "+json") || strings.HasSuffix(kind, "+xml") ||
		kind == "application/json" || kind == "application/xml" || kind == "application/javascript" || kind == "application/x-www-form-urlencoded"
}
