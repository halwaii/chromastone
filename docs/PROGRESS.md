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

Implement Milestone 2 — Webhook Endpoint Generation — as the approved current milestone. No implementation beyond the backend foundation is recorded here yet.

## Milestone 2 — Webhook Endpoint Generation

**Status:** Implemented — feature branch prepared for external pull-request review; not merged.

### Scope

Create secure public endpoint IDs and separate management tokens, retain only token hashes in a bounded in-memory registry, and expose creation plus authenticated endpoint metadata retrieval. Request capture, history, SSE, frontend, persistence, accounts, API Runner, and monetization are explicitly out of scope.

### Decisions

Use the Go standard library and a `sync.RWMutex`-protected map. IDs contain 128 random bits; management tokens contain 256 random bits. The registry stores SHA-256 token hashes, defaults to a 24-hour lifetime and 10,000 active endpoints, removes expired entries on creation/access, and returns `503` at capacity. Registry data is process-local and is lost on restart. The returned relative webhook path is reserved for the request-capture milestone.

### Verification

- `gofmt -w ./cmd ./internal` — passed.
- `go test ./...` — passed (`cmd/server`, `internal/api`, and `internal/webhook`).
- `go test -race ./...` — unavailable in the current Windows environment: configured `/c/MinGW/bin/gcc` 6.3.0 cannot compile 64-bit C (`cc1.exe: sorry, unimplemented: 64-bit mode not compiled in`).
- `go vet ./...` — passed.
- `go build ./...` — passed.

### Pending work

The race detector remains unavailable with the local MinGW compiler; re-run it in CI or on a machine with a compatible 64-bit C compiler. Review and approve the pull request before merging. Do not start the next milestone until separately approved.

### Recommended next milestone

Milestone 3 — HTTP request capture — after Milestone 2 has been reviewed and separately approved.
