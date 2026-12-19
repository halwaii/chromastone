# Progress

## Workspace sidebar transitions

The desktop sidebar and its grid track now slide and resize together over 275 ms. The sidebar stays mounted, becomes inert when collapsed, and restores keyboard focus when reopened. The mobile drawer uses the same timing for its transform and backdrop, with discrete CSS transitions retaining the native dialog during its exit. Reduced-motion preferences keep both transitions immediate. The existing tool state and independent scrolling are preserved.

Verification passed for frontend lint, type checking, all 48 unit tests, the production build, and all seven sidebar browser tests in Chrome. Coverage includes intermediate desktop and mobile positions, horizontal overflow, focus restoration, retained editor state, dismissal, and reduced motion. Cross-browser visual verification remains pending. The next step is to confirm the transition in the deployed workspace after the main branch update.

## Hosted beta security and readiness review

Bounded session lookups and revocations before runner admission, separated reservation outcomes in metrics, and added bounded loopback and PostgreSQL contention measurements. Local Go and frontend checks, 25 targeted production browser tests, the Go-served smoke test and the loopback fixture passed. Review the [security audit](HOSTED_BETA_SECURITY_AUDIT.md) and [Render readiness checklist](HOSTED_BETA_RENDER_READINESS.md). Hosted Mode stays off pending verified egress, redaction, authenticated database TLS and a single-process deployment rehearsal.

## Authenticated Hosted API Runner beta

Added account eligibility, transactional UTC quotas, a conservative byte budget, bounded OAuth login admission, and workspace access and quota states. Independent egress enforcement, real OAuth verification and production approval remain pending. See [the Hosted Runner ADR](decisions/0005-hosted-runner-quotas.md) for the request lifecycle, migrations, tests and engineering walkthrough.

## Hosted API Runner first · Phase 1 authentication

Added optional GitHub OAuth and PostgreSQL accounts and sessions. The same-origin flow uses single-use browser-bound state and S256 PKCE. The database transaction updates the public username by GitHub numeric ID and rotates the opaque session. Migrations are an explicit command, and the frontend shares account state across the landing page and workspace. Auth remains off by default and anonymous tools do not need a database. The Browser Mode worker received a type-only correction for the locked TypeScript toolchain.

Verification passed for formatting on changed Go files, Go tests, vet, and build, mocked GitHub flows, concurrent migration and upsert against an isolated PostgreSQL 17 instance, frontend lint and type checking, 48 unit tests, and the frontend production build. Chromium passed 30 tests against Vite and 32 against the Go-served build. Skips were specific to each build mode. Linux Go CI runs the race suite with PostgreSQL. The local Windows compiler is 32-bit and could not compile the 64-bit race runtime.

The [authentication ADR](decisions/0004-github-authentication.md) documents the decision, setup, deployment gates, and rollback. Live GitHub OAuth requires separate credentials and was not exercised. Review this phase before approving any quota or Hosted Mode work. Railway and Render deployment and beta activation remain pending separate approval.

The PR #25 integration places sign-in and the account disclosure in the current landing and workspace headers, with the existing sidebar and mobile drawer. The reviewed Go authentication code is unchanged. The production build context includes the embedded migration and the current frontend assets, and the smoke test checks that authentication and Hosted Mode default to off. Live OAuth remains a separate local check with a dedicated OAuth app and database.

## Fixed workspace sidebar ? 2026-12-13

The workspace uses a full-height left sidebar with an independently scrolling tool list at desktop widths. Closing the sidebar gives the editor the full width and returns focus to the top-left opener. At 640 px and below, the opener launches a modal drawer with Escape and backdrop dismissal. Choosing a tool closes the drawer and returns focus to the opener. Desktop sidebar state survives tool navigation and the existing tool registry still determines links and availability.

Reviewed the desktop and mobile layouts in Chromium. Browser tests cover independent scrolling, full-width collapse and reopening, active tool history, and mobile keyboard and pointer dismissal. The [review screenshots](screenshots/workspace-sidebar/) show the sidebar open and closed on desktop and the drawer open on mobile. Frontend lint, type checking, 48 unit tests, and the production build passed. Chromium passed 38 development tests and six targeted production tests, with configuration-specific tests skipped. The next step is owner review.

## Tool directory and sidebar refinement — 2026-12-12

The landing directory now precedes the interactive webhook example. Each equal-size card uses one link, a larger tool symbol, and one directional arrow. Hover and keyboard focus share feedback, with movement gated by the reduced-motion preference. Unreleased tools retain their availability label.

The workspace sidebar owns its collapse control. A narrow desktop rail keeps the restore button reachable. The phone layout keeps that control in the brand row. The workspace root hash opens Webhook Inspector.

Reviewed the directory and sidebar locally. Lint, type checking, 48 unit tests, a production build, and 34 development-mode browser tests passed. Five browser tests target other configurations. The changes await local design review.

## Dark workspace with cat identity

Restored the purple-dark landing and collapsible workspace sidebar. The brand uses the supplied geometric cat, with a face crop for navigation and favicon. The hero cat follows the pointer with bounded pupil movement and alternates a single blink with a double blink. The icon control pauses both motions, and reduced-motion users see the static mark. The archived light UI was deleted at the contributor’s request. The final dark UI is approved for feature-branch publication and a pull request targeting main. Owner review and merge approval remain pending.

## Workspace sidebar toggle — 2026-12-12

