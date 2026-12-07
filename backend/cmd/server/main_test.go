package main

import (
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/api"
	"github.com/halwaii/chromastone/backend/internal/webhook"
)

func TestListenAddressPrecedence(t *testing.T) {
	for _, test := range []struct{ address, port, want string }{
		{"", "", ":8080"},
		{"", "8182", ":8182"},
		{"127.0.0.1:9000", "invalid", "127.0.0.1:9000"},
		{"", "0", ""},
		{"", "65536", ""},
	} {
		t.Setenv("CHROMASTONE_ADDR", test.address)
		t.Setenv("PORT", test.port)
		got, err := listenAddress()
		if got != test.want || (err != nil) != (test.want == "") {
			t.Errorf("listenAddress(%q, %q) = %q, %v; want %q", test.address, test.port, got, err, test.want)
		}
	}
}

func TestEndpointCreationRateLimitConfigFromEnvDefaults(t *testing.T) {
	t.Setenv("CHROMASTONE_ENDPOINT_CREATE_LIMIT", "")
	t.Setenv("CHROMASTONE_ENDPOINT_CREATE_WINDOW", "")

	got, err := endpointCreationRateLimitConfigFromEnv()
	if err != nil {
		t.Fatalf("endpointCreationRateLimitConfigFromEnv() error = %v", err)
	}
	want := api.DefaultCreationRateLimitConfig()
	if got != want {
		t.Errorf("config = %+v, want %+v", got, want)
	}
}

func TestHistoryMaxBytesFromEnv(t *testing.T) {
	for _, test := range []struct {
		value string
		want  int64
	}{
		{value: "", want: webhook.DefaultHistoryMaxBytes},
		{value: "10000", want: 10000},
		{value: "0"},
		{value: "-1"},
		{value: "32MiB"},
		{value: "9223372036854775808"},
	} {
		t.Run(test.value, func(t *testing.T) {
			t.Setenv("CHROMASTONE_HISTORY_MAX_BYTES", test.value)
			got, err := historyMaxBytesFromEnv()
			if (err != nil) != (test.want == 0) || got != test.want {
				t.Fatalf("historyMaxBytesFromEnv() = %d, %v; want %d", got, err, test.want)
			}
		})
	}
}

func TestEndpointCreationRateLimitConfigFromEnvOverrides(t *testing.T) {
	t.Setenv("CHROMASTONE_ENDPOINT_CREATE_LIMIT", "8")
	t.Setenv("CHROMASTONE_ENDPOINT_CREATE_WINDOW", "2m")

	got, err := endpointCreationRateLimitConfigFromEnv()
	if err != nil {
		t.Fatalf("endpointCreationRateLimitConfigFromEnv() error = %v", err)
	}
	if got.Requests != 8 || got.Window != 2*time.Minute {
		t.Errorf("config = %+v, want 8 requests per 2m", got)
	}
}

func TestEndpointCreationRateLimitConfigFromEnvRejectsInvalidValues(t *testing.T) {
	for _, test := range []struct {
		name   string
		limit  string
		window string
	}{
		{name: "invalid request count", limit: "many", window: "1m"},
		{name: "invalid window", limit: "5", window: "sometimes"},
		{name: "non-positive request count", limit: "0", window: "1m"},
		{name: "non-positive window", limit: "5", window: "-1s"},
	} {
		t.Run(test.name, func(t *testing.T) {
			t.Setenv("CHROMASTONE_ENDPOINT_CREATE_LIMIT", test.limit)
			t.Setenv("CHROMASTONE_ENDPOINT_CREATE_WINDOW", test.window)
			config, err := endpointCreationRateLimitConfigFromEnv()
			if err == nil {
				t.Fatalf("endpointCreationRateLimitConfigFromEnv() = %+v, nil error; want validation failure", config)
			}
		})
	}
}
