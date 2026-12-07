import assert from 'node:assert/strict'
import test from 'node:test'
import { api, ApiError, InvalidResponse } from '../src/api.ts'

const id = '1'.repeat(32)
const requestId = '2'.repeat(32)
const token = 'A'.repeat(43)
const endpoint = { id, created_at: '2026-12-07T08:00:00Z', expires_at: '2026-12-08T08:00:00Z', webhook_path: `/webhooks/${id}` }
const summary = { id: requestId, method: 'POST', received_at: '2026-12-07T08:00:01.123456789Z', body_size_bytes: 2 }
const detail = {
  id: requestId, endpoint_id: id, method: 'POST', received_at: summary.received_at,
  headers: { Accept: ['text/plain'] }, query: { q: ['', 'more'] }, raw_body: 'AP8=',
}

test('health uses the proxied route and validates the Go response', async (t) => {
  const signal = new AbortController().signal
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'ok' }))

  assert.deepEqual(await api.health(signal), { status: 'ok' })
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, '/health')
  assert.equal(options.signal, signal)
  assert.equal(options.cache, 'no-store')
  assert.equal(options.headers.has('Authorization'), false)

  fetch.mock.mockImplementation(async () => Response.json({ status: 'unavailable' }))
  await assert.rejects(api.health(signal), InvalidResponse)
})

test('endpoint lookup and history use the existing bearer authorization and routes', async (t) => {
  const responses = [
    Response.json({ endpoint, management_token: token }),
    Response.json({ endpoint }),
    Response.json({ requests: [summary] }),
    Response.json(detail),
    new Response(': connected\n\n', { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }),
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift())

  assert.deepEqual(await api.createEndpoint(), { endpoint, management_token: token })
  assert.deepEqual(await api.getEndpoint(id, token), endpoint)
  assert.deepEqual((await api.listRequests(id, token, { limit: 20, offset: 0 })).requests, [summary])
  assert.deepEqual(await api.getRequest(id, requestId, token), detail)
  await (await api.openEvents(id, token, new AbortController().signal)).cancel()

  const calls = fetch.mock.calls.map(({ arguments: [url, options] }) => [
    url, options.method, options.headers.get('Authorization'), options.redirect,
  ])
  assert.deepEqual(calls, [
    ['/api/endpoints', 'POST', null, 'error'],
    [`/api/endpoints/${id}`, 'GET', `Bearer ${token}`, 'error'],
    [`/api/endpoints/${id}/requests?limit=20&offset=0`, 'GET', `Bearer ${token}`, 'error'],
    [`/api/endpoints/${id}/requests/${requestId}`, 'GET', `Bearer ${token}`, 'error'],
    [`/api/endpoints/${id}/events`, 'GET', `Bearer ${token}`, 'error'],
  ])
  assert.equal(fetch.mock.calls.at(-1).arguments[1].headers.get('Accept'), 'text/event-stream')
})

test('failed requests preserve Go error codes and handle non-JSON proxy failures', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { code: 'endpoint_expired', message: 'endpoint has expired' },
  }, { status: 410 }))

  await assert.rejects(
    api.getEndpoint('expired', 'management-secret'),
    (error) => error instanceof ApiError && error.status === 410 && error.code === 'endpoint_expired',
  )
  fetch.mock.mockImplementation(async () => new Response('proxy unavailable', { status: 502 }))
  await assert.rejects(
    api.health(),
    (error) => error instanceof ApiError && error.status === 502 && error.code === 'http_error',
  )
})

test('runtime parsers reject wrong endpoints, unsafe paths, invalid pagination, and malformed bodies', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    endpoint: { ...endpoint, webhook_path: '//example.invalid/collect' }, management_token: token,
  }))
  await assert.rejects(api.createEndpoint(), InvalidResponse)
  fetch.mock.mockImplementation(async () => Response.json({ endpoint }))
  await assert.rejects(api.getEndpoint(requestId, token), InvalidResponse)
  fetch.mock.mockImplementation(async () => Response.json({ requests: [summary], next_offset: 0 }))
  await assert.rejects(api.listRequests(id, token, { offset: 0 }), InvalidResponse)
  fetch.mock.mockImplementation(async () => Response.json({ ...detail, endpoint_id: requestId }))
  await assert.rejects(api.getRequest(id, requestId, token), InvalidResponse)
  fetch.mock.mockImplementation(async () => Response.json({ ...detail, raw_body: '<bad>' }))
  await assert.rejects(api.getRequest(id, requestId, token), InvalidResponse)
  fetch.mock.mockImplementation(async () => Response.json({}))
  await assert.rejects(api.openEvents(id, token, new AbortController().signal), InvalidResponse)
})
