import type { RunnerRequest, RunnerResponse } from './runner'

self.onmessage = async ({ data }: MessageEvent<RunnerRequest>) => {
  try {
    const url = new URL(data.url)
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.origin === self.location.origin) {
      throw new Error('Use an external HTTPS API on port 443.')
    }
    const started = performance.now()
    const response = await fetch(url, {
      method: data.method, headers: data.headers.map(({ name, value }) => [name, value]),
      body: data.body || undefined, credentials: 'omit', redirect: 'error', mode: 'cors',
      cache: 'no-store', referrerPolicy: 'no-referrer',
    })
    const limit = 1024 * 1024
    const bytes = new Uint8Array(limit)
    const reader = response.body?.getReader()
    let size = 0
    let truncated = false
    if (reader) {
      try {
        for (;;) {
          const next = await reader.read()
          if (next.done) break
          const chunk = next.value.subarray(0, limit - size)
          bytes.set(chunk, size)
          size += chunk.length
          if (chunk.length < next.value.length) { truncated = true; break }
        }
      } finally { void reader.cancel().catch(() => {}) }
    }
    let body = ''
    let state: RunnerResponse['body_state'] = size ? 'unsupported' : 'empty'
    if (size && /^(text\/|application\/([^;]+\+)?(json|xml)(;|$))/i.test(response.headers.get('content-type') ?? '')) {
      try {
        body = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size), { stream: truncated })
        if (!body.includes('\0')) state = 'text'
        else body = ''
      } catch { /* Non-UTF-8 content has no text preview. */ }
    }
    const headers: RunnerResponse['headers'] = []
    let headerBytes = 0
    for (const [name, value] of response.headers) {
      headerBytes += new TextEncoder().encode(name + value).length + 4
      if (headerBytes > 16384) break
      headers.push({ name, value })
    }
    self.postMessage({ status: response.status, status_text: response.statusText, headers, body,
      body_bytes: size, body_state: state, truncated, duration_ms: Math.round(performance.now() - started) } satisfies RunnerResponse)
  } catch {
    self.postMessage(null)
  }
}
