# Architecture

## Current foundation

The backend is a Go modular monolith using the standard `net/http` server and router. The executable is in `backend/cmd/server`; HTTP route handling begins in `backend/internal/api`. The health route is deliberately small and has no database, cache, or other service dependencies.

## Webhook endpoint generation

`backend/internal/webhook` owns the endpoint model and a bounded in-memory registry. Endpoint IDs are generated from 16 cryptographically random bytes; each endpoint also receives an independent 32-byte management token. Only a SHA-256 hash of the token is retained, and authorization compares fixed-size hashes in constant time. The token is returned only during `POST /api/endpoints`; management reads use `Authorization: Bearer …`.

Endpoints expire after 24 hours. The registry caps active entries at 10,000 and removes expired entries when creating endpoints or when an expired endpoint is accessed. A full registry returns `503 Service Unavailable`. The public receiver at `/webhooks/{id}` validates an endpoint without requiring its management token. Registry state and token hashes are process-local and are lost on restart.

## HTTP request capture

The webhook receiver accepts HTTP methods without a method allowlist, validates that the endpoint is active, and reads at most 256 KiB via `http.MaxBytesReader`. It builds a `webhook.CapturedRequest` with a random 128-bit request ID, endpoint ID, method, copied headers, parsed query parameters, exact raw body bytes, and UTC received time. `Authorization`, `Proxy-Authorization`, `Cookie`, and `Set-Cookie` header values are redacted before the sink receives the record. An expired endpoint returns `410` while its entry is still in the registry. Once cleanup removes it, requests return `404`, as they do for unknown endpoints. Oversized bodies return `413`, accepted records return `202`, and sink failures return a generic `503`. The response includes only the generated request ID and received time.

Parsing is separated from retention via the `webhook.CaptureSink` interface. The production server uses an in-memory `webhook.HistoryStore`. The public receiver's response contains only the request ID and receive time. Captured bodies, custom headers, and query parameters can contain secrets and are accessible in the authenticated detail response. The service never logs captured payloads or management credentials.

Endpoint creation uses a mutex-protected fixed-window limiter keyed by the verified client address from the production boundary. Defaults are 5 creations per minute and at most 10,000 tracked peers. Configure the limit and window with `CHROMASTONE_ENDPOINT_CREATE_LIMIT` and `CHROMASTONE_ENDPOINT_CREATE_WINDOW`. A full table rejects untracked peers with `429` and `Retry-After`; expired windows are reclaimed when the table reaches capacity.

Listen address precedence is `CHROMASTONE_ADDR`, then `PORT`, then `:8080`. The server sets read-header, read, write, and idle timeouts and handles interrupt/termination signals with a bounded graceful-shutdown period. Logs use `log/slog`'s JSON handler for structured output.

## Request history

The store keeps at most 50 records per endpoint and applies a shared 32 MiB retained-data budget by default. `CHROMASTONE_HISTORY_MAX_BYTES` overrides the budget in bytes and must be a positive integer. The budget charges body bytes, header and query keys and values, ID and method lengths, and fixed estimates for record and index metadata. It bounds retained data rather than total process memory, which also includes in-flight requests and response encoding.

A mutex protects the store's indexes and accounting. Each endpoint keeps a bounded newest-first slice for pagination and detail lookup. A min-heap orders global eviction by receive time, with capture order breaking ties. Endpoint-scoped and global eviction remove the oldest eligible record and clear its index references. Capture rechecks the endpoint's lifetime before storing. A server-owned minute ticker releases expired history even when an endpoint receives no traffic. The sweep follows the endpoint's absolute expiry and leaves registry status handling intact.

The list and detail handlers authorize with the existing management token before reading the endpoint's records. Unknown or evicted request IDs return `404`, including IDs that belong to a different endpoint. History responses use `Cache-Control: no-store`. List responses contain summaries only. Detail responses encode `raw_body` as standard Base64 in JSON for lossless binary retrieval. Both endpoints and their history are process-local and are lost on restart.

## Live webhook events

