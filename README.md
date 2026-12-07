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

## Verify the backend

From `backend/`:

```powershell
gofmt -w .\cmd .\internal
go test ./...
go vet ./...
go build ./...
```

The Go module currently uses the local path `chromastone/backend`. Replace it with the canonical repository module path once the hosting organization and repository URL are decided.