Added a persistent header control that collapses and restores the workspace sidebar on desktop and phones. The button exposes its current state and controlled region to assistive technology. Hidden navigation leaves the tab order, while the active tool stays mounted so editor input and inspector sessions survive toggling. The preference lasts while the workspace is mounted. It resets when the user leaves the workspace or reloads.

Reviewed the collapsed desktop layout. Browser coverage exercises keyboard collapse and restore, retained editor input, and viewport overflow at 320, 390, and 1440 pixels. Formatting, lint, type checking, all 48 unit tests, and production build passed. The full Chromium suite passed 34 tests with five configuration-specific skips.

The contributor authorized publication of the accumulated UI changes in the existing draft PR targeting main. Owner review and explicit merge approval remain pending.

## Orbital motion and larger landing typography — 2026-12-12

The approved landing refinement uses Space Grotesk throughout the headline, larger navigation and feature labels, and larger SVG feature icons. Three tilted rings carry orbiting light points around the crystal. An icon button replaces the visible pause text while retaining its accessible name and tooltip. It pauses drift, rotation, and all orbital motion. Feature icons animate briefly on arrival. Reduced-motion preferences keep the new effects static.

CSS transforms drive the orbital effects without adding a graphics dependency. Desktop and phone screenshots were reviewed. Lint, type checking, production build, and the six landing browser tests passed, including pause and reduced-motion checks for the new orbits.

Changes are local on `codex/orbital-landing` for contributor review and eventual PR submission.

## Crystal hero and navigation — 2026-12-12

The landing header groups the wordmark and section links along one edge and keeps the workspace action at the other. A short highlight moves across the header crystal on entry. The hero pairs a serif accent with a rotating, 24-facet rendition of the mark and direct links to Webhook Inspector and JSON Studio. CSS transforms handle rotation without a frame loop or graphics dependency. Pause stops both rotation and drift. Reduced-motion preferences show the static composition.

Verified the desktop and phone renders, lint, type checking, production build, and all 48 unit tests. The development Chromium suite passed 32 tests with five configuration-specific skips. The six landing-page tests passed again after adding coverage for tool shortcuts and rotation.

The revision is local on `codex/crystal-hero`. Contributor review and PR submission are pending.

## Header, typography, and animated crystal refinement — 2026-12-12

**Local-only revision:** `codex/ui-header-refinement`. The contributor explicitly requested no further pushes or PR updates and will handle contribution later. The earlier draft PR contains the previous design; this revision is retained locally.

### Decisions and review

- Restore the original faceted crystal at hero scale, with richer facet shading, a slow float, and a visible pause/play control. The header keeps a larger crystal and adds a brief logo nod on hover or keyboard focus. Reduced-motion mode leaves the artwork static.
- Replace the previous system-font presentation with locally bundled Space Grotesk headings and DM Sans interface text. Include the source SIL license notices and preload the WOFF2 assets from the existing `/assets/` path. No backend policy change or third-party font request is needed.
- Recompose the header as an inset navigation bar with a stronger workspace action. Keep both section links visible at phone widths, with one navigation tree and scroll offsets that account for the second row.
- Keep the interactive synthetic inspector in its own section below the crystal hero. Review desktop and mobile screenshots and retain the existing tool behavior and independent release gates.

### Verification

- ESLint, strict TypeScript checking, formatting, all 48 unit tests, and the production build passed.
- Playwright: 32 passed with 5 mode-specific skips in Vite; 34 passed with 3 SQL-release-specific skips against the Go-served default production build.
- New browser coverage verifies same-origin WOFF2 responses, font loading, logo visibility, pause/resume, reduced motion, visible mobile navigation, and section anchors below the sticky header.
- Axe WCAG A/AA and page-overflow checks passed across 30 initial page/viewport combinations: landing, privacy, and eight workspace views at 320, 390, and 1440 pixels. Manual visual review included desktop and phone layouts. Assistive-technology and other-browser testing remain broader verification limits.
- No Go sources or runtime dependencies changed.

### Pending work and proposed next step

Review the local preview. The contributor can prepare their contribution after reviewing the revised visual direction. Do not push or update the existing PR without a new instruction.

## UI revamp — 2026-12-12

Implemented the contributor-requested visual refresh on `codex/ui-revamp`. The landing page now pairs a compact product introduction with an interactive synthetic webhook inspector, a sticky header, searchable tool directory, and a short getting-started section. The shared workspace and privacy page use updated typography, slate surfaces, lavender actions, clearer active navigation, and more comfortable spacing. The preview uses a full-width payload pane on phones. See [design decisions and sourced research](UI_REVAMP.md).

### Decisions and review

- Keep the original crystal as the brand mark and demonstrate the actual inspection workflow in the hero using native HTML and CSS. Sample selection never creates an endpoint or sends a webhook.
- Preserve the existing tool registry, fragment navigation, tool processing, analytics contract, SQL build flag, and Hosted Mode runtime gate. Search is local and temporary. No backend or runtime dependencies changed.
- Use system font fallbacks and short, finite animations. Enable spatial motion only when reduced motion is not requested. No continuously moving decoration is present.
- Reviewed the diff and desktop/mobile screenshots of the landing, privacy, and all eight workspace views. External PR review remains pending.

### Verification