`GET /api/endpoints/{id}/events` checks the management bearer token before subscribing. It sends `text/event-stream` with `Cache-Control: no-store`, flushes each frame, and sends a heartbeat comment every 15 seconds. The payload is the same summary as the history list. The store publishes after a capture enters both retention indexes, so rejected captures and deliveries outside the retained window emit no event.

The process-local broadcaster keys subscriber groups by endpoint identity and lifetime. It caps streams at eight per endpoint and 256 per process. It tries each 16-entry channel without waiting for the listener, signals a slow stream to exit when its queue fills, and retains that connection's slot until the handler exits. The handler also exits on request context cancellation or endpoint expiry. Shutdown closes the broadcaster before draining the HTTP server, preventing new subscriptions during the drain.

Streaming is best-effort without replay. The dashboard uses fetch-based SSE to send the bearer header, reopen the stream after a disconnect, and reconcile retained history by request ID.

## Frontend foundation

The `frontend/` app uses React, strict TypeScript, Vite, Tailwind CSS, and Lucide. The landing and workspace use fragment URLs, so direct workspace links and browser navigation work on a static host without deep-route rewrites. The workspace shares its navigation and layout across the tool pages. The [UI design notes](UI_REVAMP.md) describe the shared visual system, static-first motion, and isolated landing-page sample inspector.

The client validates Go response shapes at runtime, including endpoint identity, matching public receiver paths, request IDs, pagination metadata, Base64 bodies, and SSE summaries. Credentials stay in workspace React state. The dashboard masks the token by default and explicitly reveals or copies it at the user's request. Vite proxies same-origin `/health`, `/api`, and `/webhooks/` requests to Go in development.

The dashboard fetches one bounded snapshot of up to 50 retained summaries when a stream opens and pages that snapshot locally in tens. This avoids server offset drift while live captures arrive. It combines the snapshot with buffered live events, deduplicates by request ID, and replaces older local history. If an individual stream stalls, it reconnects with bounded exponential backoff and respects `Retry-After`. History remains available when a stream cannot connect. Endpoint changes, navigation, and expiry cancel the active stream. The Go retention budget and best-effort delivery still determine what history can be recovered.

The inspector renders captured headers, queries, and bodies as text. It formats JSON by reflowing whitespace without changing integer values or duplicate keys. The raw view and copy action preserve the original text or original Base64 for binary bodies. The frontend workflow runs lint, strict type checking, client tests, the production build, and Playwright dashboard regressions.

## JSON Studio

JSON Studio has no API or persistence layer. It passes bounded editor text to a same-origin Web Worker for validation, formatting, minification, and structural diffing. The parser tracks source spans and uses the original number and string tokens in formatted output. It decodes strings for comparisons and groups object keys by decoded name and occurrence. Array items align by index and numbers compare by spelling. The UI uses native textareas and a bounded React text highlight layer. Inputs, recursion, value count, formatted output, and diff rows all have caps so large inputs remain manageable. Production CSP permits the same-origin worker.

## JWT Debugger

The debugger reads bounded compact JWTs as strict, unpadded Base64URL and UTF-8. It reuses JSON Studio's parser, formatter, and text output so decoded JSON retains source numeric spelling. It rejects duplicate top-level JOSE header and claim names to avoid ambiguous interpretation. Standard claim checks cover types and clock-relative status. Dates use browser milliseconds for display, and expiration comparisons use the original decimal NumericDate so values close to the clock boundary keep their order.

