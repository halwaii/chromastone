package runner

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime"
	"runtime/metrics"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type boundedFixtureBudget struct {
	used atomic.Int32
}

func (q *boundedFixtureBudget) reserve(_ context.Context, _ int64, _ quotaLimits) (time.Time, error) {
	for {
		count := q.used.Load()
		if count >= 60 {
			return time.Now().Add(time.Hour), errQuota
		}
		if q.used.CompareAndSwap(count, count+1) {
			return time.Time{}, nil
		}
	}
}

func (*boundedFixtureBudget) read(context.Context, int64, quotaLimits) (usage, error) {
	return usage{}, nil
}

// TestHostedLoadFixture sends only to a loopback listener. fixture replaces the
// final socket dial after the resolver and pinning code see a synthetic address.
func TestHostedLoadFixture(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		time.Sleep(2 * time.Millisecond)
		w.Header().Set("Content-Type", "text/plain")
		_, _ = w.Write([]byte("fixture"))
	}))
	defer upstream.Close()
	service := fixture(t, upstream)
	quota := &boundedFixtureBudget{}
	service.hosted = &hosted{
		store: quota, eligible: make(map[int64]struct{}),
		slots: accountSlots{active: make(map[int64]int)},
	}
	const workers, requests = 8, 80
	for i := range workers {
		service.hosted.eligible[int64(i+1)] = struct{}{}
	}
	type sample struct {
		status  int
		latency time.Duration
	}
	samples := make(chan sample, requests)
	var wg sync.WaitGroup
	beforeCPU := goCPUSeconds()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	started := time.Now()
	for worker := range workers {
		wg.Go(func() {
			for range requests / workers {
				req := httptest.NewRequest(http.MethodPost, ExecutePath,
					strings.NewReader(`{"method":"GET","url":"http://`+testHost+`/","headers":[]}`))
				req.Header.Set("Content-Type", "application/json")
				res := httptest.NewRecorder()
				start := time.Now()
				service.Execute(res, req, fmt.Sprintf("fixture-%d", worker), int64(worker+1))
				samples <- sample{res.Code, time.Since(start)}
			}
		})
	}
	wg.Wait()
	elapsed := time.Since(started)
	close(samples)
	runtime.ReadMemStats(&after)
	var latencies []time.Duration
	var completed, limited int
	for sample := range samples {
		latencies = append(latencies, sample.latency)
		switch sample.status {
		case 200:
			completed++
		case 429:
			limited++
		default:
			t.Errorf("unexpected status %d", sample.status)
		}
	}
	if completed != 60 || limited != 20 || service.hosted.slots.total != 0 {
		t.Fatalf("completed=%d limited=%d remaining slots=%d", completed, limited, service.hosted.slots.total)
	}
	m := &service.metrics
	if m.admitted.Load() != 60 || m.completed.Load() != 60 || m.rejected.Load() != 20 ||
		m.exhausted.Load() != 20 || m.failed.Load() != 0 || m.cancelled.Load() != 0 {
		t.Fatal("load outcome counters disagree with observed responses")
	}
	t.Logf("loopback requests=%d workers=%d completed=%d limited=%d elapsed=%v rate=%.0f/s p50=%v p95=%v p99=%v allocated_bytes=%d heap_bytes_after=%d Go_user_cpu_seconds=%.4f",
		requests, workers, completed, limited, elapsed, requests/elapsed.Seconds(), percentile(latencies, 50),
		percentile(latencies, 95), percentile(latencies, 99), after.TotalAlloc-before.TotalAlloc,
		after.HeapAlloc, goCPUSeconds()-beforeCPU)
}

func percentile(samples []time.Duration, percentage int) time.Duration {
	slices.Sort(samples)
	return samples[(len(samples)*percentage+99)/100-1]
}

func goCPUSeconds() float64 {
	sample := []metrics.Sample{{Name: "/cpu/classes/user:cpu-seconds"}}
	metrics.Read(sample)
	return sample[0].Value.Float64()
}
