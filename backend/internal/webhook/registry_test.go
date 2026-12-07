package webhook

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestCreateEndpoint(t *testing.T) {
	registry := NewRegistry(10)
	now := time.Date(2026, time.December, 7, 12, 0, 0, 0, time.FixedZone("test", -5*60*60))

	endpoint, token, err := registry.Create(now, DefaultEndpointLifetime)
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if len(endpoint.ID) != endpointIDBytes*2 {
		t.Fatalf("ID length = %d, want %d hex characters", len(endpoint.ID), endpointIDBytes*2)
	}
	if _, err := hex.DecodeString(endpoint.ID); err != nil {
		t.Fatalf("ID is not hexadecimal: %v", err)
	}
	if !endpoint.CreatedAt.Equal(now.UTC()) {
		t.Errorf("CreatedAt = %s, want %s", endpoint.CreatedAt, now.UTC())
	}
	if !endpoint.ExpiresAt.Equal(now.UTC().Add(DefaultEndpointLifetime)) {
		t.Errorf("ExpiresAt = %s, want creation time plus 24 hours", endpoint.ExpiresAt)
	}
	if token == endpoint.ID {
		t.Fatal("management token must be separate from public endpoint ID")
	}
	tokenBytes, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		t.Fatalf("management token is not base64url: %v", err)
	}
	if len(tokenBytes) != managementTokenBytes {
		t.Errorf("management token entropy bytes = %d, want %d", len(tokenBytes), managementTokenBytes)
	}

	entry := registry.endpoints[endpoint.ID]
	if entry.managementTokenHash != sha256.Sum256([]byte(token)) {
		t.Fatal("registry did not store the management token hash")
	}
}

func TestCreateRejectsNonPositiveLifetime(t *testing.T) {
	registry := NewRegistry(1)
	if _, _, err := registry.Create(time.Now(), 0); !errors.Is(err, ErrInvalidLifetime) {
		t.Fatalf("Create() error = %v, want %v", err, ErrInvalidLifetime)
	}
}

func TestEndpointIDsAreUnique(t *testing.T) {
	registry := NewRegistry(200)
	now := time.Now()
	seen := make(map[string]struct{}, 200)

	for i := 0; i < 200; i++ {
		endpoint, _, err := registry.Create(now, time.Hour)
		if err != nil {
			t.Fatalf("Create() #%d error = %v", i, err)
		}
		if _, exists := seen[endpoint.ID]; exists {
			t.Fatalf("duplicate endpoint ID %q", endpoint.ID)
		}
		seen[endpoint.ID] = struct{}{}
	}
}

func TestGetAuthorizedEndpoint(t *testing.T) {
	registry := NewRegistry(1)
	want, token, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	got, err := registry.GetAuthorized(want.ID, token, time.Now())
	if err != nil {
		t.Fatalf("GetAuthorized() error = %v", err)
	}
	if got != want {
		t.Errorf("GetAuthorized() = %#v, want %#v", got, want)
	}
}

func TestGetByIDDoesNotRequireManagementToken(t *testing.T) {
	registry := NewRegistry(1)
	want, _, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	got, err := registry.GetByID(want.ID, time.Now())
	if err != nil {
		t.Fatalf("GetByID() error = %v", err)
	}
	if got != want {
		t.Errorf("GetByID() = %#v, want %#v", got, want)
	}
}

func TestGetByIDRejectsAtExactExpirationBoundary(t *testing.T) {
	registry := NewRegistry(1)
	createdAt := time.Date(2026, time.December, 7, 12, 0, 0, 0, time.UTC)
	endpoint, _, err := registry.Create(createdAt, time.Hour)
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	if _, err := registry.GetByID(endpoint.ID, endpoint.ExpiresAt); !errors.Is(err, ErrExpired) {
		t.Fatalf("GetByID() at expiration error = %v, want %v", err, ErrExpired)
	}
	if len(registry.endpoints) != 0 {
		t.Errorf("registry entries = %d, want expired entry removed", len(registry.endpoints))
	}
}

