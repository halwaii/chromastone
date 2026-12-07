# Product overview

chromastone is an all-in-one developer toolkit for building, testing, and debugging backend systems. The product is intended to be publicly accessible, with premium capabilities considered in later phases.

## Product priority

The webhook inspector is the flagship workflow: generate an endpoint, inspect incoming requests, review history, and follow live events in a dashboard. Client-side JSON/JWT utilities follow the webhook MVP rather than preceding it.

## Planned capabilities

- Public webhook endpoints, safe request capture, request history, and real-time updates.
- A live dashboard for endpoint and request inspection.
- Client-side JSON formatting, validation, minification, diffing, and JWT inspection.
- A secure HTTP API runner with server-side request-forgery protections.
- Later: durable infrastructure, accounts, usage quotas, and subscriptions.

## Current scope

Milestones 2 and 3 provide secure endpoint generation and a public receiver for bounded requests. Milestone 4 adds authenticated request history with bounded in-memory retention. Milestone 5 adds an authenticated live stream of request summaries. Milestone 6 introduces the landing page and navigable workspace. The Webhook Inspector shows an empty-state preview and checks backend health. Endpoint management in the workspace, the other tools, accounts, and deployment remain future work.