The optional HMAC check uses Web Crypto on the original encoded header and payload. Verification requires the explicitly chosen algorithm to match the protected header. It rejects `alg:none`, unsupported algorithms, and unsupported signing extensions. The only key material is the user-entered UTF-8 secret. The tool does not retrieve remote keys, store inputs, or act as an authentication or claim-policy validator. [JWT claims](https://www.rfc-editor.org/rfc/rfc7519.html) · [JWT best practices](https://www.rfc-editor.org/rfc/rfc8725.html)

## Encoding Toolkit

Encoding Toolkit runs conversions in a same-origin worker and uses native browser APIs for Base64, URL components, UTF-8, and SHA-2. The UI and worker enforce a 256 KiB UTF-8 input cap. The largest conversion expansion is percent encoding at three output bytes per input byte. Editing during processing terminates the outstanding worker so stale results cannot replace current input. The tool terminates its worker when the user leaves and keeps text in page memory. It has no API or persistent storage.

## Regex Playground

The playground sends bounded pattern, flags, test text, and replacement to a dedicated same-origin worker per run. The page owns a one-second deadline and terminates the worker after a result, timeout, input edit, cancellation, or navigation. The active worker's identity gates result delivery. The page never constructs a regular expression from user input. Text stays in page memory, and highlighting renders text slices as React children.

The worker keeps native match offsets, advances the regex cursor after empty global matches, and stops after confirming that there are more than 1,000 matches. It caps capture data before posting results. Replacement strings are expanded using JavaScript's string replacement tokens and a bounded accumulator. This allows rejecting excessive output before allocating the full preview.

## Cron Builder

Cron Builder parses at most 256 characters for field validation and descriptions. It runs time previews in a dedicated same-origin worker with a two-second deadline. The page cancels the worker on input or timezone changes and navigation, and accepts messages only from the active worker. The tool has no network or storage layer.

UTC previews step over calendar days and combine selected hours and minutes only on matching dates. Browser-local previews skip UTC days whose possible local calendar dates cannot match, then check real minute instants on the remaining days. This avoids constructing a local time that may be ambiguous or absent during a clock change. Preview ends at ten results or 18,300 days.

## Secure API Runner

Phase 2 guards Hosted execution and read-only usage with the existing session middleware. PostgreSQL tracks UTC account and global attempts and nonrefundable payload reservations. A single serving process enforces concurrent slots. See [Hosted Mode lifecycle and limits](decisions/0005-hosted-runner-quotas.md).

Optional account handling lives in `backend/internal/auth`. Its same-origin routes manage GitHub OAuth and opaque PostgreSQL-backed sessions. The account provider is shared across the landing and workspace views. The auth flag is independent of the runner flags and the session guard is available for future account-based endpoints. With auth disabled, the server opens no database pool. See the [authentication ADR](decisions/0004-github-authentication.md).

The runner is a Go standard-library service under `backend/internal/runner`. Its handler validates and admits a bounded JSON request, then resolves an exact allowlisted DNS hostname and pins one validated public IP for one outbound HTTP transfer. The service returns upstream status, headers, and a bounded UTF-8 text preview inside a new JSON response. It keeps no request content after processing. The shared `api` boundary supplies the client identity from the existing trusted-proxy policy. The [architecture decision record](decisions/0002-secure-api-runner.md) describes the contract, threat model, controls, limits, and release gates.

Browser Mode is available by default and shares the composer, response inspector, cURL exporter, and in-memory history with Hosted Mode. The mode chooses its transport explicitly. The dedicated Browser Mode worker performs Fetch with CORS, omitted credentials, no referrer, and redirects disabled. Terminating the worker on cancellation or the 15-second deadline aborts browser work. The response stream is captured incrementally up to 1 MiB, and only Fetch-visible headers are displayed. Browser restrictions remain authoritative for mixed content and local-network access. Some requests can reach the destination even if Fetch cannot expose the response.

Go supplies `connect-src https: http:` only on the hashed `runner-direct.worker-*.js` script response so the worker can reach user-selected HTTP(S) destinations. The document keeps its existing policy and Umami connection allowance. Script, frame, worker, and SQL WASM policies stay in place. The worker reads response bodies as data and executes no returned content.

The non-cacheable status endpoint controls Hosted Mode independently of Browser Mode. Hosted Mode remains default-off and retains the existing admission controls, allowlist, and TLS verification. The fixed `api_runner_open` event counts opening the available tool with either transport. Switching modes and sending requests emit no event.

## SQL Playground

The registry gates SQL Playground at build time. When available, the workspace lazily imports the view and creates a dedicated module worker. The worker loads the local SQLite WASM asset, owns one active in-memory connection, and receives typed initialization, query, schema, preview, import, export, and reset commands. The main thread owns the watchdog, terminates the worker on cancellation or navigation, and renders bounded results as text. [Browser-local SQLite decision record](decisions/0003-browser-local-sqlite.md)

The Go static handler grants `wasm-unsafe-eval` on the hashed SQL worker JavaScript response only. The root document, privacy page, APIs, other workers, and WASM asset retain the existing script policy. The analytics sender uses the fixed `sql_open` event only for an available tool, with the same origin checks and privacy controls as other tool-open events.

## Production boundary

### Usage analytics

The landing page and hash-routed workspace share the root HTML document. Chromastone uses its own bundled sender for landing views and tool opens. The root document's CSP allows connections to the exact Umami Cloud collection path, `https://gateway.umami.is/api/send`. The document's script policy remains self-only, and the privacy page keeps its self-only connection policy. Umami serves its hosted tracker from `cloud.umami.is`; Chromastone calls the documented collection API directly. [Umami collection API](https://docs.umami.is/docs/api/sending-stats)

The sender runs only in the production build on the exact public origin. It constructs each request from the public website ID, fixed hostname and home URL, and an optional allowlisted tool event name. It omits credentials and the HTTP referrer, refuses redirects, and skips requests when Do Not Track, Global Privacy Control, or the local `umami.disabled` flag is set. It counts at most one landing view per document and counts a tool again when a visitor returns to it from another view. Requests are best effort. Blockers and network failures can reduce counts.

Direct browser requests keep the collector visible to content blockers and let Umami estimate visitors without a Chromastone-generated identifier or proxy. Umami processes the source IP and User-Agent to derive a rotating identifier and approximate location. Raw IP addresses can still appear in its operational logs. [Umami metric definitions](https://docs.umami.is/docs/metric-definitions) · [Umami privacy policy](https://umami.is/privacy)

### Verify analytics after deployment

1. Open the [production site](https://chromastone-production.up.railway.app/) in a fresh browser tab with DevTools Network open. Use a test browser without privacy signals or a blocker for this check. Filter for `gateway.umami.is/api/send`. Confirm that the landing load makes one successful POST and that navigating across the workspace makes one successful POST for each tool you open.
2. Use synthetic data in tools and add a synthetic query string to the landing URL. Inspect each POST's Payload and Headers panels. Expect the public website ID, hostname, fixed home URL, and a fixed event name for tool opens. Check for absent cookies, referrer, query strings, fragments, and tool data. Return to the landing view within the same document and confirm the pageview is counted once.
3. In Umami, select the Chromastone website and check Realtime or a date range covering the run. Look for the landing view, estimated visitors, and `webhook_open`, `json_open`, `jwt_open`, `encoding_open`, `regex_open`, and `cron_open` under Events. `sql_open` and `api_runner_open` are emitted only when their respective tool is enabled. Keep replay, heatmap, and error collection off.
4. Repeat with a content blocker or Global Privacy Control enabled. Confirm that tool functionality remains available. The privacy page and localhost do not send analytics.

### Deployment and request handling

The frontend build produces separate HTML for `/` and `/privacy`, with route-specific titles and metadata and a shared React entrypoint. Go maps those exact paths and `/robots.txt`, and serves public build assets under `/assets/`. All tool routes continue to use URL fragments. The inspector opens privacy guidance in a new tab so reading it preserves in-memory endpoint credentials in the original workspace.

Endpoint creation keeps its configurable per-client quota (default five per minute) and shares a process-wide fixed window of 300 admissions per hour. This supports normal short bursts and leaves headroom below the 10,000-entry registry over an endpoint's 24-hour lifetime, even across window boundaries. Fixed windows can burst near a reset and process restart resets quota state.

Authenticated history list and detail requests share a quota of 120 per minute per endpoint, 1,200 per minute per process, and 16 concurrent reads per process. Per-endpoint quota leaves room for detail navigation and reconnect snapshots without pooling unrelated users behind the same network address. The service quota bounds sustained response work, and 16 slots limit simultaneous response allocations and slow writes. At the current payload limit, 16 maximum raw bodies total 4 MiB before clones, encoding and metadata. Slots are released when handlers return. Admission takes place after authorization and before storage reads or JSON encoding. A rejected read returns `429`, `Retry-After`, and `Cache-Control: no-store`. History limits exclude SSE, metadata and webhook ingestion.

Global counters use one key each. The history table is capped at 10,000 endpoint IDs and stores no credentials. Activity sweeps expired windows once per interval, and capacity pressure triggers reclamation before rejecting new keys. Idle tables remain bounded without background timers.

The multi-stage image contains only the static Go binary and compiled frontend, running as UID/GID 65532. With `CHROMASTONE_STATIC_DIR` set, Go serves the hash-routed HTML entrypoint and compiled assets. Missing files return 404 and reserved API, webhook, health, and events routes keep their existing behavior. The server applies a CSP with same-origin scripts and a narrow analytics connection allowance, no-referrer, nosniff, frame denial, and restricted browser permissions. The edge terminates HTTPS and is responsible for HSTS. The application emits lifecycle logs and does not record HTTP request bodies, query strings, or management headers.

The default client identity is the transport peer. An explicit comma-separated `CHROMASTONE_TRUSTED_PROXY_CIDRS` permits `X-Forwarded-For` only from trusted peers. The server walks from the right, skips trusted hops, and uses the first untrusted IP. Missing, invalid, or entirely trusted chains fall back to the transport peer. An edge must overwrite forwarded identity or append the verified address. Keep direct traffic away from a proxied origin, use narrow ranges, and avoid logging sensitive URLs or headers at the edge.

Webhook admission caps intake at 120 requests per minute per client, 1,200 per minute per process and 64 active captures. The client table is bounded at 10,000 peers. Intake returns a non-cacheable 429 and `Retry-After` before reading a limited body. The server also sets a 32 KiB `MaxHeaderBytes` configuration and preserves the receiver's 256 KiB body cap and network timeouts. SSE keeps the existing 8-per-endpoint and 256-per-process quotas, bounded queues, 15-second heartbeats, five-second frame writes, and cancellation on disconnect, expiry, or shutdown. The reverse proxy must preserve streaming and allow the heartbeat through without buffering.

Registry, history, intake budgets, and subscriptions are in process memory. A restart or replacement loses endpoint identity and captures. Use a single instance until state and broadcasting are shared. The limits protect application work and do not bound all open TCP connections or total process memory. Configure platform resource limits and edge connection and abuse controls before public exposure.

## Decisions and trade-offs

- **Standard library HTTP stack:** avoids framework dependencies and keeps the initial service easy to understand. More routing machinery can be added only if actual requirements justify it.
- **Separate handler package:** makes HTTP behavior testable with `httptest` without starting a network listener.
- **Explicit server timeouts:** normal responses keep the server's 30-second write timeout. The authenticated SSE handler uses `http.ResponseController` to replace that absolute deadline with a five-second write-and-flush deadline per frame, capped at endpoint expiry. Idle periods between frames have no write deadline. A short deadline bounds final response framing when the handler exits.
- **Canonical module path:** `github.com/halwaii/chromastone/backend` matches the public repository and supports external imports.
- **Bounded in-memory registry:** avoids adding persistence before requirements are known; capacity bounds memory, expiry cleanup reclaims stale entries, and restart loss is accepted for this milestone.
- **Separate endpoint ID and management token:** IDs identify webhook paths but do not grant management access. High-entropy tokens are returned once and stored only as hashes.
- **Bounded local rate limits:** verify client identity at the server boundary. Capped tables and fixed windows keep the application limits simple and process-local.
- **Deferred lifecycle and cleanup improvements:** endpoint revocation is not yet available. Registry expiry cleanup scans the bounded endpoint map while holding the write lock; replace this with an indexed or periodic strategy only if measured contention justifies the added complexity.
- **Capture/storage boundary:** HTTP handles parsing and input enforcement. The sink owns bounded retention and lifecycle cleanup, leaving handlers independent of the storage implementation.

See [decisions/0001-backend-foundation.md](decisions/0001-backend-foundation.md) for the initial decision record.