func TestGetByIDRejectsUnknownEndpoint(t *testing.T) {
	registry := NewRegistry(1)
	if _, err := registry.GetByID("unknown", time.Now()); !errors.Is(err, ErrNotFound) {
		t.Fatalf("GetByID() error = %v, want %v", err, ErrNotFound)
	}
}

func TestGetAuthorizedRejectsMissingOrInvalidToken(t *testing.T) {
	registry := NewRegistry(1)
	endpoint, token, err := registry.Create(time.Now(), time.Hour)
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	for _, test := range []struct {
		name  string
		token string
	}{
		{name: "missing"},
		{name: "invalid", token: "not-the-management-token"},
	} {
		t.Run(test.name, func(t *testing.T) {
			if _, err := registry.GetAuthorized(endpoint.ID, test.token, time.Now()); !errors.Is(err, ErrUnauthorized) {
				t.Fatalf("GetAuthorized() error = %v, want %v", err, ErrUnauthorized)
			}
		})
	}
	if token == "" {
		t.Fatal("Create() returned an empty token")
	}
}

func TestGetUnknownEndpoint(t *testing.T) {
	registry := NewRegistry(1)
	if _, err := registry.GetAuthorized("unknown", "supplied-token", time.Now()); !errors.Is(err, ErrNotFound) {
		t.Fatalf("GetAuthorized() error = %v, want %v", err, ErrNotFound)
	}
}

func TestGetExpiredEndpointRemovesEntry(t *testing.T) {
	registry := NewRegistry(1)
	now := time.Now()
	endpoint, token, err := registry.Create(now.Add(-2*time.Hour), time.Hour)
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	if _, err := registry.GetAuthorized(endpoint.ID, token, now); !errors.Is(err, ErrExpired) {
		t.Fatalf("GetAuthorized() error = %v, want %v", err, ErrExpired)
	}
	if len(registry.endpoints) != 0 {
		t.Fatalf("registry entries = %d, want expired entry removed", len(registry.endpoints))
	}
}

func TestRegistryCapacityEnforcementAndExpiredCleanup(t *testing.T) {
	registry := NewRegistry(1)
	now := time.Now()
	if _, _, err := registry.Create(now, time.Hour); err != nil {
		t.Fatalf("first Create() error = %v", err)
	}
	if _, _, err := registry.Create(now, time.Hour); !errors.Is(err, ErrCapacityReached) {
		t.Fatalf("second Create() error = %v, want %v", err, ErrCapacityReached)
	}
	if _, _, err := registry.Create(now.Add(2*time.Hour), time.Hour); err != nil {
		t.Fatalf("Create() after expiration error = %v", err)
	}
	if len(registry.endpoints) != 1 {
		t.Errorf("registry entries = %d, want capacity 1", len(registry.endpoints))
	}
}

func TestConcurrentEndpointCreation(t *testing.T) {
	const count = 128
	registry := NewRegistry(count)
	now := time.Now()
	ids := make(chan string, count)
	errs := make(chan error, count)
	var workers sync.WaitGroup

	for i := 0; i < count; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			endpoint, _, err := registry.Create(now, time.Hour)
			if err != nil {
				errs <- err
				return
			}
			ids <- endpoint.ID
		}()
	}
	workers.Wait()
	close(ids)
	close(errs)
	for err := range errs {
		t.Errorf("concurrent Create() error = %v", err)
	}

	seen := make(map[string]struct{}, count)
	for id := range ids {
		if _, duplicate := seen[id]; duplicate {
			t.Errorf("concurrent creation returned duplicate ID %q", id)
		}
		seen[id] = struct{}{}
	}
	if len(seen) != count {
		t.Errorf("created %d unique endpoints, want %d", len(seen), count)
	}
	if len(registry.endpoints) != count {
		t.Errorf("registry entries = %d, want %d", len(registry.endpoints), count)
	}
}
