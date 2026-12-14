import type { RunnerRequest, RunnerResponse } from './runner.ts'

export interface Endpoint {
  id: string
  created_at: string
  expires_at: string
  webhook_path: string
}

export interface CreatedEndpoint {
  endpoint: Endpoint
  management_token: string
}

export interface RequestSummary {
  id: string
  method: string
  received_at: string
  body_size_bytes: number
}

export interface RequestPage {
  requests: RequestSummary[]
  next_offset?: number
}

export interface RequestDetail {
  id: string
  endpoint_id: string
  method: string
  received_at: string
  headers: Record<string, string[]>
  query: Record<string, string[]>
  raw_body: string
}

export const historyLimit = 50
const bodyLimit = 256 * 1024
const idPattern = /^[0-9a-f]{32}$/
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const methodPattern = /^[!#$%&'*+.^_`|~\w-]+$/
const datePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const bodyPattern = /^[A-Za-z0-9+/]*={0,2}$/

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfterMs: number

  constructor(status: number, code: string, message: string, retryAfterMs = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfterMs = retryAfterMs
  }
}

export class InvalidResponse extends Error {
  constructor() {
    super('The backend returned an unexpected response.')
    this.name = 'InvalidResponse'
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  token?: string
  signal?: AbortSignal
  json?: RunnerRequest
  credentials?: RequestCredentials
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isEndpointId(value: unknown): value is string {
  return typeof value === 'string' && idPattern.test(value)
}

export function isManagementToken(value: unknown): value is string {
  return typeof value === 'string' && tokenPattern.test(value)
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && datePattern.test(value) && Number.isFinite(Date.parse(value))
}

function isMethod(value: unknown): value is string {
  return typeof value === 'string' && methodPattern.test(value)
}

function isIntegerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function parseEndpoint(value: unknown): Endpoint {
  if (!isRecord(value) || !isEndpointId(value.id) || !isTimestamp(value.created_at) ||
      !isTimestamp(value.expires_at) || Date.parse(value.expires_at) <= Date.parse(value.created_at) ||
      value.webhook_path !== `/webhooks/${value.id}`) {
    throw new InvalidResponse()
  }
  return { id: value.id, created_at: value.created_at, expires_at: value.expires_at, webhook_path: value.webhook_path }
}

export function parseRequestSummary(value: unknown): RequestSummary {
  if (!isRecord(value) || !isEndpointId(value.id) || !isMethod(value.method) ||
      !isTimestamp(value.received_at) || !isIntegerBetween(value.body_size_bytes, 0, bodyLimit)) {
    throw new InvalidResponse()
  }
  return { id: value.id, method: value.method, received_at: value.received_at, body_size_bytes: value.body_size_bytes }
}

function isStringLists(value: unknown): value is Record<string, string[]> {
  return isRecord(value) && Object.values(value).every((items) =>
    Array.isArray(items) && items.every((item) => typeof item === 'string'))
}

function isBase64Body(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(bodyLimit / 3) ||
      value.length % 4 !== 0 || !bodyPattern.test(value)) return false
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0
  return value.length * 3 / 4 - padding <= bodyLimit
}

function parseRequestDetail(value: unknown, id: string, requestId: string): RequestDetail {
  if (!isRecord(value) || value.id !== requestId || value.endpoint_id !== id ||
      !isMethod(value.method) || !isTimestamp(value.received_at) ||
      !isStringLists(value.headers) || !isStringLists(value.query) || !isBase64Body(value.raw_body)) {
    throw new InvalidResponse()
  }
  return {
    id: requestId, endpoint_id: id, method: value.method, received_at: value.received_at,
    headers: value.headers, query: value.query, raw_body: value.raw_body,
  }
}

function retryAfter(value: string | null): number {
  if (!value) return 0
  if (/^\d+$/.test(value)) return Number(value) * 1000
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0
}

async function fetchAPI(path: string, options: RequestOptions, accept: string): Promise<Response> {
  const headers = new Headers({ Accept: accept })
  if (options.token !== undefined) headers.set('Authorization', `Bearer ${options.token}`)
  if (options.json !== undefined) headers.set('Content-Type', 'application/json')

  const response = await fetch(path, {
    method: options.method ?? 'GET', headers, signal: options.signal, cache: 'no-store', redirect: 'error',
    body: options.json && JSON.stringify(options.json), credentials: options.credentials,
  })
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const error = isRecord(body) && isRecord(body.error) ? body.error : {}
    throw new ApiError(
      response.status,
      typeof error.code === 'string' ? error.code : 'http_error',
      typeof error.message === 'string' ? error.message : `Request failed (${response.status})`,
      retryAfter(response.headers.get('Retry-After')),
    )
  }
  return response
}

