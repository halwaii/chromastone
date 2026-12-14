import assert from 'node:assert/strict'
import test from 'node:test'
import { api, ApiError, InvalidResponse } from '../src/api.ts'
import { addHistory, compose, createDraft, curlCommand, formatJSON } from '../src/runner.ts'

const row = (id, name, value, enabled = true) => ({ id, name, value, enabled })

test('browser composition accepts explicit HTTP ports and rejects browser-managed headers', () => {
  const draft = createDraft('http://127.0.0.1:8081/path')
  assert.throws(() => compose(draft), /port 80/)
  assert.equal(compose(draft, true).url, draft.url)
  draft.headers = [row(1, 'Cookie', 'fixture')]
  assert.throws(() => compose(draft, true), /browser-managed/)
  draft.headers = [row(1, 'Authorization', 'Bearer explicit-fixture')]
  assert.equal(compose(draft, true).headers[0].value, 'Bearer explicit-fixture')
})

test('composes duplicate query/form keys, disabled rows, explicit API keys, and form encoding', () => {
  const draft = createDraft('https://example.com/a?signature=one%20two')
  draft.method = 'POST'
  draft.query = [row(1, 'tag', 'a b'), row(2, 'tag', 'two'), row(3, 'hidden', '', false)]
  draft.headers = [row(4, 'X-Test', 'value'), row(5, 'X-Hidden', '', false)]
  draft.auth = { mode: 'API Key', name: 'key', secret: '+/', location: 'query' }
  draft.form = [row(6, 'q', 'é +'), row(7, 'q', '')]
  draft.bodyMode = 'URL-encoded form'
  assert.deepEqual(compose(draft), {
    method: 'POST', url: 'https://example.com/a?signature=one%20two&tag=a+b&tag=two&key=%2B%2F',
    headers: [{ name: 'X-Test', value: 'value' }, { name: 'Content-Type', value: 'application/x-www-form-urlencoded' }],
    body: 'q=%C3%A9+%2B&q=',
  })
  draft.auth = { mode: 'Basic Auth', name: 'alé', secret: 'xyz', location: 'header' }
  assert.deepEqual(compose(draft).headers[1], { name: 'Authorization', value: `Basic ${Buffer.from('alé:xyz').toString('base64')}` })
  draft.auth.secret = ''
  assert.deepEqual(compose(draft).headers[1], { name: 'Authorization', value: `Basic ${Buffer.from('alé:').toString('base64')}` })
  draft.auth.mode = 'Bearer Token'
  draft.auth.secret = 'xyz'
  assert.deepEqual(compose(draft).headers[1], { name: 'Authorization', value: 'Bearer xyz' })
})

test('validates destination, method/body compatibility, JSON, authentication, and headers', () => {
  for (const url of ['ftp://example.com', 'https:///example.com', 'https://@example.com', 'https://a:b@example.com',
    'https://example.com:80', 'https://example.com:', 'https://example.com/a#part', 'https://example.com/?x=%zx',
    'https://example.com\\local', 'https://example.com/' + 'x'.repeat(4096)]) {
    assert.throws(() => compose(createDraft(url)))
  }
  const draft = createDraft('https://example.com')
  draft.bodyMode = 'JSON'
  draft.body = '{'
  assert.throws(() => compose(draft), /GET or HEAD/)
  draft.method = 'PUT'
  assert.throws(() => compose(draft), /invalid JSON/)
  const source = '{"n":9007199254740993,"n":2}'
  draft.body = source
  assert.equal(compose(draft).body, source)
  assert.deepEqual(formatJSON(source), { kind: 'output', text: '{\n  "n": 9007199254740993,\n  "n": 2\n}' })
  draft.headers = [row(1, 'Authorization', 'Bearer old')]
  draft.auth = { mode: 'Bearer Token', name: '', secret: '', location: 'header' }
  assert.throws(() => compose(draft), /Enter the credential/)
  draft.auth.secret = 'fixture'
  assert.throws(() => compose(draft), /appear only once/)
  draft.headers = [row(2, 'X_Forwarded_For', 'invalid')]
  assert.throws(() => compose(draft), /reserved/)
  draft.headers = [row(3, 'X-Test', 'first\r\nsecond')]
  assert.throws(() => compose(draft), /invalid/)
})

test('redacts history and cURL and quotes a confirmed POSIX export', () => {
  const input = {
    method: 'POST', url: "https://example.com/private'path?token=secret-query", body: "@literal\n'$(echo fixture)'",
    headers: [{ name: 'X-Private', value: "secret'header" }, { name: 'X-Empty', value: '' }],
  }
  const history = Array.from({ length: 32 }).reduce((entries, _, index) => addHistory(entries, input, index, 500, 7), [])
  assert.equal(history.length, 25)
  assert.deepEqual(history[0], { method: 'POST', destination: 'https://example.com', time: 31, status: 500, duration: 7 })
  assert.equal(history.at(-1).time, 7)
  assert.doesNotMatch(JSON.stringify(history), /private|secret|literal/)
  assert.equal(curlCommand(input, false), "curl --disable --globoff --request POST --url 'https://example.com/'")
  assert.equal(curlCommand(input, true), String.raw`printf '%s' '@literal
'\''$(echo fixture)'\''' | curl --disable --globoff --request POST --url 'https://example.com/private'\''path?token=secret-query' --header 'X-Private: secret'\''header' --header 'X-Empty;' --data-binary @-`)
  assert.match(curlCommand({ ...input, method: 'HEAD', body: '' }, false), / --head /)
})

test('uses only the runner API, uses the same-origin session, and distinguishes upstream and app errors', async (t) => {
  const signal = new AbortController().signal
  const input = compose(createDraft('https://example.com'))
  const result = { status: 503, status_text: 'Service Unavailable', body_bytes: 4, body: 'oops', duration_ms: 25,
    headers: [], body_state: 'text', truncated: false }
  const responses = [Response.json({ enabled: false }), Response.json(result),
    Response.json({ error: { code: 'timeout', message: 'Deadline reached' } }, { status: 504 }), Response.json({ status: 200 })]
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift())
  assert.equal(await api.runnerEnabled(signal), false)
  assert.deepEqual(await api.executeRunner(input, signal), result)
  const [path, options] = fetch.mock.calls[1].arguments
  assert.equal(path, '/api/runner/execute')
  assert.equal(options.method, 'POST')
  assert.equal(options.signal, signal)
  assert.equal(options.credentials, 'same-origin')
  assert.equal(options.cache, 'no-store')
  assert.equal(options.redirect, 'error')
  assert.equal(options.headers.get('Content-Type'), 'application/json')
  assert.equal(options.headers.has('Authorization'), false)
  assert.deepEqual(JSON.parse(options.body), input)
  await assert.rejects(api.executeRunner(input, signal), (error) => error instanceof ApiError && error.code === 'timeout')
  await assert.rejects(api.executeRunner(input, signal), InvalidResponse)
})
