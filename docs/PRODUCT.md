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

Milestone 2 adds endpoint generation and management only: a secure public ID, a separate one-time management token, bounded in-memory storage, and an authenticated metadata API. Request capture, request history, SSE, the frontend, persistence, accounts, and deployment remain future milestones.