- Locked dependency installation, ESLint, strict TypeScript checking, all 48 unit tests, and production build passed.
- Playwright in Vite mode: 30 passed, 5 mode-specific tests skipped. Go-served default production build: 32 passed, 3 SQL-enabled-build tests skipped as expected.
- Added browser tests for keyboard sample selection, no webhook sends from the sample, case-insensitive and description search, empty search recovery, tool opening, reduced motion, and widths from 320 to 1440 pixels. Existing navigation tests use the refreshed landing copy and actions.
- An isolated axe-core audit found no WCAG A/AA violations or page overflow across 30 initial page/viewport combinations: landing, privacy, and eight workspace views at 320, 390, and 1440 pixels. After the final mobile preview refinement, landing checks also passed at 320, 390, 768, and 1440 pixels. These automated checks do not replace manual assistive-technology testing.
- No Go sources changed. Production browser tests exercised the existing Go server, webhook lifecycle, SSE, release gates, and production CSP.

### Pending work and proposed next step

Review the draft UI pull request and its CI checks, then obtain explicit owner approval before merging. Production deployment and the separate authentication/infrastructure work are outside this milestone. System font rendering varies by platform; visual verification here used Chromium on macOS.

## Release follow-up

PR #22 was squash-merged at `97661845f3d0f5bda86d8a514e3bc25087eca37c`. SQL production activation requires the Railway build variable `VITE_SQL_PLAYGROUND_ENABLED=true`. Hosted API execution stays disabled pending verified ingress, egress, destination approval, logging and abuse controls.

## API Runner public Browser Mode

The owner approved preparing anonymous Browser Mode for public release. The new feature branch reuses the existing request and response workspace and the dedicated Fetch worker. The build enables Browser Mode by default and preserves a separate rollback flag. Hosted Mode follows the existing runtime status and defaults to Coming Soon. The production document keeps its CSP. Only the hashed Browser Mode worker can connect to user-selected HTTP(S) destinations.

Browser Mode uses a 15-second deadline, cancels streaming when it captures 1 MiB, and reports that an exactly capped response may be truncated. Browser Mode never falls back to hosted execution. Its open event is the existing fixed `api_runner_open` event. Test fixtures use a real loopback server on a distinct origin to check native CORS, preflight, credential omission, and response limits.

Verification passed for the locked npm install, lint, type checking, 48 unit tests and the build. Chromium passed 27 tests in Vite and 29 in the default Go-served production build. The skipped tests apply to different build modes. Go formatting, tests, vet, and build passed. Linux CI runs the Docker smoke test and race suite because Docker is unavailable locally and the Windows compiler lacks 64-bit race build support.