async function request(path: string, options: RequestOptions = {}): Promise<unknown> {
  const response = await fetchAPI(path, options, 'application/json')
  try {
    return await response.json()
  } catch {
    throw new InvalidResponse()
  }
}

const endpointsPath = '/api/endpoints'

function endpointPath(id: string) {
  return `${endpointsPath}/${encodeURIComponent(id)}`
}

export const api = {
  async runnerEnabled(signal: AbortSignal): Promise<boolean> {
    const result = await request('/api/runner/status', { signal, credentials: 'omit' })
    return isRecord(result) && result.enabled === true
  },
  async runnerUsage(signal: AbortSignal) {
    const value = await request('/api/runner/usage', { signal, credentials: 'same-origin' })
    if (!isRecord(value) || !isIntegerBetween(value.remaining, 0, 1000) ||
        typeof value.resetAt !== 'string' || !Number.isFinite(Date.parse(value.resetAt))) {
      throw new InvalidResponse()
    }
    return { remaining: value.remaining, resetAt: value.resetAt }
  },
  async executeRunner(json: RunnerRequest, signal: AbortSignal): Promise<RunnerResponse> {
    const value = await request('/api/runner/execute', { method: 'POST', credentials: 'same-origin', signal, json })
    if (!isRecord(value) || !isIntegerBetween(value.status, 200, 599) || typeof value.status_text !== 'string' ||
        !isIntegerBetween(value.duration_ms, 0, Number.MAX_SAFE_INTEGER) || !isIntegerBetween(value.body_bytes, 0, 1024 * 1024) ||
        typeof value.truncated !== 'boolean' || typeof value.body !== 'string' || value.body.length > 1024 * 1024 ||
        (value.body_state !== 'text' && value.body_state !== 'empty' && value.body_state !== 'unsupported') ||
        !Array.isArray(value.headers) || value.headers.length > 4096 ||
        !value.headers.every((field: unknown) => isRecord(field) && typeof field.name === 'string' && typeof field.value === 'string')) {
      throw new InvalidResponse()
    }
    return {
      status: value.status, status_text: value.status_text, duration_ms: value.duration_ms, body_bytes: value.body_bytes,
      headers: value.headers, body: value.body, body_state: value.body_state, truncated: value.truncated,
    }
  },
  async health(signal?: AbortSignal): Promise<{ status: 'ok' }> {
    const result = await request('/health', { signal })
    if (!isRecord(result) || result.status !== 'ok') throw new InvalidResponse()
    return { status: 'ok' }
  },

  async createEndpoint(signal?: AbortSignal): Promise<CreatedEndpoint> {
    const value = await request(endpointsPath, { method: 'POST', signal })
    if (!isRecord(value) || !isManagementToken(value.management_token)) throw new InvalidResponse()
    return { endpoint: parseEndpoint(value.endpoint), management_token: value.management_token }
  },

  async getEndpoint(id: string, token: string, signal?: AbortSignal): Promise<Endpoint> {
    const value = await request(endpointPath(id), { token, signal })
    if (!isRecord(value)) throw new InvalidResponse()
    const endpoint = parseEndpoint(value.endpoint)
    if (endpoint.id !== id) throw new InvalidResponse()
    return endpoint
  },

  async listRequests(id: string, token: string, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal): Promise<RequestPage> {
    const query = new URLSearchParams()
    if (page.limit !== undefined) query.set('limit', String(page.limit))
    if (page.offset !== undefined) query.set('offset', String(page.offset))
    const suffix = query.size ? `?${query}` : ''
    const value = await request(`${endpointPath(id)}/requests${suffix}`, { token, signal })
    if (!isRecord(value) || !Array.isArray(value.requests) || value.requests.length > (page.limit ?? historyLimit) ||
        (value.next_offset !== undefined && !isIntegerBetween(value.next_offset, (page.offset ?? 0) + 1, historyLimit))) {
      throw new InvalidResponse()
    }
    return { requests: value.requests.map(parseRequestSummary), next_offset: value.next_offset }
  },

  async getRequest(id: string, requestId: string, token: string, signal?: AbortSignal): Promise<RequestDetail> {
    const path = `${endpointPath(id)}/requests/${encodeURIComponent(requestId)}`
    return parseRequestDetail(await request(path, { token, signal }), id, requestId)
  },

  async openEvents(id: string, token: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const response = await fetchAPI(`${endpointPath(id)}/events`, { token, signal }, 'text/event-stream')
    if (!response.body || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
      void response.body?.cancel().catch(() => {})
      throw new InvalidResponse()
    }
    return response.body
  },
}
