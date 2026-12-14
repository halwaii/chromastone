package runner

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

type config struct {
	enabled      bool
	hosts        map[string]struct{}
	deadline     time.Duration
	requestBytes int
	bodyBytes    int
	urlBytes     int
	headerBytes  int
	concurrent   int
	perClient    int
	clientRate   int
	globalRate   int
	clients      int
}

func readConfig(getenv func(string) string) (config, error) {
	c := config{
		deadline: 10 * time.Second, requestBytes: 256 << 10, bodyBytes: 512 << 10,
		urlBytes: 4 << 10, headerBytes: 16 << 10, concurrent: 10, perClient: 2,
		clientRate: 10, globalRate: 300, clients: 1000,
	}
	if value := getenv("CHROMASTONE_RUNNER_ENABLED"); value != "" {
		if value != "true" && value != "false" {
			return config{}, errors.New("CHROMASTONE_RUNNER_ENABLED must be true or false")
		}
		c.enabled = value == "true"
	}
	if !c.enabled {
		return c, nil
	}
	c.hosts = make(map[string]struct{})
	for _, value := range strings.Split(getenv("CHROMASTONE_RUNNER_ALLOWED_HOSTS"), ",") {
		host := strings.ToLower(strings.TrimSpace(value))
		if !validHostname(host) || len(c.hosts) >= 100 {
			return config{}, errors.New("CHROMASTONE_RUNNER_ALLOWED_HOSTS must contain 1 to 100 exact public DNS hostnames")
		}
		c.hosts[host] = struct{}{}
	}
	if raw := getenv("CHROMASTONE_RUNNER_TIMEOUT"); raw != "" {
		deadline, err := time.ParseDuration(raw)
		if err != nil || deadline < time.Millisecond || deadline > c.deadline {
			return config{}, errors.New("CHROMASTONE_RUNNER_TIMEOUT must be between 1ms and 10s")
		}
		c.deadline = deadline
	}
	for name, limit := range map[string]*int{
		"MAX_REQUEST_BYTES": &c.requestBytes, "MAX_RESPONSE_BYTES": &c.bodyBytes,
		"MAX_URL_BYTES": &c.urlBytes, "MAX_HEADER_BYTES": &c.headerBytes,
		"MAX_CONCURRENT": &c.concurrent, "MAX_CLIENT_CONCURRENT": &c.perClient,
		"CLIENT_REQUESTS_PER_MINUTE": &c.clientRate, "GLOBAL_REQUESTS_PER_HOUR": &c.globalRate,
		"MAX_TRACKED_CLIENTS": &c.clients,
	} {
		name = "CHROMASTONE_RUNNER_" + name
		if raw := getenv(name); raw != "" {
			value, err := strconv.Atoi(raw)
			if err != nil || value < 1 || value > *limit {
				return config{}, fmt.Errorf("%s must be an integer from 1 to %d", name, *limit)
			}
			*limit = value
		}
	}
	return c, nil
}
