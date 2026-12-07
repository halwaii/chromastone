# Architecture

## Current foundation

The backend is a Go modular monolith using the standard `net/http` server and router. The executable is in `backend/cmd/server`; HTTP route handling begins in `backend/internal/api`. The health route is deliberately small and has no database, cache, or other service dependencies.

The listen address is controlled by `CHROMASTONE_ADDR` and defaults to `:8080`. The server sets read-header, read, write, and idle timeouts and handles interrupt/termination signals with a bounded graceful-shutdown period. Logs use `log/slog`'s JSON handler for structured output.

## Decisions and trade-offs

- **Standard library HTTP stack:** avoids framework dependencies and keeps the initial service easy to understand. More routing machinery can be added only if actual requirements justify it.
- **Separate handler package:** makes HTTP behavior testable with `httptest` without starting a network listener.
- **Explicit server timeouts:** protects against slow or idle clients. The 30-second write timeout is appropriate for this initial synchronous endpoint; long-lived SSE connections will require revisiting it (for example, route-specific servers or a different timeout strategy) before webhook streaming is implemented.
- **Provisional module path:** `chromastone/backend` works locally. Switch it to the canonical repository path before publishing/importing the module externally.

See [decisions/0001-backend-foundation.md](decisions/0001-backend-foundation.md) for the initial decision record.
