import assert from 'node:assert/strict'
import test from 'node:test'
import { InvalidResponse } from '../src/api.ts'
import { displayBody, mergeRequests, prettyJSON } from '../src/inspection.ts'
import { readRequestEvents } from '../src/request-events.ts'

const summary = {
  id: '1'.repeat(32), method: 'POST', received_at: '2026-12-07T08:00:00.000000001Z', body_size_bytes: 2,
}

function eventStream(chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    },
  })
}

test('fetch stream parser handles chunk boundaries, heartbeat comments, and multiple data lines', async () => {
  const events = []
  const json = JSON.stringify(summary)
  const body = eventStream([': heartbeat\r', '\nretry: 3000\r\n\r\nevent: re', `quest\r\ndata: \r\ndata: ${json.slice(0, 37)}`, `${json.slice(37)}\r\n\r\n`])
  await readRequestEvents(body, (value) => events.push(value), () => {})
  assert.deepEqual(events, [summary])
})

test('fetch stream parser rejects malformed request events and ignores a partial final frame', async () => {
  await assert.rejects(readRequestEvents(eventStream(['event: request\ndata: {}\n\n']), () => {}, () => {}), InvalidResponse)
  const events = []
  await readRequestEvents(eventStream([`event: request\ndata: ${JSON.stringify(summary)}\n`]), (value) => events.push(value), () => {})
  assert.deepEqual(events, [])
})

test('reconciliation deduplicates by ID and orders captures down to the nanosecond', () => {
  const newer = { ...summary, id: '2'.repeat(32), received_at: '2026-12-07T08:00:00.000000002Z' }
  assert.deepEqual(mergeRequests([summary], [newer, { ...summary, body_size_bytes: 9 }]), [newer, summary])
  const many = Array.from({ length: 52 }, (_, index) => ({ ...summary, id: index.toString(16).padStart(32, '0') }))
  assert.equal(mergeRequests(many).length, 50)
})

test('body rendering preserves text and exposes original Base64 for binary bytes', () => {
  const markup = '<img src=x onerror=alert(1)>'
  assert.deepEqual(displayBody(btoa(markup)), { text: markup, format: 'UTF-8' })
  assert.deepEqual(displayBody('AP8='), { text: 'AP8=', format: 'Base64' })
})

test('JSON formatting preserves duplicate keys, escaped strings, and large numbers', () => {
  const raw = String.raw`{"n":12345678901234567890,"n":1, "text":"a\" b", "empty":[ ]}`
  const expected = String.raw`{
  "n": 12345678901234567890,
  "n": 1,
  "text": "a\" b",
  "empty": []
}`
  assert.equal(prettyJSON(raw), expected)
  assert.equal(prettyJSON('<b>invalid JSON</b>'), null)
})
