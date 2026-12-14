# ADR 0005 Hosted API Runner beta

Status: proposed for owner review. Both production flags remain off.

## Request lifecycle

1. The anonymous capability endpoint reports whether Hosted Mode is configured. Browser Mode uses its existing dedicated Fetch worker with credentials omitted. A Browser Mode error never selects Hosted Mode.
2. The workspace calls `GET /api/runner/usage` only for a signed-in user on a Hosted Mode instance. The result contains the effective remaining attempts and the next UTC midnight. It excludes internal account IDs, global counters, and database diagnostics.
3. `POST /api/runner/execute` uses the same-origin session cookie. `auth.RequireSession` checks the canonical request host, verifies exactly one matching Origin on writes, looks up the unexpired session, and sets the immutable internal account ID in the request context. The runner's separate allowlist uses that ID. Signing in establishes identity. The closed-beta allowlist authorizes that identity to use this particular feature. An empty allowlist authorizes nobody.
4. The request passes through the existing Fetch Metadata, content type, trusted client-IP admission, and process-wide limits. The runner acquires account and global slots and commits a daily reservation before it reads the capped execution request. A committed reservation counts even if the request is later invalid, canceled, interrupted, or fails upstream. A request rejected by authentication, eligibility, or capacity never charges a daily budget.
5. The existing transport applies method, URL, header, body and exact destination restrictions. It validates DNS and pins an allowed address while preserving the original TLS identity. The transport copies only explicitly composed upstream parameters. Chromastone OAuth tokens and browser session cookies never enter that transport. It does one request, follows no redirects, and retains no request or response content.
6. The runner sends either the bounded result or a structured error. `defer` releases both local admissions even on errors and cancellation. `429 quota_exhausted` carries seconds until the next UTC midnight. Concurrency and existing IP limits produce their own retry delays. A database error returns `503` before upstream execution. An ambiguous commit may consume an attempt without execution, which preserves the budget.

## Database and resource accounting

The existing `migrate-auth` command applies `002_hosted_usage.sql` under the migration lock.

| Table | Key | Stored values |
| --- | --- | --- |
| `runner_daily_global` | UTC day | Attempt count and total reserved bytes |
| `runner_daily_account` | UTC day and bigint internal account ID | Attempt count, with an account foreign key |

The date prefix supports retention cleanup. The global row serializes budget changes for the day. In `postgresQuota.reserve`, a conditional `INSERT ... ON CONFLICT DO UPDATE ... WHERE` increments global attempts and bytes only when both fit. The same transaction then increments the account row subject to its limit. A failed account predicate returns an error and rolls back the global change. PostgreSQL checks the predicate under the row lock even with simultaneous requests. All callers acquire the global row first. The runner releases database locks before validation, DNS or network I/O. The UTC day comes from the database transaction timestamp, so local machine time zones do not affect bucket selection.

The byte reservation adds the configured request and captured response limits, two header limits, the URL limit and one byte for truncation detection. Reservations are nonrefundable for the day. This bounds that application-level estimate across restarts and avoids double credit when a client disconnects or a process crashes. It is not a measurement of billed bandwidth. TLS, framing, retransmission, DNS, response encoding, ingress and provider accounting can differ. The periodic aggregate log reports admitted attempts, execution-route rejections at the runner, quota exhaustion, captured response bytes and elapsed execution milliseconds. It has no per-user or per-target labels. Retention cleanup removes up to 100 global and 500 account rows per minute that are older than 30 days.

Rate limits govern how fast requests can arrive. Daily quotas limit cumulative attempts and reservations. Concurrency limits bound active work and release capacity as handlers finish. These controls are layered. The process-local account slots and existing IP limiter require one serving replica, as does the in-memory OAuth attempt store. Persistent daily limits survive restarts, but process-local slots and OAuth rate windows do not. Coordinate restarts so replicas do not overlap.

## Local testing and configuration

