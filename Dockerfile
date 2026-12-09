FROM node:24-bookworm-slim AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_SQL_PLAYGROUND_ENABLED=false
ARG VITE_API_RUNNER_DIRECT_ENABLED=false
RUN npm run build

FROM golang:1.27-alpine AS backend
WORKDIR /build
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /chromastone ./cmd/server

FROM scratch
WORKDIR /app
COPY --from=backend /chromastone /app/chromastone
COPY --from=backend /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=frontend /build/dist/ /app/frontend/
ENV CHROMASTONE_STATIC_DIR=/app/frontend
EXPOSE 8080
USER 65532:65532
ENTRYPOINT ["/app/chromastone"]
