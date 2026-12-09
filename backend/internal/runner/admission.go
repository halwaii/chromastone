package runner

import (
	"sync"
	"time"
)

type clientWindow struct {
	requests int
	active   int
}

type admission struct {
	mu          sync.Mutex
	clients     map[string]clientWindow
	clientReset time.Time
	globalReset time.Time
	requests    int
	active      int
}

func (a *admission) acquire(c config, client string, now time.Time) (func(), time.Duration) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if !now.Before(a.globalReset) {
		a.globalReset = now.Add(time.Hour)
		a.requests = 0
	}
	if a.requests >= c.globalRate {
		return nil, a.globalReset.Sub(now)
	}
	if !now.Before(a.clientReset) {
		a.clientReset = now.Add(time.Minute)
		for key, entry := range a.clients {
			if entry.active == 0 {
				delete(a.clients, key)
			} else {
				entry.requests = 0
				a.clients[key] = entry
			}
		}
	}
	entry, known := a.clients[client]
	if entry.requests >= c.clientRate || (!known && len(a.clients) >= c.clients) {
		return nil, a.clientReset.Sub(now)
	}
	if entry.active >= c.perClient || a.active >= c.concurrent {
		return nil, time.Second
	}
	entry.requests++
	entry.active++
	a.clients[client] = entry
	a.requests++
	a.active++
	return func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		entry := a.clients[client]
		entry.active--
		a.clients[client] = entry
		a.active--
	}, 0
}
