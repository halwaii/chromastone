import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:8080')
const fetchAt = (path, options) => fetch(new URL(path, origin), options)

let health
for (let attempt = 0; attempt < 40; attempt++) {
  try {
    health = await fetchAt('/health', { signal: AbortSignal.timeout(1000) })
    if (health.ok) break
  } catch {
    // The server may still be starting.
  }
  await sleep(250)
}
assert.ok(health?.ok, 'Go health route did not become ready')
assert.deepEqual(await health.json(), { status: 'ok' })

const home = await fetchAt('/')
assert.equal(home.status, 200)
assert.match(home.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
assert.equal(home.headers.get('x-content-type-options'), 'nosniff')
const html = await home.text()
assert.match(html, /id="root"/)
assert.ok(html.includes('rel="canonical" href="https://chromastone.site/"'))
assert.ok(html.includes('name="twitter:image" content="https://chromastone.site/assets/chromastone-social.png"'))
assert.match(home.headers.get('content-security-policy') ?? '', /connect-src 'self' https:\/\/gateway\.umami\.is\/api\/send;/)
for (const pattern of [/src="(\/assets\/[^"]+\.js)"/, /href="(\/assets\/[^"]+\.css)"/]) {
  const path = html.match(pattern)?.[1]
  assert.ok(path, 'compiled asset missing from the entrypoint')
  const asset = await fetchAt(path)
  assert.equal(asset.status, 200)
  assert.match(asset.headers.get('content-type') ?? '', /javascript|text\/css/)
  const content = await asset.text()
  assert.ok(content.length > 0)
  if (path.endsWith('.js')) {
    assert.ok(content.includes('https://chromastone.site'))
    assert.ok(content.includes('https://gateway.umami.is/api/send'))
    assert.ok(!content.includes('chromastone-production.up.railway.app'))
  }
}
assert.equal((await fetchAt('/assets/missing.js')).status, 404)
assert.equal((await fetchAt('/api/unknown')).status, 404)
assert.equal((await fetchAt('/privacy')).status, 200)
assert.equal((await fetchAt('/assets/chromastone-cat.svg')).status, 200)
assert.equal((await fetchAt('/assets/fonts/dm-sans-latin.woff2')).status, 200)
const authStatus = await fetchAt('/api/auth/status')
assert.equal(authStatus.status, 200)
assert.equal(authStatus.headers.get('cache-control'), 'no-store')
assert.deepEqual(await authStatus.json(), { enabled: false })
assert.equal((await fetchAt('/api/auth/github/login', { redirect: 'manual' })).status, 404)
const runnerStatus = await fetchAt('/api/runner/status')
assert.equal(runnerStatus.status, 200)
assert.equal(runnerStatus.headers.get('cache-control'), 'no-store')
assert.deepEqual(await runnerStatus.json(), { enabled: false })
const runnerExecute = await fetchAt('/api/runner/execute', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ method: 'GET', url: 'https://example.com/' }),
})
assert.equal(runnerExecute.status, 503)
assert.equal((await runnerExecute.json()).error.code, 'runner_disabled')

const [sqlWorker, sqlWasm] = process.argv.slice(3)
if (sqlWorker || sqlWasm) {
  assert.match(sqlWorker, /^sql\.worker-[\w-]+\.js$/)
  assert.match(sqlWasm, /^sqlite3-[\w-]+\.wasm$/)
  assert.doesNotMatch(home.headers.get('content-security-policy') ?? '', /unsafe-eval/)
  const worker = await fetchAt(`/assets/${sqlWorker}`)
  assert.equal(worker.status, 200)
  assert.match(worker.headers.get('content-security-policy') ?? '', /script-src 'self' 'wasm-unsafe-eval';/)
  assert.ok((await worker.text()).includes(sqlWasm), 'SQL worker must refer to the shipped local WASM asset')
  const wasm = await fetchAt(`/assets/${sqlWasm}`)
  assert.equal(wasm.status, 200)
  assert.equal(wasm.headers.get('content-type'), 'application/wasm')
  await WebAssembly.compile(await wasm.arrayBuffer())
  console.log('SQL smoke passed: worker CSP and local SQLite WASM asset')
}

const create = await fetchAt('/api/endpoints', { method: 'POST' })
assert.equal(create.status, 201)
const { endpoint, management_token: token } = await create.json()
assert.equal(create.headers.get('cache-control'), 'no-store')
const headers = { Authorization: `Bearer ${token}` }
const endpointPath = `/api/endpoints/${endpoint.id}`
assert.equal((await fetchAt(`${endpointPath}/requests`)).status, 401)

const controller = new AbortController()
const deadline = setTimeout(() => controller.abort(), 55000)
try {
  const events = await fetchAt(`${endpointPath}/events`, { headers, signal: controller.signal })
  assert.equal(events.status, 200)
  assert.equal(events.headers.get('content-type'), 'text/event-stream')
  assert.equal(events.headers.get('cache-control'), 'no-store')
  const reader = events.body.pipeThrough(new TextDecoderStream()).getReader()
  let stash = ''
  async function frame() {
    while (!stash.includes('\n\n')) {
      const chunk = await reader.read()
      assert.equal(chunk.done, false, 'SSE closed early')
      stash += chunk.value
    }
    const end = stash.indexOf('\n\n')
    const message = stash.slice(0, end)
    stash = stash.slice(end + 2)
    return message
  }
  assert.match(await frame(), /^: connected/)
  assert.equal(await frame(), ': heartbeat')
  assert.equal(await frame(), ': heartbeat')
  await sleep(1100)

  const payload = '{"environment":"production-smoke"}'
  const capture = await fetchAt(`${endpoint.webhook_path}?source=smoke`, {
    method: 'POST', body: payload, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer synthetic-fixture' },
  })
  assert.equal(capture.status, 202)
  const { request_id: id } = await capture.json()
  const message = await frame()
  assert.match(message, /^event: request\ndata: /)
  assert.equal(JSON.parse(message.split('\ndata: ')[1]).id, id)
  const history = await fetchAt(`${endpointPath}/requests`, { headers })
  assert.equal(history.status, 200)
  assert.ok((await history.json()).requests.some((request) => request.id === id))
  const detailResponse = await fetchAt(`${endpointPath}/requests/${id}`, { headers })
  assert.equal(detailResponse.status, 200)
  const detail = await detailResponse.json()
  assert.equal(Buffer.from(detail.raw_body, 'base64').toString('utf8'), payload)
  assert.deepEqual(detail.headers.Authorization, ['[REDACTED]'])
} finally {
  controller.abort()
  clearTimeout(deadline)
}

console.log('Production smoke passed: frontend assets, security headers, disabled auth and runner, API, capture, history, redaction and SSE beyond 30 seconds')
