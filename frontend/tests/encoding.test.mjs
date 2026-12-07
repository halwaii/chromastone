import assert from 'node:assert/strict'
import test from 'node:test'
import { codecs, encodingByteSize, encodingInputLimit, fitsEncodingInput, runEncodingJob } from '../src/encoding.ts'

function run(method, direction, input) {
  return runEncodingJob({ method, direction, input })
}

test('all reversible formats preserve Unicode, whitespace, and a leading BOM', async () => {
  const input = '\uFEFF雪 café 🚀 + %/?\r\n\0'
  for (const { id, example } of codecs) {
    const { output } = await run(id, 'encode', input)
    assert.equal(typeof output, 'string')
    assert.deepEqual(await run(id, 'decode', output), { output: input })
    assert.deepEqual(await run(id, 'decode', example), { output: 'Chromastone 🚀' })
    assert.deepEqual(await run(id, 'encode', ''), { output: '' })
    assert.deepEqual(await run(id, 'decode', ''), { output: '' })
  }
  assert.deepEqual(await run('base64', 'encode', '🚀'), { output: '8J+agA==' })
  assert.deepEqual(await run('base64url', 'encode', '🚀'), { output: '8J-agA' })
  assert.deepEqual(await run('base64url', 'decode', '8J-agA=='), { output: '🚀' })
  assert.deepEqual(await run('url', 'encode', '+ '), { output: '%2B%20' })
  assert.deepEqual(await run('url', 'decode', '+%20'), { output: '+ ' })
  assert.deepEqual(await run('hex', 'decode', 'F09F9A80'), { output: '🚀' })
})

test('rejects malformed encoded data, non-UTF-8 bytes, and unpaired surrogates', async () => {
  const invalid = [
    ['base64', ['Zg', 'Zg=', 'Zh==', 'Z g==', 'Zg==\n', '8J-agA=='], /Invalid Base64/],
    ['base64url', ['A', 'Zh', 'Zg=', '8J+agA=='], /Invalid Base64URL/],
    ['hex', ['F', '0x20', 'GG', '20 20'], /even number of digits/],
    ['url', ['%', '%GG', '%E2%82', '%ED%A0%80'], /percent escapes/],
    ['hex', ['ff'], /valid UTF-8/],
    ['base64', ['/w=='], /valid UTF-8/],
    ['base64url', ['_w'], /valid UTF-8/],
  ]
  for (const [method, samples, error] of invalid) {
    for (const input of samples) assert.match((await run(method, 'decode', input)).error, error)
  }
  assert.match((await run('hex', 'encode', '\uD800')).error, /invalid Unicode/)
})

test('uses UTF-8 lengths and enforces the 256 KiB boundary', async () => {
  const input = '🚀'.repeat(encodingInputLimit / 4)
  assert.equal(encodingByteSize(input), encodingInputLimit)
  assert.equal(fitsEncodingInput(input), true)
  const converted = await run('url', 'encode', input)
  assert.equal(encodingByteSize(converted.output), encodingInputLimit * 3)
  assert.equal(fitsEncodingInput(input + 'x'), false)
  assert.match((await run('SHA-256', 'encode', input + 'x')).error, /256 KiB/)
  assert.match((await run('base64', 'decode', converted.output)).error, /256 KiB/)
})

test('generates known SHA-2 digests using Web Crypto', async () => {
  const vectors = {
    'SHA-256': 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    'SHA-384': 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
    'SHA-512': 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
  }
  for (const [algorithm, output] of Object.entries(vectors)) {
    assert.deepEqual(await run(algorithm, 'encode', 'abc'), { output })
  }
  assert.deepEqual(await run('SHA-256', 'encode', ''), {
    output: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  })
})
