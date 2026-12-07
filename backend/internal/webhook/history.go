package webhook

import (
	"bytes"
	"container/heap"
	"context"
	"errors"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	MaxRequestsPerEndpoint = 50
	DefaultHistoryMaxBytes = 32 << 20

	// Fixed charges account for record, index, map-entry and value-slot metadata.
	historyRecordOverhead = 256
	historyKeyOverhead    = 64
	historyValueOverhead  = 16
)

var errHistoryRecordTooLarge = errors.New("request record exceeds history budget")

// RequestSummary describes a request without including its captured payload.
type RequestSummary struct {
	ID            string    `json:"id"`
	Method        string    `json:"method"`
	ReceivedAt    time.Time `json:"received_at"`
	BodySizeBytes int       `json:"body_size_bytes"`
}

// HistoryStore retains recent captures in process memory.
type HistoryStore struct {
	mu         sync.RWMutex
	registry   *Registry
	events     *Broadcaster
	now        func() time.Time
	maxBytes   int64
	usedBytes  int64
	sequence   uint64
	byEndpoint map[string]*endpointHistory
	oldest     historyHeap
}

type endpointHistory struct {
	expiresAt time.Time
	records   []*historyRecord // newest first
}

type historyRecord struct {
	request  CapturedRequest
	bytes    int64
	sequence uint64
	index    int
}

func NewHistoryStore(registry *Registry, maxBytes int64) *HistoryStore {
	return NewHistoryStoreWithEvents(registry, maxBytes, nil)
}

func NewHistoryStoreWithEvents(registry *Registry, maxBytes int64, events *Broadcaster) *HistoryStore {
	return &HistoryStore{
		registry:   registry,
		events:     events,
		now:        time.Now,
		maxBytes:   maxBytes,
		byEndpoint: make(map[string]*endpointHistory),
	}
}

func (s *HistoryStore) Capture(_ context.Context, request CapturedRequest) error {
	size := retainedBytes(request)
	if size > s.maxBytes {
		return errHistoryRecordTooLarge
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	endpoint, err := s.registry.GetByID(request.EndpointID, s.now())
	if err != nil {
		return err
	}
	bucket := s.byEndpoint[endpoint.ID]
	if bucket != nil && !bucket.expiresAt.Equal(endpoint.ExpiresAt) {
		s.removeEndpoint(bucket)
		bucket = nil
	}

	s.sequence++
	record := &historyRecord{request: request, bytes: size, sequence: s.sequence}
	if bucket != nil && len(bucket.records) == MaxRequestsPerEndpoint {
		oldest := bucket.records[len(bucket.records)-1]
		if record.olderThan(oldest) {
			return nil
		}
		s.remove(oldest)
	}
	for s.usedBytes > s.maxBytes-size {
		oldest := s.oldest[0]
		if record.olderThan(oldest) {
			return nil
		}
		s.remove(oldest)
	}

	bucket = s.byEndpoint[endpoint.ID]
	if bucket == nil {
		bucket = &endpointHistory{expiresAt: endpoint.ExpiresAt}
		s.byEndpoint[endpoint.ID] = bucket
	}
	record.request = cloneHistoryRequest(request)
	position := sort.Search(len(bucket.records), func(i int) bool {
		return bucket.records[i].olderThan(record)
	})
	bucket.records = slices.Insert(bucket.records, position, record)
	heap.Push(&s.oldest, record)
	s.usedBytes += size
	if s.events != nil {
		s.events.publish(endpoint, record.request.summary())
	}
	return nil
}

// List returns an independent page of summaries and whether another page exists.
// The caller provides a validated nonnegative offset and positive limit.
func (s *HistoryStore) List(endpointID string, offset, limit int) ([]RequestSummary, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	bucket := s.byEndpoint[endpointID]
	if bucket == nil || !s.now().Before(bucket.expiresAt) || offset >= len(bucket.records) {
		return []RequestSummary{}, false
	}
	end := offset + min(limit, len(bucket.records)-offset)
	summaries := make([]RequestSummary, 0, end-offset)
	for _, record := range bucket.records[offset:end] {
		summaries = append(summaries, record.request.summary())
	}
	return summaries, end < len(bucket.records)
}

// Get looks up a capture within a single endpoint and returns an independent copy.
func (s *HistoryStore) Get(endpointID, requestID string) (CapturedRequest, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	bucket := s.byEndpoint[endpointID]
	if bucket != nil && s.now().Before(bucket.expiresAt) {
		for _, record := range bucket.records {
			if record.request.ID == requestID {
				return cloneHistoryRequest(record.request), true
			}
		}
	}
	return CapturedRequest{}, false
}

// RunCleanup periodically releases records for expired endpoints, including idle ones.
func (s *HistoryStore) RunCleanup(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.removeExpired(s.now())
		}
	}
}