1. Follow the [local OAuth setup](0004-github-authentication.md#setup-and-operations). Use a dedicated test database, dedicated loopback OAuth app and synthetic inputs. Run `go run ./cmd/server migrate-auth` in `backend/`. Both auth and Hosted Mode validate the database/schema on startup when enabled.
2. Keep Hosted Mode off while you sign in once. In the dedicated database, look up your account's internal `id` in `auth_users` via your known numeric GitHub ID. Set `CHROMASTONE_RUNNER_ACCOUNT_IDS` to the approved comma-separated internal IDs, then configure the existing exact hostname allowlist with an approved test destination you control. Keep the runner otherwise off until ready to exercise the test.
3. On that isolated local process only, set `CHROMASTONE_AUTH_ENABLED=true` and `CHROMASTONE_RUNNER_ENABLED=true`. Restart. Check signed-out, ineligible and eligible sessions in the workspace, and confirm Browser Mode works while signed out. Use low daily limits for quota testing. Turn Hosted Mode off and restart when finished.
4. Supply `CHROMASTONE_AUTH_TEST_DATABASE_URL` for the Go integration suite. The tests create isolated schemas. Run `go test -race ./...` with a supported Go/CGO toolchain, then run the frontend Playwright suite and the production Docker smoke workflow.

Optional beta ceilings may only be lowered. `CHROMASTONE_RUNNER_ACCOUNT_DAILY` defaults to 50 and `CHROMASTONE_RUNNER_GLOBAL_DAILY` to 1000. `CHROMASTONE_RUNNER_GLOBAL_DAILY_BYTES` defaults to 768 MiB and cannot be lower than one reservation. Existing `MAX_CLIENT_CONCURRENT` and `MAX_CONCURRENT` caps also apply to the account/global slots (2 and 10 by default). Existing stricter client/IP rate, request, header, and URL limits still apply. The response capture ceiling is 512 KiB and the existing deadline ceiling is 10 seconds.

## Engineering walkthrough

- Start with `cmd/server/main.go`. It builds the auth service and calls `ConfigureHosted` before listening. The service opens a bounded three-connection quota pool only when Hosted Mode is enabled. Startup checks run with a three-second context. A startup failure emits a generic error. The separate OAuth pool stays bounded.
- In `api/runner.go`, think of an `http.Handler` as a function that accepts a request and a response writer. Middleware wraps that function. The auth wrapper calls the next handler only after verifying the cookie and Origin. A private context key lets `auth.UserID(r.Context())` retrieve server-derived identity without adding it to the JSON request.
- In `runner/quota.go`, `quotaStore` is a small interface. The concrete PostgreSQL implementation owns queries. Tests can inject a budget that rejects or returns an error and verify execution never reaches the transport. `accountSlots.acquire` locks a mutex briefly to make incrementing and checking one operation, then returns a closure that decrements the counters. `defer release()` keeps cleanup close to successful acquisition.
- `pgx.BeginFunc` commits when the callback returns nil and rolls back on error. Read the global upsert before the account upsert. Together their predicates and transaction boundary protect the quota under concurrent processes. After commit, `r.Context()` still carries cancellation to the independent DNS and transfer deadline. A committed reservation deliberately remains charged if the client disappears.
- In `api/oauth.go` both fixed windows run before the login handler creates state. They reuse the same trusted-proxy policy used for runner and webhook ingress and keep both the rate-window table and issuance over the pending-state TTL bounded.

## Release prerequisites

Do not enable production based on passing tests alone. Verify single-replica ingress and exact trusted proxy boundaries, log redaction, secure real OAuth, isolated database roles and backups, resource limits, alerts and measured cost. Independently deny internal and special-use egress across IPv4 and IPv6 and restrict destinations and ports to approved upstreams. Keep verified TLS and application-side DNS checks in place. Use staging fixtures to verify edge rules, timeouts and an emergency disable/restart. No hosting, infrastructure provisioning, or feature activation is part of this change.
