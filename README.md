# chromastone

A developer toolkit for building, testing, and debugging backend systems. This repository is being built incrementally; see [docs/ROADMAP.md](docs/ROADMAP.md) for the planned milestones and [docs/PROGRESS.md](docs/PROGRESS.md) for current status.

[Open the live Chromastone website](https://chromastone-production.up.railway.app/).

## Run the backend

Requires Go 1.22 or later.

From the `backend/` directory, run:

```powershell
go run ./cmd/server
```

The server listens on `:8080` by default. Set `CHROMASTONE_ADDR` to override the listen address, for example `:9090`.

Check its health endpoint:

```powershell
Invoke-RestMethod http://localhost:8080/health
```

Expected response: `status: ok`.

## Run the production container

From the repository root, build the frontend and backend into one image and run it locally:

```sh
docker build -t chromastone:local .
docker run --rm --read-only -p 127.0.0.1:8080:8080 chromastone:local
```

Open `http://127.0.0.1:8080`. Go serves the compiled workspace, API, webhook receiver, and SSE from the same origin. The container runs as an unprivileged user. `CHROMASTONE_ADDR` takes precedence over the hosting platform's numeric `PORT`, then the server falls back to `:8080`. For a different container port, set `-e PORT=8182` and map the container port accordingly.

Without Docker, run `npm ci` and `npm run build` in `frontend/`, then run Go from `backend/` with `CHROMASTONE_STATIC_DIR` set to `../frontend/dist`. The regular Vite workflow below still works.

Production hosting needs HTTPS termination at an edge that preserves streaming and disables buffering on the SSE route. Use a read timeout longer than the 15-second heartbeat. Only set `CHROMASTONE_TRUSTED_PROXY_CIDRS` to explicit CIDRs for proxies you control. That edge must overwrite `X-Forwarded-For` or append its verified client address, and the origin should accept traffic only from the edge. Keep request headers, URLs with query strings, credentials, and payloads out of proxy logs. See [architecture and remaining limits](docs/ARCHITECTURE.md#production-boundary).

## Hosted Runner beta review

For release gates, pricing assumptions and the manual operator checklist, see the [security audit](docs/HOSTED_BETA_SECURITY_AUDIT.md) and [Render readiness review](docs/HOSTED_BETA_RENDER_READINESS.md).

Hosted Mode is off by default and requires enabled GitHub authentication, PostgreSQL migrations, an explicit internal-account allowlist, and the existing exact destination allowlist. Browser Mode remains anonymous. For local testing, quota configuration, and deployment prerequisites, see [the Hosted Runner ADR](docs/decisions/0005-hosted-runner-quotas.md).

## Run the frontend

The UI uses a shared slate-and-lavender workbench design with bundled Space Grotesk and DM Sans fonts. The landing page includes the animated black cat logo with pause and reduced-motion support, a selectable sample webhook inspector, and a searchable tool directory. See [UI design decisions and research](docs/UI_REVAMP.md) for the visual system, accessibility, and motion choices.

Keep the Go server running in its own terminal. In a second terminal, use Node.js 24 and npm from the repository root:

```sh
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173` and choose **Open Workspace**. Use **Create endpoint** or **Connect existing** with an endpoint ID and management token. Copy the webhook URL, send a request to it, and select the captured request to inspect its body, headers, or query parameters. Choose a tool in the workspace sidebar. Use **Open sidebar** at the top left to open it on a phone or restore it on desktop. The Webhook Inspector and API Runner headers show the Go health check. Use **Check backend connection** if you start or restart Go after opening the workspace.

Open **Send an example request** beneath the generated webhook URL for a synthetic first capture. Save the endpoint ID and token securely if you need to reconnect. **Forget locally** removes the connection from the workspace. The running server endpoint remains active. The public `/privacy` page explains browser-local processing, webhook retention, management tokens, and hosting logs.

The Vite development server proxies `/health`, `/api`, and `/webhooks/` to `http://127.0.0.1:8080`. Set `CHROMASTONE_PROXY_TARGET` to a different backend origin if you changed `CHROMASTONE_ADDR`. A webhook URL copied from a local Vite server is reachable only from machines that can reach that server.

The inspector keeps endpoint credentials in workspace memory until you reload or leave the workspace. The token is masked by default. Use **Reveal token** or **Copy token** and save it in a secure place if you need to reconnect. **Forget locally** removes the connection without revoking the endpoint. Request details display valid JSON in a formatted view with a raw toggle. **Copy body** copies the original text, or Base64 for binary data.

### JSON Studio

Open **JSON Studio** in the workspace. Paste JSON, import a UTF-8 file, or load the example. Choose **Format**, **Minify**, or **Validate**. The formatted or minified result can be copied or downloaded as `chromastone.json`. Use **Compare** to inspect structural changes between two inputs. The workspace displays input and output sizes in UTF-8 bytes.

JSON Studio processes data in a local browser worker and keeps the editor in memory. It works with the backend stopped. Formatting preserves numeric spelling and precision. Comparison ignores object key order and compares duplicate keys by occurrence. Arrays are compared by index, strings by their decoded value, and numbers by their original spelling, so `1` and `1.0` differ.

Each input can be up to 256 KiB, with at most 128 levels of nesting and 30,000 values. Formatting stops if the output exceeds 524,288 UTF-16 code units. Large editors display plain text to keep typing responsive. Comparison shows up to 300 changed paths, with shortened previews for large values.

### JWT Debugger

Open **JWT Debugger** in the workspace. Paste a compact three-segment JWT or load the dummy example, then inspect the syntax-highlighted header, payload, and standard claims. Temporal claims show UTC timestamps and relative status according to the browser clock. The decoded JSON preserves the original numeric tokens, including large integers.

For optional signature verification, explicitly select **HS256**, **HS384**, or **HS512**, enter the shared UTF-8 secret, and choose **Verify signature**. Web Crypto needs a secure context such as HTTPS or localhost. An unsecured token can be decoded for inspection, but `alg:none` is rejected for verification. A signature match establishes that the entered secret matches the signature. Issuer, audience, permissions, time claims, and key strength still require application policy.

The debugger keeps up to 32 KiB of compact token text and 4 KiB of UTF-8 secret in page memory. It clears them when the debugger is left or the page reloads. It never contacts a token-supplied URL or sends input to Go. Copying decoded JSON is an explicit clipboard action. Encrypted JWTs and asymmetric signature verification are outside the current scope.

### Encoding Toolkit

Open **Encoding Toolkit** to convert UTF-8 text with Base64, Base64URL, URL component escapes, or hexadecimal. Choose **Encode** or **Decode**, then copy the result or select **Swap** to reverse the direction. The editor accepts up to 256 KiB, shows UTF-8 byte counts, and keeps input and output in page memory. Conversions run in a local worker and work with the backend stopped. Clipboard writes require an explicit copy action.

Base64 needs standard padding where required. Base64URL produces unpadded output and accepts correctly padded input. Both reject whitespace and require decoded bytes to be valid UTF-8. Hexadecimal accepts pairs of digits without spaces or prefixes. URL decoding treats `+` as a literal plus.

Select **SHA-256**, **SHA-384**, or **SHA-512** to generate a lowercase hexadecimal digest using Web Crypto on HTTPS or localhost. Hashes cannot be reversed. Encoding changes representation, and encryption protects data using a key.

### Regex Playground

Open **Regex Playground**, enter a pattern without surrounding slashes, select flags, and choose **Run pattern**. Inspect highlighted matches, zero-based UTF-16 positions with exclusive ends, and numbered or named capture groups. Enable **Find and replace** to preview JavaScript replacement strings such as `$&`, `$1`, `$<name>`, `$$`, and the prefix and suffix tokens. **Copy results** copies the preview in replace mode or the displayed matches as newline-separated text in find mode. [JavaScript `exec()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/exec) · [Replacement syntax](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/replace)

The playground uses the browser's JavaScript regex engine with `g`, `i`, `m`, `s`, `u`, and `y`. Without `g`, it returns at most one match. With `y`, the first match must start at position zero, and with `gy`, later matches must start at the previous match's end, advancing after an empty match. Empty matches advance by a Unicode code point with `u` and by a UTF-16 code unit otherwise. Other regex engines can interpret the same pattern differently.

The examples find common ASCII email shapes, hyphenated UUIDs, dates in YYYY-MM-DD form, and dotted IPv4 shapes. They do not establish deliverability, validate UUID version or variant bits, check calendar dates, or enforce the 0–255 IPv4 group range.

Processing stays in a browser worker with a one-second timeout. The tool accepts 4 KiB of pattern text and 64 KiB each for test text and replacement, measured in UTF-8. It shows up to 1,000 matches, can omit capture values when their display budget is exhausted, and withholds previews for incomplete results or output above 256 KiB. Clipboard writes require an explicit copy action.

### Cron Builder

Open **Cron Builder** to edit a schedule visually, enter a five-field expression, or start from a preset. The fields are minute (0–59), hour (0–23), day of month (1–31), month (1–12), and day of week (0–7). Sunday is both 0 and 7. Month and weekday names use case-insensitive three-letter abbreviations. Use `*` for all values, commas for lists, ascending hyphenated ranges, and slash steps on wildcards or ranges. Steps start at the first value of the wildcard or range and must be positive and within the field width. Wildcards mixed into lists, wrapping ranges, macros, Quartz modifiers, seconds, and year fields are unsupported. [Unix crontab syntax](https://man7.org/linux/man-pages/man5/crontab.5.html)

When day of month and day of week are both explicit, either day field can match. When either starts with `*`, including a step such as `*/2`, both fields must match. Minute, hour, and month must always match. Real calendar dates govern month lengths and leap years.

**Preview schedule** shows up to ten executions strictly after the current time, in UTC or the browser's timezone. In local time, missing wall-clock minutes are skipped and repeated minutes are shown at both offsets. A deployed scheduler may apply its own DST policy. The preview searches 18,300 days and has a two-second worker deadline. Expressions are limited to 256 ASCII characters. Processing stays in the current browser view.

### API Runner Browser Mode

Open **API Runner** in `npm run dev` or a Go-served production build. Select **Browser Mode**, enter a URL for an API that permits your site’s origin, and send the request. Use HTTPS for production destinations. HTTP and local-network requests remain subject to the browser’s mixed-content and network permissions.

For an API you control, return `Access-Control-Allow-Origin` for the frontend origin. Handle `OPTIONS` preflights with the allowed methods and requested headers, including `Authorization` when needed. Use `Access-Control-Expose-Headers` for additional response headers. Browsers can report CORS, failed preflight, DNS, TLS, redirects, and connectivity through the same Fetch error. A blocked response can still follow a request that reached the server. Use **Export cURL** when you need a non-browser client. [CORS guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)

Browser Mode waits up to 15 seconds and allows one active request. The composer caps the body at 256 KiB, the URL at 4 KiB, and headers at 128 rows and 16 KiB. It captures up to 1 MiB of browser-decoded response data and displays elapsed browser time and captured body size. The history stores 25 sanitized summaries in workspace memory. Browser requests go directly to the API, so Railway incurs no upstream API execution cost for this mode. Frontend asset delivery and the rest of the app still use hosting resources.

**Production:** After approval and merge, rebuild and deploy from `main`. Browser Mode is enabled when `VITE_API_RUNNER_DIRECT_ENABLED` is unset or `true`. Set it to `false` and rebuild for rollback. Keep `CHROMASTONE_RUNNER_ENABLED=false` in Railway. Open API Runner and confirm **Browser Mode** is selected and **Hosted Mode** displays **Coming Soon**. Verify a request against an API you control and check that the browser never calls `/api/runner/execute`.

### API Runner Hosted Mode controlled beta

Optional GitHub sign-in is a separate, default-off feature. Existing tools keep anonymous access. To try sign-in locally, create a dedicated PostgreSQL database and GitHub OAuth App, set the variables in [the placeholder example](docs/auth.env.example), and run `go run ./cmd/server migrate-auth` from `backend/` before starting the server. The [authentication ADR](docs/decisions/0004-github-authentication.md#setup-and-operations) gives exact callback URLs, configuration, and rollback steps.

Hosted Mode appears as **Coming Soon** by default. For local testing or an owner-approved isolated beta instance, start Go from `backend/` with an exact hostname allowlist. This example authorizes the public IANA example site only.

```powershell
$env:CHROMASTONE_RUNNER_ENABLED = 'true'
$env:CHROMASTONE_RUNNER_ALLOWED_HOSTS = 'example.com'
go run ./cmd/server
```

Start the frontend as above, open **API Runner**, and select **Hosted Mode**. Choose **Load example** then **Send**. Inspect the status, response headers, and raw HTML text. To try JSON or test a webhook, add the exact hostname of a public fixture or a staging Chromastone receiver you control to the allowlist and restart Go. For a webhook, generate an endpoint on that instance, paste its webhook URL, choose `POST` and a synthetic JSON body, then check the `202` response and the capture in Webhook Inspector. Localhost webhook URLs are outside the hosted destination policy.

Headers and credentials you enter, the full destination, and the body pass through the server. Use HTTPS for sensitive requests. The workspace keeps up to 25 sanitized summaries in memory. **Export cURL** can copy a redacted POSIX command or ask for confirmation before copying the full request. Upstream HTTP errors remain inspectable responses.

To disable, set `CHROMASTONE_RUNNER_ENABLED=false` or remove it, restart the backend, and reload the workspace. The same image and frontend build work in both modes. See the [runner contract, limits, and beta release checks](docs/decisions/0002-secure-api-runner.md).

### SQL Playground

In `npm run dev`, open **SQL Playground** and run the sample sales query. The editor runs the current selection when it has one. Use **Run query**, **Ctrl+Enter**, or **Cmd+Enter**. Expand a table or view to inspect its columns or preview up to 20 rows. SQL Playground uses **SQLite SQL**. PostgreSQL and MySQL dialects are outside its scope.

Start with the fictional shop sample, create an empty database, or import a standalone `.sqlite` or `.db` file up to 10 MiB. CSV files up to 5 MiB use the first row for column names and store values as `TEXT` in a new table. The browser keeps the database and 25-query history in memory. Leaving or reloading the tool clears both. Cancel terminates the worker, discards the database and reloads the sample. Use **Download database** to retain a copy. Copy JSON or download CSV from a statement’s results. CSV export prefixes spreadsheet-sensitive text with an apostrophe.

Production builds display **Coming Soon** by default. To test a release candidate, build with `VITE_SQL_PLAYGROUND_ENABLED=true`, then serve `frontend/dist` from Go using the same-origin workflow above. On a separately approved release, pass `--build-arg VITE_SQL_PLAYGROUND_ENABLED=true` to Docker or set that build variable in Railway and rebuild. Roll back by removing the variable or setting it to `false` and rebuilding. Keep `CHROMASTONE_RUNNER_ENABLED=false` for API Runner until its separate release. [SQLite design, limits, and release checks](docs/decisions/0003-browser-local-sqlite.md)

### Frontend verification

From `frontend/`, verify the app with:

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

To run the workspace browser tests, use `npx playwright install chromium` once, then `npm run test:e2e`. The tests start isolated Go and Vite servers on ports 18082 and 15174. To test JSON Studio only, run `npm run test:e2e -- json-studio.spec.ts`.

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

Endpoint creation is limited to 5 requests per verified client per minute by default. Configure `CHROMASTONE_ENDPOINT_CREATE_LIMIT` and `CHROMASTONE_ENDPOINT_CREATE_WINDOW` (Go duration syntax, such as `2m`) to change the limit. The server uses the transport address by default and consults `X-Forwarded-For` only through [explicit proxy trust](docs/ARCHITECTURE.md#production-boundary).

Rate limiting is per process and is not distributed abuse protection. The limiter tracks at most 10,000 peers; while full, previously unseen peers receive `429` until an existing window expires. Endpoint revocation and registry-cleanup optimization remain future work.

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

## Verify the backend

From `backend/`:

```powershell
gofmt -w .\cmd .\internal
go test ./...
go vet ./...
go build ./...
```

The Go module uses the canonical repository path `github.com/halwaii/chromastone/backend`.

## Final production launch checklist

- [x] Confirm the public HTTPS hostname and verify the landing, privacy, and social image responses.
- [x] Configure canonical URLs and matching `og:url` tags for the landing and privacy pages, and absolute `og:image` and `twitter:image` URLs for the landing card. The privacy page uses a text summary card.
- [ ] After deploying the metadata update, check that the live initial HTML contains the expected absolute URLs and refresh the landing and privacy share previews on the launch platforms. [Open Graph protocol](https://ogp.me/)
- [ ] Verify direct GETs to `/`, `/privacy`, `/robots.txt`, `/assets/chromastone-icon.svg`, and `/assets/chromastone-social.png`. Check titles, media types, favicon rendering, and the preview on the platforms used for launch. Confirm all six tool links still use hash navigation and work with keyboard and mobile input.
- [ ] Confirm robots rules allow the landing and privacy pages and disallow the API and webhook path prefixes. Robots rules guide crawlers. Authorization protects management data. [Robots.txt guidance](https://developers.google.com/search/docs/crawling-indexing/robots/intro)
- [ ] Verify Railway health checks, one active replica, usage alerts, and log access and retention. Run the [Railway ingress verification](docs/RAILWAY_INGRESS_VERIFICATION.md). Use synthetic data to confirm webhook capture, history, authentication, expiry, and SSE reconnection through the public edge.
