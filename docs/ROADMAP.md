# Roadmap

Milestones are completed in order and require explicit approval before starting the next one.

1. **Backend foundation** — Go HTTP server, configurable listen address, JSON health endpoint, server timeouts, graceful shutdown, structured logs, handler test, and initial documentation.
2. **JSON Studio** — client-side format, validate, minify, and diff workflows.
3. **Webhook capture foundation** — unique public endpoints, safe request capture, and SSE delivery.
4. **API Runner** — HTTP request execution with SSRF defenses and tests.
5. **Persistence and endpoint management** — evaluate PostgreSQL and Redis requirements before introducing either dependency.
6. **Authentication and monetization discovery** — define identity, quotas, and premium subscription requirements before implementation.

The order and scope of future milestones may change based on user feedback and product validation.
