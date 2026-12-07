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

## Generate a webhook endpoint

Milestone 2 provides endpoint creation and management. The relative `/webhooks/{id}` path is returned for the later request-capture milestone; it does not accept webhook requests yet. The examples below use Git Bash and `jq`:

```bash
created=$(curl -fsS -X POST http://localhost:8080/api/endpoints)
printf '%s\n' "$created" | jq .

endpoint_id=$(printf '%s' "$created" | jq -r '.endpoint.id')
management_token=$(printf '%s' "$created" | jq -r '.management_token')
curl -fsS -H "Authorization: Bearer $management_token" \
	"http://localhost:8080/api/endpoints/$endpoint_id" | jq .
```

The management token is disclosed only in the creation response. Keep it private and do not save it in source control or logs.

## Verify the backend

From `backend/`:

```powershell
gofmt -w .\cmd .\internal
go test ./...
go vet ./...
go build ./...
```

The Go module uses the canonical repository path `github.com/halwaii/chromastone/backend`.
