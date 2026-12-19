# Webhook API reference

## Generate and send a webhook request

Milestone 2 provides endpoint creation and management. Milestone 3 adds the public receiver at the returned `/webhooks/{id}` path. The examples below use Git Bash and `jq`:

```bash
created=$(curl -fsS -X POST http://localhost:8080/api/endpoints)
endpoint_id=$(printf '%s' "$created" | jq -r '.endpoint.id')
management_token=$(printf '%s' "$created" | jq -r '.management_token')
curl -fsS -H "Authorization: Bearer $management_token" \
	"http://localhost:8080/api/endpoints/$endpoint_id" | jq .

curl -i -X PUT --data-binary 'plain text, not JSON' \
	-H 'Content-Type: text/plain' \
	"http://localhost:8080/webhooks/$endpoint_id?source=manual&source=git-bash"
```

The management token is disclosed only in the creation response. Keep it private and do not save it in source control or logs.

Endpoint creation is limited to 5 requests per verified client per minute by default. Configure `CHROMASTONE_ENDPOINT_CREATE_LIMIT` and `CHROMASTONE_ENDPOINT_CREATE_WINDOW` (Go duration syntax, such as `2m`) to change the limit. The server uses the transport address by default and consults `X-Forwarded-For` only through [explicit proxy trust](ARCHITECTURE.md#production-boundary).

A shared ceiling of 300 creations per hour also applies. See the [production boundary](ARCHITECTURE.md#production-boundary) for current webhook intake and history admission limits. Rate limiting is per process and is not distributed abuse protection. The limiter tracks at most 10,000 peers; while full, previously unseen peers receive `429` until an existing window expires. Endpoint revocation and registry-cleanup optimization remain future work.

The receiver accepts bodies up to 256 KiB and returns `202 Accepted` with a request ID. `Authorization`, `Proxy-Authorization`, `Cookie`, and `Set-Cookie` headers are redacted before capture. Captured bodies, custom headers, and query parameters can still contain sensitive information. The server exposes them to the endpoint's management token through the detail API and never logs captured payloads or management credentials.

## Read request history

Using the endpoint and management token from the example above, send a binary request and retrieve it in Git Bash:

```bash
base=http://localhost:8080
history="$base/api/endpoints/$endpoint_id/requests"
request_id=$(printf '\000\377\200\012' |
  curl -fsS -H 'Content-Type: application/octet-stream' --data-binary @- "$base/webhooks/$endpoint_id" |
  jq -r '.request_id')
curl -fsS -H "Authorization: Bearer $management_token" "$history?limit=10&offset=0" | jq .
curl -fsS -H "Authorization: Bearer $management_token" "$history/$request_id" |
  jq -r '.raw_body' | base64 -d | od -An -tx1
```

The decoded bytes should be `00 ff 80 0a`. Both history routes require `Authorization: Bearer <management_token>` and return `Cache-Control: no-store`. The list returns a `requests` array of newest-first summaries with `id`, `method`, `received_at`, and `body_size_bytes`. Set `limit` from 1 to 50 (default 20) and `offset` from 0 to 50 (default 0). Use `next_offset` if present to advance. Live captures or eviction can shift results between pages.

The detail route returns the capture, including headers, query parameters, and `raw_body` as a standard Base64 JSON string. An empty body is encoded as `""`. An unknown, evicted, or other endpoint's request ID returns `404`. An expired endpoint returns `410` when a valid token is presented while its registry entry still exists, and `404` after the entry is removed.

The server retains up to 50 captures per endpoint under a shared retained-data budget of 32 MiB. Set `CHROMASTONE_HISTORY_MAX_BYTES` to a positive integer number of bytes to change it. The server evicts the oldest receipts to enforce both limits. A record that exceeds the whole budget returns `503`. An out-of-order receipt can be accepted and immediately fall outside the retained window. Expired endpoints lose access immediately, with stored data reclaimed on a once-per-minute sweep. Restarting the server clears history.

## Stream live webhook events

Using the endpoint and token created above, open the stream in Git Bash:

```bash
curl -fsS -N -H "Authorization: Bearer $management_token" \
  "http://localhost:8080/api/endpoints/$endpoint_id/events"
```

Send a webhook to that endpoint from another terminal using its ID. The public webhook receiver requires only the endpoint ID:

```bash
curl -fsS --data-binary 'hello SSE' "http://localhost:8080/webhooks/<endpoint_id>"
```

The stream emits `event: request` with the same JSON summary as the history list after a capture is retained. A heartbeat comment arrives every 15 seconds. Each endpoint can have up to eight streams, with 256 streams per process and 16 queued events per stream. The API returns `429` with `Retry-After` when all applicable slots are occupied. A stream closes on client disconnect, endpoint expiration, server shutdown, or when its queue fills.

Live events are best-effort. The dashboard opens a fetch-based stream with the bearer header, reconnects with backoff, and refreshes history after each connection. It combines the retained snapshot with events received during that fetch and deduplicates by request ID. The stream provides no replay, so requests can be recovered only while the backend retains them. Credentials stay out of URLs.
