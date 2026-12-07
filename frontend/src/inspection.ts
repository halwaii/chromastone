import { ApiError, historyLimit, InvalidResponse } from './api.ts'
import type { Endpoint, RequestSummary } from './api.ts'

export interface EndpointSession {
  endpoint: Endpoint
  token: string
}

export type EndpointProblem = 'expired' | 'missing' | 'unauthorized'

export function endpointProblem(error: unknown): EndpointProblem | null {
  if (!(error instanceof ApiError)) return null
  if (error.status === 410) return 'expired'
  if (error.code === 'endpoint_not_found') return 'missing'
  if (error.status === 401) return 'unauthorized'
  return null
}

export const endpointProblemText: Record<EndpointProblem, string> = {
  expired: 'This endpoint has expired. Create a new endpoint and update the URL in your sender.',
  missing: 'This endpoint is no longer available. If it expired or the server restarted, create a new endpoint and update the URL in your sender.',
  unauthorized: 'The management token was rejected. Use Connect existing with the matching endpoint ID and token. If you lost the token, create a new endpoint.',
}

export function inspectionError(error: unknown, fallback: string): string {
  const problem = endpointProblem(error)
  if (problem) return endpointProblemText[problem]
  if (error instanceof InvalidResponse) return error.message
  if (error instanceof ApiError && error.status === 429) return 'The backend is rate limiting requests. Try again shortly.'
  return fallback
}

function subsecond(timestamp: string): string {
  return (timestamp.match(/\.(\d+)/)?.[1] ?? '').padEnd(9, '0')
}

// The first group wins duplicate IDs. Sort ties stably so display order is
// predictable when the server gives multiple requests the same timestamp.
export function mergeRequests(...groups: RequestSummary[][]): RequestSummary[] {
  const byId = new Map<string, RequestSummary>()
  for (const group of groups) {
    for (const request of group) {
      if (!byId.has(request.id)) byId.set(request.id, request)
    }
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at) ||
      subsecond(b.received_at).localeCompare(subsecond(a.received_at)))
    .slice(0, historyLimit)
}

export function fullWebhookURL(endpoint: Endpoint, origin: string): string {
  return new URL(endpoint.webhook_path, origin).href
}

export function displayBody(base64: string): { text: string; format: 'UTF-8' | 'Base64' } {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    for (const character of text) {
      const code = character.charCodeAt(0)
      if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)) {
        return { text: base64, format: 'Base64' }
      }
    }
    return { text, format: 'UTF-8' }
  } catch {
    return { text: base64, format: 'Base64' }
  }
}

export function prettyJSON(raw: string): string | null {
  try {
    JSON.parse(raw)
  } catch {
    return null
  }

  // Reflow whitespace without reserializing values such as large integers.
  const parts: string[] = []
  let depth = 0
  let inString = false
  let escaped = false
  const newline = () => '\n' + '  '.repeat(Math.min(depth, 60))
  for (let index = 0; index < raw.length; index++) {
    const character = raw[index]
    if (inString) {
      parts.push(character)
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') inString = true
    if (/\s/.test(character)) continue
    if (character === '{' || character === '[') {
      parts.push(character)
      while (/\s/.test(raw[index + 1] ?? '')) index++
      if ((character === '{' && raw[index + 1] === '}') || (character === '[' && raw[index + 1] === ']')) {
        parts.push(raw[++index])
      } else {
        depth++
        parts.push(newline())
      }
      continue
    }
    if (character === '}' || character === ']') {
      depth--
      parts.push(newline(), character)
    } else if (character === ',') parts.push(character, newline())
    else if (character === ':') parts.push(': ')
    else parts.push(character)
  }
  return parts.join('')
}
