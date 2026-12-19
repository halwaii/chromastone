# Development and deployment

## Run the backend

Requires Go 1.25 or later.

From the `backend/` directory, run:

```powershell
go run ./cmd/server
```

The server listens on `:8080` by default. Set `CHROMASTONE_ADDR` to override the listen address, for example `:9090`.

Check its health endpoint:

```powershell
Invoke-RestMethod http://localhost:8080/health
```

Expected response: `status: ok`.

## Run the production container

From the repository root, build the frontend and backend into one image and run it locally:

```sh
docker build -t chromastone:local .
docker run --rm --read-only -p 127.0.0.1:8080:8080 chromastone:local
```

Open `http://127.0.0.1:8080`. Go serves the compiled workspace, API, webhook receiver, and SSE from the same origin. The container runs as an unprivileged user. `CHROMASTONE_ADDR` takes precedence over the hosting platform's numeric `PORT`, then the server falls back to `:8080`. For a different container port, set `-e PORT=8182` and map the container port accordingly.

Without Docker, run `npm ci` and `npm run build` in `frontend/`, then run Go from `backend/` with `CHROMASTONE_STATIC_DIR` set to `../frontend/dist`. The regular Vite workflow below still works.

Production hosting needs HTTPS termination at an edge that preserves streaming and disables buffering on the SSE route. Use a read timeout longer than the 15-second heartbeat. Only set `CHROMASTONE_TRUSTED_PROXY_CIDRS` to explicit CIDRs for proxies you control. That edge must overwrite `X-Forwarded-For` or append its verified client address, and the origin should accept traffic only from the edge. Keep request headers, URLs with query strings, credentials, and payloads out of proxy logs. See [architecture and remaining limits](ARCHITECTURE.md#production-boundary).

## Hosted Runner beta review

For release gates, pricing assumptions and the manual operator checklist, see the [security audit](HOSTED_BETA_SECURITY_AUDIT.md) and [Render readiness review](HOSTED_BETA_RENDER_READINESS.md).

Hosted Mode is off by default and requires enabled GitHub authentication, PostgreSQL migrations, an explicit internal-account allowlist, and the existing exact destination allowlist. Browser Mode remains anonymous. For local testing, quota configuration, and deployment prerequisites, see [the Hosted Runner ADR](decisions/0005-hosted-runner-quotas.md).

## Run the frontend

The UI uses a shared slate-and-lavender workbench design with bundled Space Grotesk and DM Sans fonts. The landing page includes the animated black cat logo with pause and reduced-motion support, a selectable sample webhook inspector, and a searchable tool directory. See [UI design decisions and research](UI_REVAMP.md) for the visual system, accessibility, and motion choices.

Keep the Go server running in its own terminal. In a second terminal, use Node.js 24 and npm from the repository root:

```sh
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173` and choose **Open Workspace**. Use **Create endpoint** or **Connect existing** with an endpoint ID and management token. Copy the webhook URL, send a request to it, and select the captured request to inspect its body, headers, or query parameters. Choose a tool in the workspace sidebar. Use **Open sidebar** at the top left to open it on a phone or restore it on desktop. The Webhook Inspector and API Runner headers show the Go health check. Use **Check backend connection** if you start or restart Go after opening the workspace.

The Vite development server proxies `/health`, `/api`, and `/webhooks/` to `http://127.0.0.1:8080`. Set `CHROMASTONE_PROXY_TARGET` to a different backend origin if you changed `CHROMASTONE_ADDR`. A webhook URL copied from a local Vite server is reachable only from machines that can reach that server.

For workspace usage, see [the tool guide](TOOLS.md).

## Frontend verification

From `frontend/`, verify the app with:

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

To run the workspace browser tests, use `npx playwright install chromium` once, then `npm run test:e2e`. The tests start isolated Go and Vite servers on ports 18082 and 15174. To test JSON Studio only, run `npm run test:e2e -- json-studio.spec.ts`.

## Verify the backend

From `backend/`:

```powershell
gofmt -w .\cmd .\internal
go test ./...
go vet ./...
go build ./...
```

The Go module uses the canonical repository path `github.com/halwaii/chromastone/backend`.

## Final production launch checklist

- [x] Confirm the public HTTPS hostname and verify the landing, privacy, and social image responses.
- [x] Configure canonical URLs and matching `og:url` tags for the landing and privacy pages, and absolute `og:image` and `twitter:image` URLs for the landing card. The privacy page uses a text summary card.
- [ ] After deploying the metadata update, check that the live initial HTML contains the expected absolute URLs and refresh the landing and privacy share previews on the launch platforms. [Open Graph protocol](https://ogp.me/)
- [ ] Verify direct GETs to `/`, `/privacy`, `/robots.txt`, `/assets/chromastone-icon.svg`, and `/assets/chromastone-social.png`. Check titles, media types, favicon rendering, and the preview on the platforms used for launch. Confirm all available tool links still use hash navigation and work with keyboard and mobile input.
- [ ] Confirm robots rules allow the landing and privacy pages and disallow the API and webhook path prefixes. Robots rules guide crawlers. Authorization protects management data. [Robots.txt guidance](https://developers.google.com/search/docs/crawling-indexing/robots/intro)
- [ ] Verify Railway health checks, one active replica, usage alerts, and log access and retention. Run the [Railway ingress verification](RAILWAY_INGRESS_VERIFICATION.md). Use synthetic data to confirm webhook capture, history, authentication, expiry, and SSE reconnection through the public edge.
