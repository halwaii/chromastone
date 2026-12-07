# Progress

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

Milestone 2 — Webhook Endpoint Generation — is implemented below. Do not start Milestone 3 without separate approval.

## Milestone 2 — Webhook Endpoint Generation

**Status:** Implemented with review hardening — feature branch updated; pending CI and review, not merged.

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
- GitHub Actions workflow added to run formatting, tests, race tests, vet, and build on Ubuntu using the Go version from `backend/go.mod`; push-triggered run is pending.

### Pending work

Review CI results and approve the pull request before merging. Future work includes distributed abuse protection, endpoint revocation, optimizing the bounded registry's full-map expiry scan if contention is measured, and trusted-proxy support if deployed behind a proxy. The in-memory limiter rejects previously unseen peers while its bounded table is full. Do not start the next milestone until separately approved.

### Recommended next milestone

Milestone 3 — HTTP request capture — after Milestone 2 has been reviewed and separately approved.
