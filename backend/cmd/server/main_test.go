package main

import (
	"testing"
	"time"

	"github.com/halwaii/chromastone/backend/internal/api"
)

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
