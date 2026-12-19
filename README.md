<div align="center">
  <img src="frontend/public/assets/chromastone-icon.svg" alt="Chromastone cat logo" width="84" />
  <h1>Chromastone</h1>
  <p>A unified developer toolkit for building, testing, and debugging backend systems.</p>
  <p><strong><a href="https://chromastone.site/">https://chromastone.site/</a></strong></p>
  <p>
    <img src="https://img.shields.io/badge/Go-00ADD8?logo=go&amp;logoColor=white" alt="Go" />
    <img src="https://img.shields.io/badge/React-20232A?logo=react" alt="React" />
    <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript" />
  </p>
  <img src="docs/screenshots/workspace-sidebar/desktop-open.png" alt="Chromastone JSON Studio workspace with formatted output and tool sidebar" width="1000" />
  <p><sub>JSON Studio in the development workspace.</sub></p>
</div>

## Tools

| Tool | What it does | Status |
| --- | --- | --- |
| Webhook Inspector | Capture and inspect live HTTP requests, headers and payloads. | Public |
| JSON Studio | Format, minify, validate and compare JSON. | Public |
| JWT Debugger | Decode tokens, inspect claims and verify HMAC signatures. | Public |
| Encoding Toolkit | Convert Base64, Base64URL, URL escapes and hex, or generate SHA-2 hashes. | Public |
| Regex Playground | Test JavaScript patterns, capture groups and replacements. | Public |
| Cron Builder | Build Unix cron expressions and preview scheduled runs. | Public |
| API Runner | Send HTTP requests directly to CORS-enabled APIs and inspect responses. | Public (Browser Mode) |
| API Runner Hosted Mode | Execute requests through an allowlisted Go service. | Closed-beta implementation, disabled by default |
| SQL Playground | Run SQLite queries, import data and explore tables in the browser. | Unreleased, available in local development |

Public tools work without an account. Local utilities process input in your browser. See the [tool guide](docs/TOOLS.md) for usage and limits.

## Architecture

```mermaid
flowchart LR
    D[Developer] --> UI
    subgraph Browser
        UI[React + TypeScript workspace] --> Local[Local tools, gated SQLite WASM]
        UI --> Direct[API Runner Browser Mode]
    end
    subgraph Server[Go backend]
        API[HTTP API] --> History[In-memory webhook history]
        Receiver[Webhook receiver] --> History
        History --> SSE[SSE stream]
        API -.-> Auth[Optional GitHub auth]
        API -.-> Hosted[Optional Hosted Runner]
        Auth -.-> DB[(PostgreSQL)]
        Hosted -.-> DB
    end
    UI --> API
    SSE --> UI
    External[External services and APIs] --> Receiver
    Direct -->|CORS requests| External
    Hosted -.->|Allowlisted requests| External
```

### Webhook execution flow

```mermaid
sequenceDiagram
    actor Dev as Developer
    participant UI as Workspace
    participant Go as Go backend
    participant Ext as External service
    Dev->>UI: Create endpoint
    UI->>Go: POST /api/endpoints
    Go-->>UI: Endpoint ID, URL path and management token
    UI->>Go: Subscribe to authenticated SSE
    Ext->>Go: HTTP request to webhook URL
    Go->>Go: Retain capture in memory
    Go-->>Ext: 202 Accepted
    Go-->>UI: SSE request summary
    Dev->>UI: Select captured request
    UI->>Go: Fetch authenticated request detail
    Go-->>UI: Headers, query and body
```

## Technology stack

React, TypeScript, Vite and Tailwind CSS (frontend) · Go (backend) · Server-Sent Events (live updates) · PostgreSQL (optional accounts and quotas) · Docker (container) · Railway (public hosting).

## Quick start

Requires Go 1.25+ and Node.js 24+ with npm.

```sh
git clone https://github.com/halwaii/chromastone.git
cd chromastone/backend
go run ./cmd/server
```

In another terminal, from the repository root:

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The Go API runs on port 8080.

**Production container** (requires Docker, from repository root):

```sh
docker build -t chromastone:local .
docker run --rm --read-only -p 127.0.0.1:8080:8080 chromastone:local
```

Open [localhost:8080](http://localhost:8080).

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Tool usage](docs/TOOLS.md) · [Webhook API](docs/API.md) · [Authentication](docs/decisions/0004-github-authentication.md) · [Security and privacy](https://chromastone.site/privacy) · [Development and deployment](docs/DEVELOPMENT.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md)

## Contributing

Open an [issue](https://github.com/halwaii/chromastone/issues) to discuss a bug or proposed feature. Follow [AGENTS.md](AGENTS.md), create a feature branch, verify and document changes, and submit a pull request targeting `main` for review.
