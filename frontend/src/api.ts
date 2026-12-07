export interface Endpoint {
  id: string
  created_at: string
  expires_at: string
  webhook_path: string
}

export interface EndpointResponse {
  endpoint: Endpoint
}

export interface CreatedEndpoint extends EndpointResponse {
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
  /** The original request bytes as standard Base64. */
  raw_body: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  token?: string
  signal?: AbortSignal
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (options.token !== undefined) {
    headers.set('Authorization', `Bearer ${options.token}`)
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    signal: options.signal,
    cache: 'no-store',
  })
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const error = isRecord(body) && isRecord(body.error) ? body.error : {}
    throw new ApiError(
      response.status,
      typeof error.code === 'string' ? error.code : 'http_error',
      typeof error.message === 'string' ? error.message : `Request failed (${response.status})`,
    )
  }

  return response.json() as Promise<T>
}

const endpointsPath = '/api/endpoints'

function endpointPath(id: string) {
  return `${endpointsPath}/${encodeURIComponent(id)}`
}

export const api = {
  async health(signal?: AbortSignal): Promise<{ status: 'ok' }> {
    const result = await request<unknown>('/health', { signal })
    if (!isRecord(result) || result.status !== 'ok') {
      throw new Error('Unexpected backend health response')
    }
    return { status: 'ok' }
  },

  createEndpoint(signal?: AbortSignal) {
    return request<CreatedEndpoint>(endpointsPath, { method: 'POST', signal })
  },

  getEndpoint(id: string, token: string, signal?: AbortSignal) {
    return request<EndpointResponse>(endpointPath(id), { token, signal })
  },

  listRequests(id: string, token: string, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) {
    const query = new URLSearchParams()
    if (page.limit !== undefined) query.set('limit', String(page.limit))
    if (page.offset !== undefined) query.set('offset', String(page.offset))
    const suffix = query.size ? `?${query}` : ''
    return request<RequestPage>(`${endpointPath(id)}/requests${suffix}`, { token, signal })
  },

  getRequest(id: string, requestId: string, token: string, signal?: AbortSignal) {
    const path = `${endpointPath(id)}/requests/${encodeURIComponent(requestId)}`
    return request<RequestDetail>(path, { token, signal })
  },
}
