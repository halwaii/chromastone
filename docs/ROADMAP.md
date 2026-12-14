# Roadmap

Milestones are completed in order and require explicit approval before starting the next one.

1. **Backend foundation (completed)** — Go HTTP server, configurable listen address, JSON health endpoint, server timeouts, graceful shutdown, structured logs, handler test, and initial documentation.
2. **Webhook endpoint generation (completed)** — secure endpoint IDs and management tokens, bounded in-memory registry, and authenticated metadata management.
3. **HTTP request capture (completed)** — receive and safely capture requests sent to generated webhook paths.
4. **Request history and storage (completed)** — retain bounded history in memory and expose authenticated summary and detail APIs.
5. **Real-time SSE broadcasting (completed)** — stream retained request summaries to authenticated clients.
6. **Frontend foundation (completed)** — landing, workspace navigation, and typed client with backend health verification.
7. **Live webhook inspector dashboard (completed)** — connect the dashboard to endpoint management, request inspection, and reconciling live updates.
8. **Security review and public MVP deployment**
   - **8A — Production readiness and pre-launch hardening (completed)** — container packaging, same-origin Go serving, admission controls, and essential inspector usability.
   - **8B — Public MVP deployment** — the live Webhook Inspector is hosted on Railway.
9. **Client-side developer utilities**
   - **9A — JSON Studio (completed)** — browser-local formatting, validation, minification, and comparison.
   - **9B — JWT Debugger (completed)** — browser-local decoding, claim inspection, and optional HMAC signature verification.
   - **9C — Encoding Toolkit (completed)** — browser-local UTF-8 conversions and SHA-2 digests.
   - **9D — Regex Playground (completed)** — browser-local JavaScript matches, capture inspection, and replacement previews.
   - **9E — Cron Builder (implemented)** — visual and manual Unix cron editing with UTC and browser-local previews. This is the final utility in the initial launch scope.
10. **API Runner** — free Browser Mode for CORS-enabled APIs, available by default after review and deployment. Hosted Mode retains its independent default-off gate, destination allowlist, and security review requirements.
11. **SQL Playground (browser-local, unreleased by default)** — run and learn SQLite with a temporary database, schema explorer, CSV and SQLite file import, and results export. The owner approved this utility ahead of persistent infrastructure and authentication.
12. **December 2026 Hosted API Runner closed beta** — Phase 1 adds optional PostgreSQL accounts, GitHub OAuth and sessions. Phase 2 adds authenticated execution, closed-beta eligibility, persisted quotas, conservative byte reservations, and concurrency controls. Isolated deployment with independently verified egress and beta release approval remain separate. Browser Mode stays anonymous and Railway production stays separate. Hosted Mode remains disabled until the release gates pass.
13. **Post-launch** — saved requests, collections, Cloud Sync, cross-device workspaces, and subscription billing.

The order and scope of future milestones may change based on user feedback and product validation.