The owner approved consolidating [PR #23](https://github.com/halwaii/chromastone/pull/23) into [PR #24](https://github.com/halwaii/chromastone/pull/24). PR #24 starts with a tree identical to the earlier fallback and extends the same worker and UI with public defaults and real cross-origin tests. PR #24 is the integration branch. Hosted execution remains disabled, and the existing SQL Playground release setting is independent.

Next step: verify the merged Railway build serves Browser Mode by default and reports Hosted Mode as disabled. A Browser Mode rollback sets `VITE_API_RUNNER_DIRECT_ENABLED=false` and rebuilds without changing the hosted or SQL flags.

## Milestone 1 — Backend Foundation

**Status:** Complete — 2026-12-07.

### Implemented

- Go module and HTTP server entry point under `backend/`.
- `CHROMASTONE_ADDR` configuration with `:8080` default.
- `GET /health` returning `{"status":"ok"}`; other methods receive `405 Method Not Allowed`.
- Read/header/write/idle timeouts, JSON `log/slog` logging, and signal-driven graceful shutdown with a 10-second deadline.
- Handler tests using `net/http/httptest`.
- Initial product, architecture, roadmap, decision, README, and agent-instruction documents.

### Decisions

Use the Go standard library and keep route handling isolated for in-process tests. The module path is `github.com/halwaii/chromastone/backend`. The write timeout must be revisited before implementing long-lived SSE connections.

### Verification

- `gofmt -w .\cmd .\internal` — passed during implementation; current sources reviewed and formatted.
- `go test ./...` — passed (`backend/internal/api`; command package has no tests).
- `go vet ./...` — passed.
- `go build ./...` — passed.
- VS Code diagnostics — no errors found.

### Git setup status

The public repository is [github.com/halwaii/chromastone](https://github.com/halwaii/chromastone). The Go module uses `github.com/halwaii/chromastone/backend`. The verified Milestone 1 history is published on the `main` branch.

### Pending work

No additional implementation is included in this milestone. The next milestone requires separate explicit approval.

### Recommended next milestone

Milestone 2 — Webhook Endpoint Generation — is complete below.

## Milestone 2 — Webhook Endpoint Generation

**Status:** Complete — merged to `main` on 2026-12-07.

### Scope

Create secure public endpoint IDs and separate management tokens, retain only token hashes in a bounded in-memory registry, and expose creation plus authenticated endpoint metadata retrieval. Request capture, history, SSE, frontend, persistence, accounts, API Runner, and monetization are explicitly out of scope.

### Decisions

Use the Go standard library and a `sync.RWMutex`-protected map. IDs contain 128 random bits; management tokens contain 256 random bits. The registry stores SHA-256 token hashes, defaults to a 24-hour lifetime and 10,000 active endpoints, removes expired entries on creation/access, and returns `503` at capacity. Registry data is process-local and is lost on restart. The returned relative webhook path is reserved for the request-capture milestone. Endpoint creation is limited to 5 requests per transport peer per minute by default; limit and window are configurable with environment variables. The fixed-window limiter uses `RemoteAddr`, ignores forwarding headers, and caps tracked peers at 10,000.

### Verification

- `gofmt -w ./cmd ./internal` — passed.
- `go test ./...` — passed (`cmd/server`, `internal/api`, and `internal/webhook`).
- `go test -race ./...` — attempted; unavailable in the current Windows environment because configured `/c/MinGW/bin/gcc` cannot compile 64-bit C (`cc1.exe: sorry, unimplemented: 64-bit mode not compiled in`). The added Ubuntu GitHub Actions workflow runs this check.
- `go vet ./...` — passed.
- `go build ./...` — passed.
- `git diff --check` — passed.
- GitHub Actions on Ubuntu — passed formatting, `go test ./...`, `go test -race ./...`, `go vet ./...`, and `go build ./...` for commit `05f98c5`.

### Pending work

Future work includes distributed abuse protection, endpoint revocation, optimizing the bounded registry's full-map expiry scan if contention is measured, and trusted-proxy support if deployed behind a proxy. The in-memory limiter rejects previously unseen peers while its bounded table is full.

### Recommended next milestone

Milestone 3 — HTTP request capture — is implemented. See its verification below.

## Milestone 3 — HTTP Request Capture

**Status:** Complete. [PR #2](https://github.com/halwaii/chromastone/pull/2) was squash-merged to `main` at `f2a6b06` after external review.

### Scope

Receive requests at `/webhooks/{id}`, validate active endpoints without management credentials, parse bounded request data into `CapturedRequest`, and pass records through a minimal capture sink. Persistent storage, request-history APIs, SSE, Redis, PostgreSQL, and frontend work are out of scope.

### Decisions

Use a 256 KiB `http.MaxBytesReader` limit and preserve raw bytes without JSON assumptions. Generate an independent random request ID; copy headers and query parameters; record a UTC receive time. Redact authorization and cookie headers before the sink. The default sink is non-retaining until request history/storage is implemented in Milestone 4. Never log or echo request bodies.

### Verification

- `gofmt -l ./cmd ./internal` — passed.
- `go test ./...` — passed (`cmd/server`, `internal/api`, and `internal/webhook`).
- `go test -race ./...` — unavailable locally: MinGW reports `cc1.exe: sorry, unimplemented: 64-bit mode not compiled in`; Ubuntu GitHub Actions provides race coverage.
- `go vet ./...` — passed.
- `go build ./...` — passed.
- `git diff --check` — passed.
- GitHub Actions on Ubuntu — formatting, `go test ./...`, `go test -race ./...`, `go vet ./...`, and `go build ./...` passed on the [final PR head](https://github.com/halwaii/chromastone/actions/runs/47806245328) before merge.

### Pending work

The local Windows race-detector toolchain remains incompatible. Ubuntu CI provides race coverage.

### Recommended next milestone

Milestone 4 — Request history and storage — implemented below under separate approval.

## Milestone 4 — Request History and In-Memory Storage

**Status:** Complete. [PR #3](https://github.com/halwaii/chromastone/pull/3) was squash-merged to `main` at `e55ea2c` after external review.

### Decisions

- Use the existing capture sink with a mutex-protected in-memory store. Keep up to 50 captures per endpoint, with a global default of 32 MiB in estimated retained data. Use receive time for oldest-first eviction and a minute sweep to reclaim expired history.
- Reuse management-token authorization for both history routes. Scope every lookup to one endpoint and send `Cache-Control: no-store`. Summaries omit payloads. Details encode raw bytes as Base64 and may contain sensitive bodies, custom headers, and query values.

### Verification

- `gofmt -w ./cmd ./internal` and `gofmt -l ./cmd ./internal` passed.
- `go test ./...`, `go vet ./...`, and `go build ./...` passed for all backend packages.
- `git diff --check` passed.
- A local server smoke test passed for endpoint creation, binary webhook delivery, history listing, authorized detail retrieval, and the `no-store` response header.
- The [feature branch's Ubuntu CI](https://github.com/halwaii/chromastone/actions?query=branch%3Afeat%2Frequest-history) tracks formatting, tests, race detection, vet, and build.

### Pending work

History is process-local and is cleared on restart. The retained-data budget does not measure total process memory. Offset pagination can shift as new receipts arrive or old ones are evicted.

### Recommended next milestone

Milestone 5 — Real-time SSE broadcasting — implemented below under separate approval.

## Milestone 5 — Real-Time SSE Broadcasting

**Status:** Complete. [PR #4](https://github.com/halwaii/chromastone/pull/4) was squash-merged to `main` at `fcbabb1` after external review.

### Decisions

- Broadcast metadata summaries only after the history store retains a capture. Keep streams scoped to one authorized endpoint lifetime and use bounded subscriber channels with nonblocking sends. End slow streams and release their slots when the handler exits.
- Keep the normal server write timeout at 30 seconds. Apply five-second per-frame write deadlines only to SSE and send a heartbeat every 15 seconds. End streams on client cancellation, expiry, or shutdown.
- Treat events as live notifications. On reconnect, refresh retained history and deduplicate by request ID. The future frontend should use fetch-based SSE to send the bearer header.

### Verification

- `gofmt -w ./cmd ./internal`, the read-only formatting check, `go test ./...`, `go vet ./...`, `go build ./...`, and `git diff --check` passed locally.
- HTTP/1.1 and HTTP/2 tests verified that SSE outlives the ordinary write timeout. A production server smoke test received two heartbeats and a retained webhook event after the real 30-second timeout.
- Formatting, tests, race detection, vet, and build passed on the [final Ubuntu PR run](https://github.com/halwaii/chromastone/actions/runs/47810250669).

### Pending work

Streams are process-local and support no replay. Missed events can be recovered only while the corresponding history is retained.

### Recommended next milestone

Milestone 6 — Frontend foundation — implemented below under separate approval.

## Milestone 6 — Frontend Foundation

**Status:** Complete. [PR #5](https://github.com/halwaii/chromastone/pull/5) was squash-merged to `main` at `e47850d` after external review.

### Decisions

- Use React, strict TypeScript, Vite, Tailwind, and Lucide in a separate `frontend/` app. Use hash navigation for the small set of tools and a shared workspace shell.
- Start with the Webhook Inspector empty state and explicit Coming Soon pages. A typed client mirrors the Go API. The workspace calls only `GET /health`, using a same-origin development proxy that supports a configurable Go target.

### Verification

- `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` passed locally. Client tests cover health validation, Go errors, and bearer headers.
- Desktop and mobile Chrome checks passed for workspace navigation, browser history, keyboard skip navigation, layout overflow, and automated accessibility checks. With the Go server stopped, the workspace reported it unavailable. After startup, retry confirmed `GET /health` through Vite. Endpoint creation and metadata requests also passed through the proxy in the local smoke test.
- `git diff --check` passed. [Frontend CI](https://github.com/halwaii/chromastone/actions/runs/47814773568) and [Go CI](https://github.com/halwaii/chromastone/actions/runs/47814773579) passed on the final PR head.

### Pending work

The utility pages remain placeholders. Milestone 7 connects webhook management, history, and live streaming.

### Recommended next milestone

Milestone 7 — Live webhook inspector dashboard — implemented below under separate approval.

## Milestone 7 — Live Webhook Inspector Dashboard

**Status:** Complete. [PR #6](https://github.com/halwaii/chromastone/pull/6) was squash-merged to `main` at `26c0d53` after external review.

### Decisions

- Create new endpoints or connect existing ones with an ID and token. Hold access in workspace memory, verify metadata on demand, and allow a connection to be removed locally. The Go registry still owns expiry and retention.
- Validate HTTP and SSE responses at runtime. Route management credentials through bearer headers only. Render captured content as text and show binary bodies in their original Base64 representation.
- Open the fetch-based SSE connection before taking a snapshot, deduplicate buffered and retained rows by request ID, and display the bounded 50-record snapshot in pages of ten. Reconnect with backoff and cancel streams when the endpoint or view changes.

### Verification

- Frontend lint, strict type checking, 8 client tests, production build, and 3 Chromium dashboard regressions passed locally. The browser suite covers the real Go capture and streaming flow, endpoint switching, clipboard, pagination, request details, credential isolation, reconnect deduplication, invalid responses, and expired endpoints.
- `go test ./...`, `go vet ./...`, `go build ./...`, and `git diff --check` passed locally. [GitHub Actions](https://github.com/halwaii/chromastone/actions?query=branch%3Afeat%2Flive-webhook-inspector) tracks the Linux verification, including race detection and Playwright.

### Pending work

Reloading or leaving the workspace drops session credentials. The dashboard can reconnect an existing endpoint when its original token is supplied. The Go API has no revocation endpoint. Gaps older than retained history cannot be recovered.

### Recommended next milestone

Milestone 8A — Production readiness and pre-launch hardening — implemented below under separate approval.

## Milestone 8A — Production Readiness and Pre-launch Hardening

**Status:** Complete. [PR #8](https://github.com/halwaii/chromastone/pull/8) was squash-merged to `main` at `4ad0c11` after external review.

### Decisions

- Build a single non-root image with Go serving compiled frontend assets alongside the existing API and streams. Use explicit address, hosting `PORT`, or the default in that order.
- Use explicit reverse-proxy trust and bounded process-local intake limits. Keep the existing body cap, history budget, SSE quotas, and stream deadlines. Apply same-origin security headers without wrapping the response writer.
- Address [the pre-launch token issue](https://github.com/halwaii/chromastone/issues/7) with a masked-by-default reveal and copy flow, in-memory credentials, and a reload warning. Render JSON as formatted text with the original available to view and copy.

### Verification

- Go formatting, tests, vet, and build passed locally, along with frontend lint, strict type checks, 9 unit tests, and build. All 3 Chromium regressions passed against both Vite and the Go-served frontend, including mobile layout, keyboard token reveal, and original-body copying.
- The smoke script passed against a local Go production server using platform `PORT`. It verified static assets and headers, endpoint creation, authenticated history, redaction, and SSE delivery after the normal 30-second write timeout.
- Docker was unavailable locally. Both Ubuntu production runs built the image and passed the smoke script against the non-root, read-only container. [Final PR checks](https://github.com/halwaii/chromastone/pull/8/checks)

### Pending work

The project reports that the live Webhook Inspector runs on Railway. Continue to use one instance while endpoint state and live streams are process-local.

### Recommended next milestone

Milestone 9A — JSON Studio — implemented below under separate approval.

## Milestone 9A — JSON Studio

**Status:** Complete. [PR #9](https://github.com/halwaii/chromastone/pull/9) was squash-merged to `main` at `90ed8d9` after external review.

### Decisions

- Use a same-origin browser worker for parsing and transformation with source spans to preserve numeric precision and original token spelling. Use native textareas and bounded syntax highlighting without a new dependency.
- Compare decoded strings and object keys, match duplicate keys by occurrence, align arrays by index, and compare numeric spellings. Show additions, removals, and modifications in paired columns.
- Keep editor data in memory and cap input, nesting, value count, output, and diff rows. Clipboard, file import, and download are explicit user actions.

### Verification

- Go formatting, tests, vet, and build passed locally. Frontend lint, strict type checking, 15 unit tests, and the build passed locally.
- Desktop and mobile Chrome visual and automated accessibility checks passed. All five browser tests passed against both Vite and the Go-served production frontend, covering clipboard, download, file import, validation, precision, diffing, and the existing Webhook Inspector.
- All six Go, frontend, and production CI runs passed on the [final PR head](https://github.com/halwaii/chromastone/pull/9/checks).

### Pending work

Large documents use plain-text editing, and large comparisons show a bounded number of shortened previews.

### Recommended next milestone

Milestone 9B — JWT Debugger — implemented below under separate approval.

## Milestone 9B — JWT Debugger

**Status:** Complete. [PR #10](https://github.com/halwaii/chromastone/pull/10) was squash-merged to `main` at `e13ff65` after external review.

### Decisions

- Decode compact Base64URL JWTs and inspect standard claims in the browser. Reuse the JSON engine and viewer to preserve numeric spelling. Reject ambiguous duplicate header or claim names.
- Require an explicit, matching HS256, HS384, or HS512 selection for optional Web Crypto verification. Reject unsecured signatures and unsupported signing extensions. Report signature checks separately from application claim policy.
- Retain tokens and secrets in page memory. Decode inputs up to 32 KiB and use UTF-8 signature secrets up to 4 KiB. Browser code uses neither a key-fetch flow nor a storage layer.

### Verification

- Frontend lint, strict type checking, build, and all 20 unit tests passed. Go tests, vet, build, and `git diff --check` passed locally.
- All seven Chromium tests passed with both Vite and the Go-served production assets. They cover JWT decoding, privacy, clipboard, optional verification, invalid input, and the existing JSON Studio and Webhook Inspector.
- Desktop and mobile visual checks and automated accessibility checks passed in Chrome.
- GitHub Actions passed Go, Frontend, and Production for both push and pull request on the final PR head `d3d51dd`.

### Pending work

Signature verification is limited to HMAC. Encrypted tokens and application claim policy are outside this milestone.

### Recommended next milestone

Milestone 9C was approved and is implemented below.

## Milestone 9C — Encoding Toolkit

**Status:** Complete. [PR #11](https://github.com/halwaii/chromastone/pull/11) was squash-merged to `main` at `c4edefd` after external review.

### Decisions

- Run Base64, Base64URL, URL component and hexadecimal conversions in a same-origin worker. Use native Web Crypto for SHA-256, SHA-384 and SHA-512.
- Cap input at 256 KiB in both editor and worker. Validate alphabets, padding and UTF-8 on decode. Keep data in page memory and copy only on a user action.
- Reuse workspace panels and native controls. The landing page and sidebar link to the tool.

### Verification

- Frontend lint, strict type checking, build, and all 24 unit tests passed locally.
- All nine Chromium tests passed with both Vite and Go-served production assets. Coverage includes conversion, validation, keyboard activation, clipboard, mobile layout, privacy, and the existing workspace tools.
- Go tests, vet, and build passed locally.
- GitHub Actions passed Go, Frontend, and Production on both the branch push and final PR head `bd6ede3`.

### Pending work

Decoding supports valid UTF-8 text. Hashing requires a secure browser context. Expanded output can exceed the input limit, which disables swapping it back into the input.

### Recommended next step

Milestone 9D was approved and is implemented below.

## Milestone 9D — Regex Playground

**Status:** Complete. [PR #12](https://github.com/halwaii/chromastone/pull/12) was squash-merged to `main` at `5daf2fe` after external review.

### Decisions

- Use a dedicated worker per run and terminate it externally after one second. Cancel on edits, navigation, and user request. Reject stale worker replies by identity.
- Use native JavaScript pattern matching and UTF-16 positions. Bound match, capture, and replacement data before posting. Render highlights, captures and previews as text.
- Keep inputs in the current React workspace view with no network or storage layer. Reuse workspace panels, settings controls, and the clipboard workflow.

### Verification

- Frontend lint, strict type checking, build, and all 30 unit tests passed locally.
- All 11 Chromium tests passed against both Vite and Go-served production assets. Coverage includes worker timeout, cancellation, recovery, Unicode, replacement, clipboard, privacy, and the existing tools.
- Desktop and mobile visual and automated accessibility checks passed. Go tests, vet, and build passed locally.
- GitHub Actions passed Go, Frontend, and Production on both the branch push and final PR head `06a71f2`.

### Pending work

The tool follows the browser's JavaScript regex semantics. Expensive patterns can time out, capture values may be omitted under the display budget, and incomplete or oversized replacements have no preview.

### Recommended next step

Milestone 9E was approved and is implemented below.

## Milestone 9E — Cron Builder

**Status:** Implemented on `feat/cron-builder`, pending external review and explicit approval to merge.

### Decisions

- Support five Unix fields, numeric and named values, wildcards, lists, ascending ranges, and steps. Follow the wildcard-origin day rule. Describe and validate expressions locally.
- Use a same-origin worker with a two-second timeout and a search horizon of 18,300 days. UTC and browser-local preview results show up to ten executions after the current time.
- Check browser-local previews against real instants so skipped minutes are omitted and repeated minutes appear with distinct UTC offsets.

### Verification

- Frontend lint, strict type checking, build, and all 36 unit tests passed locally.
- All 13 Chromium tests passed against both Vite and Go-served production assets. Coverage includes cron syntax and calendar behavior, DST, clipboard, privacy, and existing workspace tools.
- Desktop and mobile visual and automated accessibility checks passed. Go tests, vet, and build passed locally.

### Pending work

Preview behavior follows the browser's timezone data. Production schedulers may use a different daylight-saving policy. Quartz-specific fields and syntax are unsupported.

### Recommended next step

Review the Cron Builder pull request. Milestone 9E completes the initial utility scope.

## Production abuse protection and ingress hardening

Added shared endpoint-creation and authenticated history limits. The application still trusts forwarding headers only for explicitly configured directly connected peers. See the [production boundary](ARCHITECTURE.md#production-boundary) for defaults and [Railway ingress verification](RAILWAY_INGRESS_VERIFICATION.md) for the manual procedure.

Local verification passed Go formatting, tests, vet and build, frontend lint, type checking, 36 unit tests, and all 13 Chromium tests in both Vite and Go-served production mode.

Pending review and operator verification on Railway before public promotion. Live ingress and deployment settings were not verified by this implementation.

## Privacy, retention and first-run experience

PR #14 was squash-merged at `e24d679`. The privacy and first-run work adds a direct public privacy route, an up-front inspector notice, and a synthetic curl example that uses the generated webhook URL. The notice and recovery guidance explain what the server retains, how workspace-only removal works, and when to reconnect or create a new endpoint. The application and Railway logs are described separately.

Local checks passed Go formatting, tests, vet and build, frontend lint, type checking, build, 36 unit tests, and 15 Chromium tests in both Vite and production mode. The landing page, privacy page, and inspector passed automated accessibility and viewport checks at 320, 390, and 1440 px.

PR #15 was squash-merged at `1c99c42`. Live Railway settings and log retention remain unverified.

## Launch polish, SEO and metadata

Added the crystal favicon, a 1200 × 630 PNG social preview, route-specific HTML metadata for the landing and privacy pages, and an explicit robots policy. All six workspace tools retain their hash routes and browser titles.

Local verification passed Go formatting, tests, vet and build, frontend lint, type checking, build, 36 unit tests, and all 17 Chromium tests in Vite and Go production mode. The landing page, privacy page, and six workspace tools passed automated accessibility and width checks at 320, 390, and 1440 px.

### Final operator checks

- [x] Confirm the public hostname and configure absolute canonical and social URLs. [Live Chromastone website](https://chromastone.site/)
- [ ] Inspect rendered share cards after deploying the metadata update.
- [ ] Confirm public route and asset responses, tool navigation, and the production webhook flow.
- [ ] Verify Railway ingress, logging, and billing safeguards. See the [full launch checklist](DEVELOPMENT.md#final-production-launch-checklist).

PR #16 was merged at `233274e`. The follow-up uses the confirmed Railway hostname for both canonical page URLs and the landing social preview. The existing two public pages are linked from the landing page.

## Creator footer

PR #17 was merged at `3000ec5`. The landing footer now credits Jay, links to his GitHub and X profiles, and directs feedback to X. The profile links open in a new tab. The privacy and retention link stays in the current tab.

Frontend lint, type checking, build, and all 36 unit tests passed. All 18 Chromium tests passed in Vite and Go production mode. The footer passed automated accessibility and width checks at 320, 390, and 1440 px. Pending external review.

## Historical launch audit

The [launch audit](LAUNCH_AUDIT.md) records the findings and verification from immediately after PR #13. The sections above track the shipped abuse controls, privacy guidance, and launch metadata. Production ingress and hosting checks remain listed under Final operator checks. The audit was merged in PR #19.

## Umami Cloud analytics

The production bundle sends a single landing pageview per document and six allowlisted tool-open events through Umami's collection API. Requests contain fixed metadata. The root document's CSP allows the precise collection endpoint, and JavaScript remains self-only. See the [analytics design and production verification steps](ARCHITECTURE.md#usage-analytics).

Go formatting, tests, vet, and build passed. Frontend lint, type checking, 36 unit tests, and the build passed. Chromium passed all 18 existing tests in Vite and all 20 tests against the Go-served production build, including payload and blocker checks. The live Umami collector returned HTTP 200 for a synthetic landing view and `json_open` sent by Chrome using the candidate build.

Pending review, Railway deployment, and verification in the authenticated Umami dashboard. After deployment, use the browser Network panel and Umami Realtime or Events to verify the production path.

## Milestone 10 — Secure API Runner

The owner approved implementing the runner before persistent infrastructure and authentication. The feature branch adds a controlled-beta HTTP workspace and dedicated Go service. The server is disabled by default, so production continues to display **Coming Soon**. The [architecture decision record](decisions/0002-secure-api-runner.md) documents the API, threat model, limits, and operator controls.

The owner approved the squash merge of [PR #21](https://github.com/halwaii/chromastone/pull/21) at `0f95746ae67c4f1aba0871a900f94f49cff4c4d4`. The merged tree matched reviewed head `c931825`. Go, Frontend and Production CI passed. The live status endpoint returned `{"enabled":false}` after the merge. The `api_runner_open` event remains gated on runtime availability.

### Decisions

- Keep the allowlist hostname-scoped and require exact entries. Validate all DNS results and dial one vetted address while verifying the original TLS hostname. Use one fresh HTTP/1.1 transport per execution.
- Bound request and response data, time, concurrency, global admissions, and client limiter state. Keep the runner’s quotas independent of webhook traffic and reuse trusted-proxy identity.
- Retain only 25 sanitized summaries in workspace memory. Gate the fixed analytics event on runtime availability and keep all execution data out of analytics.

### Verification

- Local formatting of modified Go files, `go test ./...`, `go vet ./...`, and `go build ./...` passed. The installed Windows compiler lacks 64-bit support for `go test -race ./...`. The Linux Go workflow runs the race suite.
- Frontend lint, type checking, all 40 unit tests, and the production build passed. Playwright passed 22 tests in Vite mode, with three production-only analytics tests skipped there. All 25 tests passed against the Go-served production bundle.
- The production smoke script passed against the locally built Go server and compiled frontend, including the disabled runner and existing SSE checks. Docker is unavailable on the local Windows host. The Production CI workflow builds the image and runs the same smoke script in the container.
- A locally enabled runner with `example.com` as its sole approved destination completed a real HTTPS GET and returned upstream `200`.

### Pending work and proposed next step

Before a controlled beta, obtain owner approval, verify actual ingress and egress controls, review approved hosts and routes, and confirm platform logging and cost controls. Review abuse and security separately before public release.

## Milestone 11 — SQL Playground

The owner approved SQL Playground ahead of persistent infrastructure and authentication. The tool runs SQLite in a dedicated browser worker and is unreleased by default in production builds. Its sample and empty databases, imports, and workspace state are temporary. The [architecture decision record](decisions/0003-browser-local-sqlite.md) describes the pinned engine, worker lifecycle, CSP, resource limits, file handling, and release steps.

### Decisions

- Use the official SQLite WASM bindings to enforce connection limits and statement authorization. Keep the memory database in one worker and terminate it for cancellation or a hard timeout.
- Display bounded statement results incrementally, report SQLite’s actual success or failure per statement, and preserve type information and duplicate columns in JSON exports.
- Use a build-time release flag and a worker-specific WASM CSP. Keep the fixed `sql_open` event gated on availability alongside the independent `api_runner_open` event.

### Verification

- `npm ci`, frontend lint, type checking, 47 Node tests with real SQLite WASM, and both production build variants passed.
- Chromium passed 25 tests in Vite, 27 against the default Go-served bundle, and 29 against the enabled Go-served bundle. The skips were specific to the other modes. The enabled bundle loaded the same-origin WASM asset with its worker CSP. Both tool-open events were tested with an intercepted collector.
- Local Go formatting, tests, vet, and build passed. The Windows compiler cannot run the 64-bit race build and Docker is unavailable locally. The Linux Go workflow runs `go test -race ./...`, and Production CI builds the enabled verification image, checks the WASM asset and worker policy, and runs the existing production smoke tests.

### Pending work and proposed next step

Review the SQL Playground draft and its CI results. Keep the tool unreleased until the owner separately approves the merge and release. No subsequent milestone is approved by this implementation.

## Production analytics recovery

- PR #20 restricted analytics to the Railway origin. The landing effect survived the UI revamp and later merges, but the origin guard suppressed sends on `https://chromastone.site`. PR #19 documented earlier launch findings without changing analytics code.
- Align the tracking origin and public metadata with the custom domain. Count one pageview per rendered view transition and retain separate allowlisted events for available tools. Retain the existing Umami website ID, privacy opt-outs, and exact CSP connection path. Include the nested SQL source in the Docker context and verify the shipped frontend configuration in the container smoke test.
- Local lint, type checking, 48 frontend unit tests, both Vite production builds, Go tests, vet, build, and the production smoke script passed. Chromium passed 11 targeted regressions with the default Go-served bundle and 51 tests with the SQL-enabled bundle. The live collector returned HTTP 200 and grouped synthetic candidate-bundle events in the same session and visit.
- Next, review the PR and verify the Docker image in Production CI. After approval and merge, check the Railway deployment SHA and run the browser and authenticated Umami dashboard checks. [Audit and production verification](PRODUCTION_ANALYTICS.md)

## README redesign

Rebuilt the README as a product introduction with the existing cat logo and development workspace screenshot, a release-status tool table, two architecture diagrams, the verified technology stack and a concise quick start. Moved detailed tool behavior, security limits, API examples, configuration and release checks to the [tool guide](TOOLS.md), [webhook API reference](API.md) and [development guide](DEVELOPMENT.md). Updated the outdated Go prerequisite and Hosted Mode setup to reflect the authentication and quota requirements.

Verification: inspected the current main branch, tool registry, flags, backend routes, dependency manifests, Dockerfile and existing documentation. Checked relative links, assets, Markdown fences and both Mermaid diagrams in Chromium with default and dark themes. The live website, privacy page, runner status, issue tracker, badges and external references returned HTTP 200. The runner status reported disabled. Application code and deployment configuration were outside this documentation change.

Pending: review the documentation pull request and its checks before merging. No new application milestone is approved.
