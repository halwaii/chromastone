import { jsonInputLimit, runJsonJob, utf8Size } from './json-engine.ts'

export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export const bodyModes = ['None', 'JSON', 'Raw Text', 'URL-encoded form'] as const
export const authModes = ['None', 'Bearer Token', 'Basic Auth', 'API Key'] as const

type Method = typeof methods[number]
export type BodyMode = typeof bodyModes[number]
export type AuthMode = typeof authModes[number]
export type Field = { name: string; value: string }
export type Row = Field & { id: number; enabled: boolean }
type Auth = { mode: AuthMode; name: string; secret: string; location: 'header' | 'query' }

export interface Draft {
  method: Method
  url: string
  query: Row[]
  headers: Row[]
  form: Row[]
  auth: Auth
  bodyMode: BodyMode
  body: string
}

export interface RunnerRequest {
  method: Method
  url: string
  headers: Field[]
  body: string
}

export interface RunnerResponse {
  status: number
  status_text: string
  duration_ms: number
  body_bytes: number
  headers: Field[]
  body: string
  body_state: 'text' | 'empty' | 'unsupported'
  truncated: boolean
}

export interface HistoryEntry {
  method: Method
  destination: string
  time: number
  status: number | 'Failed' | 'Cancelled' | 'Timed out'
  duration: number
}

