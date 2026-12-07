# ADR 0001: Minimal Go HTTP foundation

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The first milestone needs a small, testable HTTP service without introducing databases, third-party libraries, or future product features prematurely.

## Decision

Use Go's standard `net/http` package and `ServeMux`, isolate route handlers in `backend/internal/api`, and expose a `GET /health` JSON response. Configure the listen address with `CHROMASTONE_ADDR` (default `:8080`), apply server timeouts, log JSON with `log/slog`, and shut down on interrupt or termination with a 10-second deadline. Use `httptest` for handler tests.

## Consequences

- The service has no runtime dependencies beyond Go and is easy to test in-process.
- The current `chromastone/backend` module path is suitable for local work but must be replaced with the canonical repository path before external publication.
- A fixed write timeout is appropriate for the health endpoint but must be revisited before adding long-lived SSE streams.
