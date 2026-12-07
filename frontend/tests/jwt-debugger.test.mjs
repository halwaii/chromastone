import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { decodeJwt, inspectJwtClaims, jwtInputLimit, jwtSecretLimit, verifyJwt } from '../src/jwt-debugger.ts'

const dummySecret = 'test-only HMAC key 雪 🔑 '
const now = 1_700_000_000_000
const encode = (source) => Buffer.from(source).toString('base64url')

function token(header, payload, signature = 'AA') {
  return `${encode(header)}.${encode(payload)}.${signature}`
}

function signed(algorithm, payload, header = `{"alg":"${algorithm}"}`) {
  const data = `${encode(header)}.${encode(payload)}`
  const mac = createHmac(`sha${algorithm.slice(2)}`, dummySecret).update(data).digest('base64url')
  return `${data}.${mac}`
}

test('decodes compact UTF-8 JWTs and preserves JSON number tokens', () => {
  const value = signed('HS256', '{"sub":"雪 🚀","large":9007199254740993,"fraction":0.1234567890123456789}')
  const result = decodeJwt(`  ${value}\n`)
  assert.equal(result.algorithm, 'HS256')
  assert.match(result.payload, /雪 🚀/)
  assert.match(result.payload, /9007199254740993/)
  assert.match(result.payload, /0\.1234567890123456789/)
  assert.equal(result.fields.get('large').raw, '9007199254740993')
  assert.deepEqual(result.segmentLengths, value.split('.').map((part) => part.length))
  assert.equal(decodeJwt(token('{"alg":"RS256"}', '{}')).algorithm, 'RS256')
})

test('rejects malformed, noncanonical, oversized, and ambiguous tokens', () => {
  for (const [value, message] of [
    ['', /Enter a JWT/], ['one.two', /three compact/], ['one.two.three.four.five', /three compact/],
    [token('{"alg":"HS256"}', '{}', ''), /signature segment is empty/],
    [token('{"alg":"none"}', '{}'), /empty signature/],
    [token('{"alg":"HS256"}', '{}', 'AB'), /Base64URL/],
    [token('{"alg":"HS256"}', '{}', 'AAA='), /Base64URL/],
    [`${encode(Buffer.from([255]))}.${encode('{}')}.AA`, /UTF-8/],
    [`${encode('{"alg":"HS256"}')}.${encode(Buffer.from([255]))}.AA`, /UTF-8/],
    [token('["HS256"]', '{}'), /JSON object/],
    [token('{"alg":"HS256"}', '[]'), /JSON object/],
    [token('{"alg":2}', '{}'), /alg must be/],
    [token(String.raw`{"alg":"HS256","\u0061lg":"none"}`, '{}'), /duplicate property/],
    [token('{"alg":"HS256"}', '{"exp":1,"exp":2}'), /duplicate property/],
    ['A'.repeat(jwtInputLimit + 1), /32 KiB/],
  ]) assert.throws(() => decodeJwt(value), message)
})

test('distinguishes expiry, future dates, absent claims, and invalid claim types', () => {
  function inspect(payload) {
    return inspectJwtClaims(decodeJwt(token('{"alg":"HS256"}', payload)), now)
  }
  const valid = inspect('{"iss":"urn:example","sub":"developer","aud":["a","b"],"exp":1700000000,"nbf":1700000001,"iat":1700000002,"jti":"demo"}')
  assert.equal(valid.expiry, 'Expired')
  assert.equal(valid.claims.find((claim) => claim.name === 'exp').timestamp, '2023-11-14T22:13:20.000Z')
  assert.equal(valid.claims.find((claim) => claim.name === 'nbf').state, 'Not active yet')
  assert.equal(valid.claims.find((claim) => claim.name === 'iat').state, 'Issued in the future')
  assert.equal(inspect('{"exp":1700000000.0000000001}').expiry, 'Unexpired')
  assert.equal(inspect('{"exp":1699999999.9999999999}').expiry, 'Expired')
  assert.equal(inspect('{"exp":17e8}').expiry, 'Expired')
  assert.equal(inspect('{}').expiry, 'No expiration claim')
  const invalid = inspect('{"aud":["a",1],"exp":"1700000000","sub":false,"nbf":1e400}')
  assert.equal(invalid.expiry, 'Invalid expiration claim')
  for (const name of ['aud', 'sub', 'exp', 'nbf']) {
    assert.ok(invalid.claims.find((claim) => claim.name === name).issue)
  }
  const nearEpoch = decodeJwt(token('{"alg":"HS256"}', '{"exp":-0.00099999999999999}'))
  assert.equal(inspectJwtClaims(nearEpoch, -1).expiry, 'Unexpired')
})

test('verifies HS256, HS384, and HS512 against the original encoded data', async () => {
  for (const algorithm of ['HS256', 'HS384', 'HS512']) {
    const original = signed(algorithm, '{ "payload": 9007199254740993 }')
    const decoded = decodeJwt(original)
    assert.equal(await verifyJwt(decoded, algorithm, dummySecret), true)
    assert.equal(await verifyJwt(decoded, algorithm, dummySecret.trim()), false)
    const [head, , signature] = original.split('.')
    const changed = decodeJwt(`${head}.${encode('{"payload":0}')}.${signature}`)
    assert.equal(await verifyJwt(changed, algorithm, dummySecret), false)
  }
})

test('requires explicit exact algorithms and rejects unsecured or unsupported verification', async () => {
  const decoded = decodeJwt(signed('HS256', '{}'))
  await assert.rejects(verifyJwt(decoded, '', dummySecret), /Select the expected/)
  await assert.rejects(verifyJwt(decoded, 'HS384', dummySecret), /does not match/)
  await assert.rejects(verifyJwt(decoded, 'HS256', ''), /shared verification secret/)
  await assert.rejects(verifyJwt(decoded, 'HS256', '雪'.repeat(jwtSecretLimit)), /4 KiB/)
  const none = decodeJwt(token('{"alg":"none"}', '{}', ''))
  await assert.rejects(verifyJwt(none, 'HS256', dummySecret), /alg:none/)
  const unsupported = decodeJwt(token('{"alg":"RS256"}', '{}'))
  await assert.rejects(verifyJwt(unsupported, 'HS256', dummySecret), /supports HS256/)
  for (const header of ['{"alg":"HS256","crit":["custom"],"custom":true}', '{"alg":"HS256","b64":false}']) {
    const extended = decodeJwt(signed('HS256', '{}', header))
    await assert.rejects(verifyJwt(extended, 'HS256', dummySecret), /unsupported signing extensions/)
  }
})
