# Product overview

chromastone is an all-in-one developer toolkit for building, testing, and debugging backend systems. The product is intended to be publicly accessible, with premium capabilities considered in later phases.

## Product priority

The Webhook Inspector is the flagship workflow. It generates endpoints and lets developers inspect incoming requests, review history, and follow live events in a dashboard. The browser-local utilities follow the webhook MVP.

## Planned capabilities

- Public webhook endpoints, safe request capture, request history, and real-time updates.
- A live dashboard for endpoint and request inspection.
- Browser-local utilities for JSON, JWTs, encodings and hashes, regular expressions, and cron.
- A secure HTTP API runner with server-side request-forgery protections.
- A browser-local SQLite Playground for querying sample data, exploring schemas, and importing and exporting local files.
- Later: durable infrastructure, accounts, usage quotas, and subscriptions.

## Current scope

The workspace includes the live Webhook Inspector and five browser-local utilities. JSON Studio formats, validates, minifies, and compares JSON. JWT Debugger inspects signed JWTs and can check HMAC signatures. Encoding Toolkit converts UTF-8 text and generates SHA-2 digests. Regex Playground highlights JavaScript regex matches, shows capture groups, and previews replacements. Cron Builder creates five-field Unix cron expressions and previews upcoming executions. Cron Builder completes the initial utility scope.

API Runner’s controlled beta lets developers send one HTTP request at a time to approved public API and webhook hosts. The workspace supports query and header editing, request authentication and body formats, text and JSON response inspection, cURL export, and a short session history. Request contents are handled by the Chromastone server. Hosted execution starts disabled, with the workspace labeled **Coming Soon**. General availability requires a separate security and abuse review. [Runner design and release gates](decisions/0002-secure-api-runner.md)

The owner approved SQL Playground as the next browser-local utility, ahead of persistent infrastructure and authentication. Users can run SQLite statements, explore tables and views, import local SQLite or CSV data, and export results or the temporary database. Production builds show **Coming Soon** until the owner enables release. [SQL Playground design](decisions/0003-browser-local-sqlite.md)
