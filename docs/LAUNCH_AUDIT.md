# Chromastone launch-readiness audit

This audit records the state immediately after PR #13. Later releases and outstanding production checks are tracked in [Progress](PROGRESS.md).

## Release and verification

PR #13 was squash-merged at `0fd563852a99a1ec3243d3d5bf5993b13199485d`. All six PR checks and all three checks on merged `main` passed. At audit time, local `main` was clean and up to date, and the feature branch was absent locally and remotely. GitHub recorded a successful Railway deployment for this commit. [PR #13](https://github.com/halwaii/chromastone/pull/13)

**Verified locally.** All 13 production-mode Chromium tests passed. The landing page, workspace navigation, and all six tools loaded, and their audited views showed no horizontal overflow or automated accessibility violations at 320, 390, and 1440 px. Existing coverage exercised Webhook Inspector capture, history, live updates, reconnection, and expired or invalid states, along with the five browser-local utilities. The API Runner is labeled Coming Soon.

**Unavailable.** The public hostname and Railway dashboard settings were unavailable. Live HTTPS, ingress identity, SSE behavior, runtime settings, observed resource usage, and billing safeguards remain unverified. A successful deployment record establishes the deploy status.

## Critical launch blockers

1. **Verify client identity through Railway.** The app uses the socket peer unless it matches `CHROMASTONE_TRUSTED_PROXY_CIDRS`, then walks `X-Forwarded-For` from the trusted end of the chain. If Railway presents a shared peer, unrelated users may share a rate-limit bucket. Verify distinct client identities from two networks and confirm that caller-supplied forwarding headers cannot change the result. Keep forwarding headers untrusted until the ingress boundary is verified. Railway provides no stable proxy CIDR contract, and private traffic bypasses its public edge. [Ingress code](https://github.com/halwaii/chromastone/blob/0fd5638/backend/internal/api/production.go#L44) · [Railway ingress guidance](https://station.railway.com/questions/railway-http-ingress-and-trusted-client-a25955eb)
2. **Bound public abuse before promotion.** Endpoint creation allows five requests per minute per client and caps the registry at 10,000 entries. There is no service-wide creation rate limit. Authenticated history reads lack an application-level rate or concurrency cap, so sustained reads could drive CPU and egress. Add bounded controls or verify equivalent edge protection.

## Verified security and resource controls

- Webhook intake allows 120 requests/minute per client and 1,200/minute per process, with at most 64 in flight. The server configures a 32 KiB header limit, and webhook bodies are capped at 256 KiB.
- History defaults to a 32 MiB retained-data budget and 50 captures per endpoint. Endpoints expire after 24 hours. Expired captures become inaccessible and periodic cleanup releases them. Eviction, expiry, restart, and redeploy can remove history earlier than a user expects.
- SSE requires an authorization header and uses bounded queues, eight streams per endpoint, 256 per process, 15-second heartbeats, and five-second frame write deadlines. The browser reconnects and resynchronizes retained history. The Railway proxy path remains untested. [Railway network limits](https://docs.railway.com/networking/public-networking/specs-and-limits)
- Management tokens are hashed server-side and masked in the UI. Authenticated responses use `no-store`. Capture redacts Authorization, Proxy-Authorization, Cookie, and Set-Cookie. Custom headers, query parameters, and bodies can still contain secrets. Captured values render as text. App logging covers lifecycle events, and Railway HTTP logs can separately include paths and source IPs. [Railway logs](https://docs.railway.com/observability/logs)

## High-priority improvements

- **Privacy and retention.** Add a short notice before endpoint creation and link it from the landing page. Explain that anyone with the webhook URL can send requests, captures may contain secrets, and **Forget locally** leaves the server endpoint active. Explain eviction, expiry, restart, and how to keep the token for reconnection. The inspector already warns about retention and token loss, and local production has no `/privacy` page.
- **First-run usability.** Offer a dummy webhook example and clarify recovery after expiry or restart. Tighten landing copy around the six available tools and the Coming Soon API Runner. Existing local navigation and layout checks passed.
- **Launch metadata.** The HTML includes a title and description, and tools update the page title in the browser. Add a favicon, canonical landing URL, and Open Graph metadata once the public hostname is confirmed. Local production returned `404` for `/robots.txt`, `/sitemap.xml`, and `/favicon.ico`. Add a simple robots policy with the public landing page crawlable. Workspace routes use URL fragments. [Open Graph](https://ogp.me/) · [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview)

## Recommended minimal scope and optional work

Limit the next approved change to ingress verification or hardening, bounded abuse controls, a short privacy and retention page, first-run copy, and launch metadata. Defer a sitemap until there are multiple indexable URLs, along with individual tool SEO routes and an analytics service.

Use Railway’s aggregate operational metrics at launch. If product analytics is needed later, count only aggregate landing views and allowlisted tool opens. Exclude cookies, identifiers, raw URLs and query strings, tool inputs, webhook payloads, tokens, and secrets. Disclose the collection before enabling it.

## Manual Railway configuration

- Confirm the public HTTPS hostname, Docker deployment, injected `PORT`, and `/health` deployment check. Keep one replica with app sleep off to preserve process-local state during normal operation. Plan for endpoint and history loss on restart or redeploy. [Railway health checks](https://docs.railway.com/deployments/healthchecks)
- Verify the public ingress trust boundary, including private or alternate routes, before configuring trusted proxy CIDRs. Verify SSE streaming through the actual edge.
- Review log access and retention, including which HTTP request fields are retained. Set a usage alert and an approved hard cap. Size replica CPU and memory limits from measured usage. A hard cap can take workloads offline. [Railway cost controls](https://docs.railway.com/pricing/cost-control)

## Estimated infrastructure risks

The retained-history budget excludes transient upload copies, response encoding, and other process memory. Sustained uploads, long-lived SSE connections, and repeated history downloads can increase resource usage. As an illustration, 0.125 GB average RAM, 0.05 average vCPU, and 10 GB monthly egress total **$2.75/month in metered usage** before plan pricing. The workload and bill were unavailable, so this is an example rather than a forecast. [Railway pricing](https://docs.railway.com/pricing)

## Final production verification checklist

- [ ] Check HTTPS, security headers, `/health`, assets, share previews, and all six tools on the public hostname.
- [ ] With synthetic data, verify endpoint creation, capture, redaction, token isolation, expiry, and expected `413` and `429` responses.
- [ ] Verify client rate-limit separation from two networks and forwarding-header handling at the real ingress.
- [ ] Verify SSE heartbeats and retained-history recovery after reconnecting across Railway’s documented 15-minute request limit. Confirm expected state loss after an approved redeploy. [Railway network limits](https://docs.railway.com/networking/public-networking/specs-and-limits)
- [ ] Confirm production alerts, billing caps, replica limits, and log access before promotion.
