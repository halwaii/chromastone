package webhook

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"sync"
	"time"
)

const (
	DefaultEndpointLifetime = 24 * time.Hour
	DefaultRegistryCapacity = 10_000
	endpointIDBytes         = 16
	managementTokenBytes    = 32
)

var (
	ErrCapacityReached = errors.New("webhook endpoint registry capacity reached")
	ErrExpired         = errors.New("webhook endpoint expired")
	ErrNotFound        = errors.New("webhook endpoint not found")
	ErrUnauthorized    = errors.New("invalid management token")
	ErrInvalidLifetime = errors.New("endpoint lifetime must be positive")
	ErrRandomSource    = errors.New("secure random source failed")
)

// Endpoint contains the public metadata for a generated webhook endpoint.
type Endpoint struct {
	ID        string    `json:"id"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

type registryEntry struct {
	endpoint            Endpoint
	managementTokenHash [sha256.Size]byte
}

// Registry stores endpoints and management-token hashes in bounded process memory.
type Registry struct {
	mu        sync.RWMutex
	endpoints map[string]registryEntry
	capacity  int
}

// NewRegistry creates an in-memory registry. Non-positive capacities use the default limit.
func NewRegistry(capacity int) *Registry {
	if capacity <= 0 {
		capacity = DefaultRegistryCapacity
	}

	return &Registry{
		endpoints: make(map[string]registryEntry),
		capacity:  capacity,
	}
}

// Create generates and stores an endpoint and returns its one-time management token.
func (r *Registry) Create(now time.Time, lifetime time.Duration) (Endpoint, string, error) {
	if lifetime <= 0 {
		return Endpoint{}, "", ErrInvalidLifetime
	}

	now = now.UTC()
	r.mu.Lock()
	defer r.mu.Unlock()

	r.removeExpiredLocked(now)
	if len(r.endpoints) >= r.capacity {
		return Endpoint{}, "", ErrCapacityReached
	}

	managementToken, tokenHash, err := generateManagementToken()
	if err != nil {
		return Endpoint{}, "", err
	}

	for {
		id, err := generateEndpointID()
		if err != nil {
			return Endpoint{}, "", err
		}
		if _, collision := r.endpoints[id]; collision {
			continue
		}

		endpoint := Endpoint{
			ID:        id,
			CreatedAt: now,
			ExpiresAt: now.Add(lifetime),
		}
		r.endpoints[id] = registryEntry{
			endpoint:            endpoint,
			managementTokenHash: tokenHash,
		}
		return endpoint, managementToken, nil
	}
}

// GetByID returns a public endpoint for webhook delivery without requiring its management token.
func (r *Registry) GetByID(id string, now time.Time) (Endpoint, error) {
	r.mu.RLock()
	entry, exists := r.endpoints[id]
	if !exists {
		r.mu.RUnlock()
		return Endpoint{}, ErrNotFound
	}
	if now.Before(entry.endpoint.ExpiresAt) {
		endpoint := entry.endpoint
		r.mu.RUnlock()
		return endpoint, nil
	}
	r.mu.RUnlock()

	r.mu.Lock()
	current, stillExists := r.endpoints[id]
	if stillExists && current.endpoint == entry.endpoint && !now.Before(current.endpoint.ExpiresAt) {
		delete(r.endpoints, id)
	}
	r.mu.Unlock()
	return Endpoint{}, ErrExpired
}

// GetAuthorized returns endpoint metadata only when the matching management token is valid.
func (r *Registry) GetAuthorized(id, managementToken string, now time.Time) (Endpoint, error) {
	if managementToken == "" {
		return Endpoint{}, ErrUnauthorized
	}

	tokenHash := sha256.Sum256([]byte(managementToken))
	r.mu.RLock()
	entry, exists := r.endpoints[id]
	if !exists {
		r.mu.RUnlock()
		return Endpoint{}, ErrNotFound
	}
	if subtle.ConstantTimeCompare(tokenHash[:], entry.managementTokenHash[:]) != 1 {
		r.mu.RUnlock()
		return Endpoint{}, ErrUnauthorized
	}
	if now.Before(entry.endpoint.ExpiresAt) {
		endpoint := entry.endpoint
		r.mu.RUnlock()
		return endpoint, nil
	}
	r.mu.RUnlock()

	// An expired entry needs an exclusive lock to remove it. Recheck the entry so a
	// concurrent update cannot cause deletion of a different endpoint.
	r.mu.Lock()
	current, stillExists := r.endpoints[id]
	if stillExists && current.managementTokenHash == entry.managementTokenHash && !now.Before(current.endpoint.ExpiresAt) {
		delete(r.endpoints, id)
	}
	r.mu.Unlock()
	return Endpoint{}, ErrExpired
}

func (r *Registry) removeExpiredLocked(now time.Time) {
	for id, entry := range r.endpoints {
		if !now.Before(entry.endpoint.ExpiresAt) {
			delete(r.endpoints, id)
		}
	}
}

func generateEndpointID() (string, error) {
	bytes := make([]byte, endpointIDBytes)
	if _, err := rand.Read(bytes); err != nil {
		return "", fmt.Errorf("%w: %v", ErrRandomSource, err)
	}
	return hex.EncodeToString(bytes), nil
}

func generateManagementToken() (string, [sha256.Size]byte, error) {
	bytes := make([]byte, managementTokenBytes)
	if _, err := rand.Read(bytes); err != nil {
		return "", [sha256.Size]byte{}, fmt.Errorf("%w: %v", ErrRandomSource, err)
	}
	token := base64.RawURLEncoding.EncodeToString(bytes)
	return token, sha256.Sum256([]byte(token)), nil
}
