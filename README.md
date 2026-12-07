# chromastone

A developer toolkit for building, testing, and debugging backend systems. This repository is being built incrementally; see [docs/ROADMAP.md](docs/ROADMAP.md) for the planned milestones and [docs/PROGRESS.md](docs/PROGRESS.md) for current status.

## Run the backend

Requires Go 1.22 or later.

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

## Generate and send a webhook request

Milestone 2 provides endpoint creation and management. Milestone 3 adds the public receiver at the returned `/webhooks/{id}` path. The examples below use Git Bash and `jq`:

```bash
created=$(curl -fsS -X POST http://localhost:8080/api/endpoints)
printf '%s\n' "$created" | jq .

endpoint_id=$(printf '%s' "$created" | jq -r '.endpoint.id')
management_token=$(printf '%s' "$created" | jq -r '.management_token')
curl -fsS -H "Authorization: Bearer $management_token" \
	"http://localhost:8080/api/endpoints/$endpoint_id" | jq .

curl -i -X PUT --data-binary 'plain text, not JSON' \
	-H 'Content-Type: text/plain' \
	"http://localhost:8080/webhooks/$endpoint_id?source=manual&source=git-bash"
```

The management token is disclosed only in the creation response. Keep it private and do not save it in source control or logs.

Endpoint creation is limited per transport peer to 5 requests per minute by default. Configure `CHROMASTONE_ENDPOINT_CREATE_LIMIT` and `CHROMASTONE_ENDPOINT_CREATE_WINDOW` (Go duration syntax, such as `2m`) to change the limit. The limiter uses the connection's remote address and deliberately ignores `X-Forwarded-For` and similar headers. Behind a proxy, requests share that proxy's limit unless trusted-proxy support is deliberately added.

Rate limiting is per process and is not distributed abuse protection. The limiter tracks at most 10,000 peers; while full, previously unseen peers receive `429` until an existing window expires. Endpoint revocation and registry-cleanup optimization remain future work.

The receiver accepts bodies up to 256 KiB and returns `202 Accepted` with a request ID. `Authorization`, `Proxy-Authorization`, `Cookie`, and `Set-Cookie` headers are redacted before capture. In this milestone the default capture sink does not retain request records; request history/storage is a later milestone. Request bodies may contain sensitive data and are neither returned nor logged.

## Verify the backend

From `backend/`:

```powershell
gofmt -w .\cmd .\internal
go test ./...
go vet ./...
go build ./...
```

The Go module uses the canonical repository path `github.com/halwaii/chromastone/backend`.
