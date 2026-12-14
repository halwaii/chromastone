# ADR 0004 · Optional GitHub authentication

Status: implemented for review. Authentication and Hosted Mode default to off.

Phase 2 uses the session guard for Hosted Mode and adds database readiness checks and bounded OAuth login admission. See [Hosted Runner quotas](0005-hosted-runner-quotas.md).

## Request lifecycle

1. The React provider calls `GET /api/auth/status` to discover availability and `GET /api/auth/me` for the current profile. An anonymous browser can use the existing tools throughout.
2. The sign-in link navigates to `GET /api/auth/github/login`. Go generates independent random state, PKCE verifier, and browser binding. The binding goes in an HttpOnly cookie, while the server keeps its hash and the verifier in a bounded, five-minute map. GitHub receives the state and the SHA-256 challenge.
3. GitHub returns to the fixed `GET /api/auth/github/callback`. Go verifies the browser cookie and matching state, then consumes the attempt under a mutex before any provider call. A denial or provider failure also consumes a valid attempt. The configured backend exchanges the code plus verifier and calls GitHub's user endpoint. Provider tokens live only in memory during that operation. The OAuth app requests public identity with no scopes and rejects tokens carrying additional scopes. The server redirects to a fixed local location.
4. In a PostgreSQL transaction, Go inserts the account or updates the username on conflict with the unique GitHub numeric ID, revokes the session presented by the browser, and inserts a new session. The browser receives a random 256-bit token. The database receives only its SHA-256 hash. A rename leaves the internal account ID intact.
5. A session lookup hashes the cookie and joins the account to an unexpired session. `RequireSession` exposes the internal ID in context for future features and checks the exact configured origin on mutations. `POST /api/auth/logout` uses the same origin policy, revokes the current session, and clears its cookie. If revocation fails, the UI reports the failure and allows retry.

## Data and boundaries

| Table | Purpose |
| --- | --- |
| `auth_users` | Internal bigint primary key, unique positive GitHub numeric ID, bounded public login |
| `auth_sessions` | 32-byte hash as primary key, user foreign key with cascading delete, absolute expiration, indexes for expiration and user lookup |
| `auth_migrations` | Applied migration filenames. A transaction-level advisory lock serializes migration commands. |

Opaque sessions allow immediate server-side revocation with one database lookup. A self-contained JWT would require an additional revocation mechanism and key rotation policy to offer the same logout guarantee. A five-connection pgx pool reuses PostgreSQL connections and follows server shutdown. Auth queries have three-second deadlines, and expired sessions are deleted in batches of at most 500 per minute. Lookups enforce expiration independently of cleanup.

Production cookies use the `__Host-` prefix, HTTPS, HttpOnly, SameSite=Lax, and no Domain attribute. Lax allows the top-level GitHub callback. HTTP cookies require explicit loopback development mode. The trusted origin and callback come from configuration. Browser-supplied redirect targets and forwarded host headers are outside the flow. The GitHub HTTP client calls fixed endpoints with bounded responses and refuses redirects. Same-origin POST checks require one exact Origin header and work without CORS. The only account response fields are username and a fixed GitHub avatar URL. The avatar request uses no referrer.

The application keeps OAuth codes, cookies, provider tokens, and database errors out of its logs. Before any approved rollout, verify ingress and platform logs also omit auth query strings and cookies. A process restart invalidates pending sign-ins. Keep auth on one replica while attempts are in memory. Expiry and capacity bound the login map and an eight-slot limit bounds concurrent GitHub exchanges. A sustained ingress flood can still temporarily fill the login map. Verify edge protections before external activation.

## Setup and operations

1. In GitHub Developer settings, register a separate local OAuth App. Use `http://127.0.0.1:8080` for the homepage and `http://127.0.0.1:8080/api/auth/github/callback` for the authorization callback. Copy its client ID and generate a client secret. [GitHub OAuth flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
2. Create a dedicated local PostgreSQL database. Set the variables in [the example](../auth.env.example) in the backend process environment. Set the flag to `true`. Local PostgreSQL without TLS requires an explicit loopback DSN with `sslmode=disable`. Production should use an isolated database and a TLS-verified DSN.
3. From `backend/`, run `go run ./cmd/server migrate-auth`. Use a migration role allowed to create and alter auth objects. For deployed operation, give the runtime role access only to normal auth data operations. Apply migrations explicitly before enabling auth.
4. Build the frontend with `npm run build`. Set `CHROMASTONE_ADDR=127.0.0.1:8080` and `CHROMASTONE_STATIC_DIR=../frontend/dist`, then run `go run ./cmd/server` from `backend/`. Open that configured origin, sign in and out, and confirm Browser Mode works while signed out. Alternatively, register the Vite origin and its exact callback and use Vite's existing same-origin proxy.
5. For a later approved rollout, set a fresh production OAuth app, use HTTPS and `CHROMASTONE_AUTH_LOCAL=false`, and apply the schema before enabling the flag. Keep `CHROMASTONE_RUNNER_ENABLED=false`. Roll back by disabling auth and restarting or restoring the prior reviewed image. Leave the additive schema in place. If sessions must be invalidated across the rollback, revoke them in PostgreSQL before re-enabling auth.

Once enabled, the current milestone accepts any eligible GitHub user who can complete OAuth. Beta eligibility, usage quotas, and wiring the guard into Hosted execution are later milestones.

## Engineering walkthrough

Start at `backend/cmd/server/main.go`. The server creates the auth service alongside existing handlers. `auth.Wrap` takes requests under `/api/auth/` and passes every other request to the existing application. This keeps the sign-in feature optional and the unauthenticated request path independent of PostgreSQL.

`handler.go` coordinates the browser flow. Think of OAuth state as a one-time receipt. The callback must present that receipt and the cookie issued to the browser that started sign-in. The separate PKCE verifier proves to GitHub that the backend redeeming the code also started authorization. `github.go` handles the two provider calls, so the browser never receives the client secret or the GitHub access token.

`store.go` coordinates PostgreSQL. A database transaction treats account update and session rotation as one operation. The unique GitHub ID prevents two requests from creating duplicate accounts, even when they arrive together. The session identifier is random and only its hash is stored. On later requests, the server hashes the cookie again and looks for a live session.

`frontend/src/Account.tsx` reads server state and renders the corresponding account controls. The browser sends the session cookie automatically on same-origin API calls. JavaScript only sees the account status, username, and avatar URL.