func (s *HistoryStore) removeExpired(now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, bucket := range s.byEndpoint {
		if !now.Before(bucket.expiresAt) {
			s.removeEndpoint(bucket)
		}
	}
}

func (s *HistoryStore) removeEndpoint(bucket *endpointHistory) {
	for len(bucket.records) > 0 {
		s.remove(bucket.records[len(bucket.records)-1])
	}
}

func (s *HistoryStore) remove(record *historyRecord) {
	id := record.request.EndpointID
	bucket := s.byEndpoint[id]
	position := slices.Index(bucket.records, record)
	bucket.records = slices.Delete(bucket.records, position, position+1)
	if len(bucket.records) == 0 {
		delete(s.byEndpoint, id)
	}
	heap.Remove(&s.oldest, record.index)
	s.usedBytes -= record.bytes
}

func retainedBytes(request CapturedRequest) int64 {
	size := int64(historyRecordOverhead) + int64(len(request.ID)) + int64(len(request.EndpointID)) +
		int64(len(request.Method)) + int64(len(request.RawBody))
	return size + retainedValueBytes(request.Headers) + retainedValueBytes(request.Query)
}

func retainedValueBytes(values map[string][]string) int64 {
	var size int64
	for key, entries := range values {
		size += historyKeyOverhead + int64(len(key))
		for _, entry := range entries {
			size += historyValueOverhead + int64(len(entry))
		}
	}
	return size
}

func cloneHistoryRequest(request CapturedRequest) CapturedRequest {
	request.ID = strings.Clone(request.ID)
	request.EndpointID = strings.Clone(request.EndpointID)
	request.Method = strings.Clone(request.Method)
	request.ReceivedAt = request.ReceivedAt.UTC()
	request.RawBody = bytes.Clone(request.RawBody)
	request.Headers = cloneHistoryValues(request.Headers)
	request.Query = cloneHistoryValues(request.Query)
	return request
}

func cloneHistoryValues[Values ~map[string][]string](values Values) Values {
	cloned := make(Values, len(values))
	for key, entries := range values {
		copied := make([]string, len(entries))
		for i, entry := range entries {
			copied[i] = strings.Clone(entry)
		}
		cloned[strings.Clone(key)] = copied
	}
	return cloned
}

func (r *historyRecord) olderThan(other *historyRecord) bool {
	if r.request.ReceivedAt.Equal(other.request.ReceivedAt) {
		return r.sequence < other.sequence
	}
	return r.request.ReceivedAt.Before(other.request.ReceivedAt)
}

type historyHeap []*historyRecord

func (h historyHeap) Len() int           { return len(h) }
func (h historyHeap) Less(i, j int) bool { return h[i].olderThan(h[j]) }
func (h historyHeap) Swap(i, j int) {
	h[i], h[j] = h[j], h[i]
	h[i].index, h[j].index = i, j
}
func (h *historyHeap) Push(value any) {
	record := value.(*historyRecord)
	record.index = len(*h)
	*h = append(*h, record)
}
func (h *historyHeap) Pop() any {
	last := len(*h) - 1
	record := (*h)[last]
	(*h)[last] = nil
	*h = (*h)[:last]
	record.index = -1
	return record
}
