package runner

import (
	"context"
	"net"
	"net/netip"
	"net/url"
	"strings"
)

type resolver interface {
	LookupNetIP(context.Context, string, string) ([]netip.Addr, error)
}

type dialContext func(context.Context, string, string) (net.Conn, error)

func validHostname(host string) bool {
	if len(host) > 253 || !strings.Contains(host, ".") {
		return false
	}
	for _, suffix := range []string{".localhost", ".local", ".internal", ".lan", ".home.arpa", ".test", ".invalid", ".example", ".onion", ".arpa"} {
		if strings.HasSuffix(host, suffix) {
			return false
		}
	}
	labels := strings.Split(host, ".")
	for _, label := range labels {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, ch := range label {
			if !(ch >= 'a' && ch <= 'z' || ch >= '0' && ch <= '9' || ch == '-') {
				return false
			}
		}
	}
	// A DNS hostname in this beta needs an alphabetic final label. This also excludes numeric IP spellings.
	last := labels[len(labels)-1][0]
	return last >= 'a' && last <= 'z'
}

func (c config) parseDestination(raw string) (*url.URL, string, *failure) {
	if len(raw) > c.urlBytes {
		return nil, "", fail(400, "invalid_url", "Destination URL exceeds the URL size limit.")
	}
	u, err := url.Parse(raw)
	if err != nil || u.Opaque != "" || u.User != nil || u.Host == "" || strings.ContainsAny(raw, "#\\ \t\r\n") ||
		(u.Scheme != "http" && u.Scheme != "https") {
		return nil, "", fail(400, "invalid_url", "Enter an absolute HTTP or HTTPS URL without credentials or a fragment.")
	}
	if _, err := url.QueryUnescape(u.RawQuery); err != nil {
		return nil, "", fail(400, "invalid_url", "Destination query contains invalid URL escapes.")
	}
	host := strings.ToLower(u.Hostname())
	port := "80"
	if u.Scheme == "https" {
		port = "443"
	}
	if strings.HasSuffix(u.Host, ":") || (u.Port() != "" && u.Port() != port) {
		return nil, "", fail(400, "invalid_port", "Use port 80 for HTTP or port 443 for HTTPS.")
	}
	if _, allowed := c.hosts[host]; !validHostname(host) || !allowed || strings.ContainsAny(u.Host, "[]") {
		return nil, "", blockedDestination()
	}
	u.Host = host
	if len(u.String()) > c.urlBytes {
		return nil, "", fail(400, "invalid_url", "Encoded destination URL exceeds the URL size limit.")
	}
	return u, port, nil
}

// These special-purpose ranges supplement IsGlobalUnicast and IsPrivate.
var reservedIPv4 = prefixes("0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "192.31.196.0/24",
	"192.52.193.0/24", "192.88.99.0/24", "192.175.48.0/24", "198.18.0.0/15", "198.51.100.0/24",
	"203.0.113.0/24", "240.0.0.0/4", "168.63.129.16/32") // Includes Azure platform services.

var reservedIPv6 = prefixes("2001::/23", "2001:db8::/32", "2002::/16", "2620:4f:8000::/48", "3fff::/20")
var globalIPv6 = netip.MustParsePrefix("2000::/3")

func prefixes(values ...string) []netip.Prefix {
	result := make([]netip.Prefix, len(values))
	for i, value := range values {
		result[i] = netip.MustParsePrefix(value)
	}
	return result
}

func publicAddress(ip netip.Addr) bool {
	if ip.Zone() != "" {
		return false
	}
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	ranges := reservedIPv4
	if ip.Is6() {
		if !globalIPv6.Contains(ip) {
			return false
		}
		ranges = reservedIPv6
	}
	for _, prefix := range ranges {
		if prefix.Contains(ip) {
			return false
		}
	}
	return true
}

func resolveDestination(ctx context.Context, dns resolver, host string) (netip.Addr, *failure) {
	// Query an absolute DNS name so the resolver cannot append a local search suffix.
	addresses, err := dns.LookupNetIP(ctx, "ip", host+".")
	if err != nil || len(addresses) == 0 || len(addresses) > 64 {
		return netip.Addr{}, fail(502, "network_error", "Could not resolve the destination.")
	}
	var chosen netip.Addr
	for _, ip := range addresses {
		if !publicAddress(ip) {
			return netip.Addr{}, blockedDestination()
		}
		ip = ip.Unmap()
		// Prefer IPv4 when present to support hosts without dual-stack egress.
		if !chosen.IsValid() || (chosen.Is6() && ip.Is4()) {
			chosen = ip
		}
	}
	return chosen, nil
}

func blockedDestination() *failure {
	return fail(403, "destination_blocked", "Destination is not permitted by the public beta allowlist or network policy.")
}
