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

The workspace includes the live Webhook Inspector, JSON Studio, JWT Debugger, Encoding Toolkit, and Regex Playground. JSON Studio formats, validates, minifies, and compares JSON. JWT Debugger inspects signed JWTs and can check HMAC signatures. Encoding Toolkit converts UTF-8 text and generates SHA-2 digests. Regex Playground highlights JavaScript regex matches, shows capture groups, and previews replacements. These utilities work locally in the browser. API Runner and accounts remain future work.
