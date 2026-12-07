import { InvalidResponse, parseRequestSummary } from './api.ts'
import type { RequestSummary } from './api.ts'

// Go can expand a long request method when JSON-escaping its characters.
const maxEventSize = 8 * 1024 * 1024

export async function readRequestEvents(
  stream: ReadableStream<Uint8Array>,
  onRequest: (summary: RequestSummary) => void,
  onActivity: () => void,
) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let remainder = ''
  let eventType = ''
  let data: string[] = []
  let dataSize = 0

  function parseLine(line: string) {
    if (line === '') {
      if (eventType === 'request' && data.length > 0) {
        let value: unknown
        try {
          value = JSON.parse(data.join('\n'))
        } catch {
          throw new InvalidResponse()
        }
        onRequest(parseRequestSummary(value))
      }
      eventType = ''
      data = []
      dataSize = 0
      return
    }

    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
    if (field === 'event') eventType = value
    if (field === 'data') {
      dataSize += value.length + 1
      if (dataSize > maxEventSize) throw new InvalidResponse()
      data.push(value)
    }
  }

  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return
      onActivity()
      remainder += decoder.decode(chunk.value, { stream: true })
      let start = 0
      while (start < remainder.length) {
        const next = remainder.indexOf('\n', start)
        if (next === -1) break
        if (next - start > maxEventSize) throw new InvalidResponse()
        parseLine(remainder.slice(start, next).replace(/\r$/, ''))
        start = next + 1
      }
      remainder = remainder.slice(start)
      if (remainder.length > maxEventSize) throw new InvalidResponse()
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