export const rowLimit = 128
const urlLimit = 4 * 1024
const headerLimit = 16 * 1024
const invalidHeaderName = /[^!#$%&'*+.^_`|~\w-]/
const reservedHeaders = new Set([
  'host', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'expect',
  'accept-encoding', 'content-encoding', 'forwarded', 'via', 'x-real-ip', 'true-client-ip', 'client-ip',
  'x-client-ip', 'x-cluster-client-ip', 'x-rewrite-url', 'cdn-loop', 'fastly-client-ip', 'x-http-method',
  'x-http-method-override', 'x-method-override', 'origin', 'referer', 'alt-used',
])
const browserReservedHeaders = new Set([
  'accept-charset', 'access-control-request-headers', 'access-control-request-method', 'cookie', 'cookie2',
  'date', 'dnt', 'permissions-policy', 'set-cookie', 'user-agent',
])

export function createDraft(url = ''): Draft {
  return {
    method: 'GET', url, query: [], headers: [], form: [], bodyMode: 'None', body: '',
    auth: { mode: 'None', name: '', secret: '', location: 'header' },
  }
}

export function formatJSON(source: string) {
  return runJsonJob({ operation: 'format', source, other: '', indentation: '2' })
}

function enabledFields(rows: Row[], group: string): Field[] {
  return rows.filter((row) => row.enabled && (row.name !== '' || row.value !== '')).map(({ name, value }) => {
    if (!name.trim()) throw new Error(`Enter a name for each enabled ${group} row.`)
    return { name, value }
  })
}

export function compose(draft: Draft, browserMode = false): RunnerRequest {
  const raw = draft.url.trim()
  if (!/^https?:\/\//i.test(raw) || /[#\\\s]/u.test(raw) || /%(?![\da-f]{2})/i.test(raw) ||
      /@/.test(raw.split(/[/?]/)[2] ?? '')) {
    throw new Error('Enter an absolute HTTP or HTTPS URL without credentials or a fragment.')
  }
  const authority = raw.split(/[/?]/)[2]
  if (!authority || authority.endsWith(':')) throw new Error('Enter a valid destination hostname and port.')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('Enter a valid destination URL.')
  }
  if (!browserMode && url.port) throw new Error('Use port 80 for HTTP or port 443 for HTTPS.')
  const headers = enabledFields(draft.headers, 'header')
  const query = enabledFields(draft.query, 'query parameter')
  const { auth } = draft
  const missingCredential = auth.mode === 'Basic Auth' ? !auth.name && !auth.secret : !auth.secret.trim()
  if (auth.mode !== 'None' && missingCredential) throw new Error('Enter the credential for the selected authentication mode.')
  if (auth.mode === 'Bearer Token') headers.push({ name: 'Authorization', value: `Bearer ${auth.secret}` })
  if (auth.mode === 'Basic Auth') {
    if (auth.name.includes(':')) throw new Error('Basic Auth usernames cannot contain a colon.')
    const bytes = new TextEncoder().encode(`${auth.name}:${auth.secret}`)
    const encoded = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    headers.push({ name: 'Authorization', value: `Basic ${encoded}` })
  }
  if (auth.mode === 'API Key') {
    if (!auth.name.trim()) throw new Error('Enter an API key name.')
    const key = { name: auth.name, value: auth.secret }
    if (auth.location === 'header') headers.push(key)
    else query.push(key)
  }

  const search = new URLSearchParams()
  for (const { name, value } of query) search.append(name, value)
  // Append without re-encoding a manually supplied query (including signed URLs).
  const base = url.href
  const destination = search.size ? base + (base.endsWith('?') ? '' : url.search ? '&' : '?') + search : base
  if (utf8Size(destination) > urlLimit) throw new Error('The complete URL exceeds 4 KiB.')

  let body = draft.bodyMode === 'None' ? '' : draft.body
  if (draft.bodyMode !== 'None' && (draft.method === 'GET' || draft.method === 'HEAD')) {
    throw new Error('Choose None for the body with GET or HEAD.')
  }
  if (draft.bodyMode === 'URL-encoded form') {
    const form = new URLSearchParams()
    for (const { name, value } of enabledFields(draft.form, 'form field')) form.append(name, value)
    body = form.toString()
  }
  if (utf8Size(body) > jsonInputLimit) throw new Error('The request body exceeds 256 KiB.')
  if (draft.bodyMode === 'JSON') {
    try { JSON.parse(body) } catch { throw new Error('The request body contains invalid JSON.') }
  }
  const contentTypes = { JSON: 'application/json', 'Raw Text': 'text/plain; charset=utf-8', 'URL-encoded form': 'application/x-www-form-urlencoded' }
  if (draft.bodyMode !== 'None' && !headers.some(({ name }) => name.toLowerCase() === 'content-type')) {
    headers.push({ name: 'Content-Type', value: contentTypes[draft.bodyMode] })
  }

  const names = new Set<string>()
  let headerBytes = 128 + utf8Size(url.hostname)
  if (headers.length > rowLimit) throw new Error('Use at most 128 request headers, including authentication and Content-Type.')
  for (const { name, value } of headers) {
    const lower = name.toLowerCase()
    const normalized = lower.replaceAll('_', '-')
    if (!name || invalidHeaderName.test(name) || Array.from(value).some((character) => {
      const code = character.charCodeAt(0)
      return (code < 32 && code !== 9) || code === 127
    })) throw new Error('A header name or value is invalid.')
    if (reservedHeaders.has(normalized) || /^(proxy-|x-proxy-|x-forwarded|forwarded-|x-original-|sec-|cf-|x-envoy-|x-railway-)/.test(normalized)) {
      throw new Error('A header is reserved for the transport.')
    }
    if (browserMode && browserReservedHeaders.has(normalized)) throw new Error('Browser Mode cannot set this browser-managed header.')
    if (names.has(lower)) throw new Error('Each header name can appear only once, including authentication.')
    names.add(lower)
    headerBytes += utf8Size(name) + utf8Size(value) + 4
  }
  if (headerBytes > headerLimit) throw new Error('Request headers exceed the 16 KiB header budget.')
  return { method: draft.method, url: destination, headers, body }
}

export function addHistory(history: HistoryEntry[], request: RunnerRequest, time: number,
  status: HistoryEntry['status'], duration: number): HistoryEntry[] {
  const destination = new URL(request.url).origin
  return [{ method: request.method, destination, time, status, duration }, ...history].slice(0, 25)
}

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`

export function curlCommand(request: RunnerRequest, includeSecrets: boolean): string {
  const args = ['curl --disable --globoff', request.method === 'HEAD' ? '--head' : `--request ${request.method}`]
  args.push(`--url ${quote(includeSecrets ? request.url : new URL(request.url).origin + '/')}`)
  if (!includeSecrets) return args.join(' ')
  for (const { name, value } of request.headers) {
    args.push(`--header ${quote(value === '' ? `${name};` : `${name}: ${value}`)}`)
  }
  if (!request.body) return args.join(' ')
  if (request.body.includes('\0')) throw new Error('cURL export cannot include null bytes in the request body.')
  args.push('--data-binary @-')
  return `printf '%s' ${quote(request.body)} | ${args.join(' ')}`
}
