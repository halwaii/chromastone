import assert from 'node:assert/strict'
import test from 'node:test'
import { api, ApiError } from '../src/api.ts'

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
  await assert.rejects(api.health(signal), /Unexpected backend health response/)
})

test('endpoint lookup and history use the existing bearer authorization and routes', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}))

  await api.createEndpoint()
  await api.getEndpoint('endpoint', 'management-secret')
  await api.listRequests('endpoint', 'management-secret', { limit: 20, offset: 0 })
  await api.getRequest('endpoint', 'request/id', 'management-secret')

  const calls = fetch.mock.calls.map(({ arguments: [url, options] }) => [
    url, options.method, options.headers.get('Authorization'),
  ])
  assert.deepEqual(calls, [
    ['/api/endpoints', 'POST', null],
    ['/api/endpoints/endpoint', 'GET', 'Bearer management-secret'],
    ['/api/endpoints/endpoint/requests?limit=20&offset=0', 'GET', 'Bearer management-secret'],
    ['/api/endpoints/endpoint/requests/request%2Fid', 'GET', 'Bearer management-secret'],
  ])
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
