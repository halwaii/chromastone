package auth

import (
	"errors"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const callbackPath = "/api/auth/github/callback"

type config struct {
	enabled, local                           bool
	origin, host, callback, clientID, secret string
	maxAge                                   time.Duration
}

func readConfig(env func(string) string) (config, error) {
	var c config
	flag := env("CHROMASTONE_AUTH_ENABLED")
	if flag == "" || flag == "false" {
		return c, nil
	}
	if flag != "true" {
		return c, errors.New("CHROMASTONE_AUTH_ENABLED must be true or false")
	}
	c.enabled = true
	local := env("CHROMASTONE_AUTH_LOCAL")
	if local != "" && local != "true" && local != "false" {
		return c, errors.New("CHROMASTONE_AUTH_LOCAL must be true or false")
	}
	c.local = local == "true"
	c.origin = env("CHROMASTONE_AUTH_ORIGIN")
	u, err := url.Parse(c.origin)
	if err != nil || u.Hostname() == "" || u.User != nil || c.origin != u.Scheme+"://"+u.Host {
		return c, errors.New("CHROMASTONE_AUTH_ORIGIN must be a canonical origin without a path")
	}
	if port := u.Port(); port != "" {
		if n, err := strconv.ParseUint(port, 10, 16); err != nil || n == 0 {
			return c, errors.New("CHROMASTONE_AUTH_ORIGIN has an invalid port")
		}
	}
	if c.local {
		ip := net.ParseIP(u.Hostname())
		if u.Scheme != "http" || (u.Hostname() != "localhost" && (ip == nil || !ip.IsLoopback())) {
			return c, errors.New("CHROMASTONE_AUTH_LOCAL requires an HTTP loopback origin")
		}
	} else if u.Scheme != "https" {
		return c, errors.New("CHROMASTONE_AUTH_ORIGIN requires HTTPS")
	}
	c.host = u.Host
	c.callback = env("CHROMASTONE_GITHUB_CALLBACK_URL")
	if c.callback != c.origin+callbackPath {
		return c, errors.New("CHROMASTONE_GITHUB_CALLBACK_URL must equal the configured origin plus /api/auth/github/callback")
	}
	c.clientID = strings.TrimSpace(env("CHROMASTONE_GITHUB_CLIENT_ID"))
	c.secret = strings.TrimSpace(env("CHROMASTONE_GITHUB_CLIENT_SECRET"))
	if c.clientID == "" || c.secret == "" {
		return c, errors.New("GitHub OAuth client ID and secret are required")
	}
	c.maxAge = 24 * time.Hour
	if value := env("CHROMASTONE_SESSION_TTL"); value != "" {
		c.maxAge, err = time.ParseDuration(value)
		if err != nil || c.maxAge < time.Minute || c.maxAge > 30*24*time.Hour {
			return c, errors.New("CHROMASTONE_SESSION_TTL must be between 1m and 720h")
		}
	}
	return c, nil
}
