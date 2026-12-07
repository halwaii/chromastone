import { inspectJsonObject } from './json-engine.ts'

export const jwtInputLimit = 32 * 1024
export const jwtSecretLimit = 4 * 1024
export const jwtAlgorithms = ['HS256', 'HS384', 'HS512'] as const
export type JwtAlgorithm = typeof jwtAlgorithms[number]

type JsonObject = NonNullable<ReturnType<typeof inspectJsonObject>>
type JsonField = JsonObject['entries'][number]

const hashes: Record<JwtAlgorithm, string> = {
  HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512',
}

export class JwtError extends Error {}

export interface DecodedJwt {
  algorithm: string
  header: string
  payload: string
  fields: ReadonlyMap<string, JsonField>
  signature: Uint8Array<ArrayBuffer>
  signingInput: string
  segmentLengths: readonly [number, number, number]
  unsupportedExtension: boolean
}

function decodeSegment(value: string, label: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) {
    throw new JwtError(`${label} is not valid unpadded Base64URL.`)
  }
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/')
  const binary = atob(base64)
  if (btoa(binary).replace(/=+$/, '') !== base64) {
    throw new JwtError(`${label} is not valid unpadded Base64URL.`)
  }
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function decodeObject(value: string, label: string) {
  const bytes = decodeSegment(value, label)
  let source: string
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new JwtError(`${label} is not valid UTF-8.`)
  }
  const parsed = inspectJsonObject(source)
  if (!parsed) throw new JwtError(`${label} must be a valid JSON object within the parsing limits.`)
  const fields = new Map<string, JsonField>()
  for (const entry of parsed.entries) {
    if (fields.has(entry.key)) throw new JwtError(`${label} contains duplicate property names.`)
    fields.set(entry.key, entry)
  }
  return { formatted: parsed.formatted, fields }
}

export function decodeJwt(input: string): DecodedJwt {
  if (input.length > jwtInputLimit) throw new JwtError('The token is limited to 32 KiB.')
  const token = input.trim()
  if (!token) throw new JwtError('Enter a JWT to decode.')
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[0] || !parts[1]) {
    throw new JwtError('Expected three compact JWT segments: header, payload, and signature.')
  }
  const [headerSegment, payloadSegment, signatureSegment] = parts
  const header = decodeObject(headerSegment, 'Header')
  const algorithmField = header.fields.get('alg')
  const algorithm: unknown = algorithmField?.kind === 'string' ? JSON.parse(algorithmField.raw) : null
  if (typeof algorithm !== 'string' || !algorithm) throw new JwtError('Header alg must be a nonempty string.')
  if (algorithm === 'none' ? signatureSegment !== '' : signatureSegment === '') {
    throw new JwtError(algorithm === 'none' ? 'An unsecured JWT must have an empty signature.' : 'The signature segment is empty.')
  }
  const signature = decodeSegment(signatureSegment, 'Signature')
  const payload = decodeObject(payloadSegment, 'Payload')
  const base64 = header.fields.get('b64')
  return {
    algorithm, header: header.formatted, payload: payload.formatted,
    fields: payload.fields, signature, signingInput: `${headerSegment}.${payloadSegment}`,
    segmentLengths: [headerSegment.length, payloadSegment.length, signatureSegment.length],
    unsupportedExtension: header.fields.has('crit') || (base64 !== undefined && base64.raw !== 'true'),
  }
}

const standardClaims = ['iss', 'sub', 'aud', 'exp', 'nbf', 'iat', 'jti'] as const
type ClaimName = typeof standardClaims[number]
type Claim = { name: ClaimName; raw?: string; timestamp?: string; state?: string; issue?: string }

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

// Compare decimal seconds with the millisecond clock without rounding the claim.
function compareTime(raw: string, now: number): number {
  function parseDecimal(value: string) {
    const [mantissa, exponent = '0'] = value.toLowerCase().split('e')
    const negative = mantissa.startsWith('-')
    const [whole, fraction = ''] = (negative ? mantissa.slice(1) : mantissa).split('.')
    const allDigits = whole + fraction
    const digits = allDigits.replace(/^0+/, '')
    return {
      sign: digits === '' ? 0 : negative ? -1 : 1,
      point: whole.length - (allDigits.length - digits.length) + Number(exponent),
      digits,
    }
  }
  const left = parseDecimal(raw)
  const right = parseDecimal(`${now}e-3`)
  if (left.sign !== right.sign) return left.sign - right.sign
  if (!left.sign) return 0
  if (left.point !== right.point) return (left.point > right.point ? 1 : -1) * left.sign
  const length = Math.max(left.digits.length, right.digits.length)
  const a = left.digits.padEnd(length, '0')
  const b = right.digits.padEnd(length, '0')
  return (a === b ? 0 : a > b ? 1 : -1) * left.sign
}

export function inspectJwtClaims(decoded: DecodedJwt, now: number) {
  const claims: Claim[] = standardClaims.map((name) => {
    const field = decoded.fields.get(name)
    if (!field) return { name }
    const claim: Claim = { name, raw: field.raw }
    if (name === 'exp' || name === 'nbf' || name === 'iat') {
      if (field.kind !== 'number') return { ...claim, issue: 'Expected NumericDate seconds as a JSON number.' }
      const date = new Date(Number(field.raw) * 1000)
      if (!Number.isFinite(date.getTime())) return { ...claim, issue: 'Outside the supported date range.' }
      const order = compareTime(field.raw, now)
      const state = name === 'exp' ? (order <= 0 ? 'Expired' : 'Unexpired')
        : name === 'nbf' ? (order > 0 ? 'Not active yet' : 'Not-before time reached')
          : order > 0 ? 'Issued in the future' : undefined
      return { ...claim, timestamp: date.toISOString(), state }
    }
    if (name === 'aud' && field.kind === 'array') {
      const entries: unknown = JSON.parse(field.raw)
      return Array.isArray(entries) && entries.every(isString)
        ? claim : { ...claim, issue: 'Expected a string or an array of strings.' }
    }
    return field.kind === 'string' ? claim : {
      ...claim, issue: name === 'aud' ? 'Expected a string or an array of strings.' : 'Expected a string.',
    }
  })

  const exp = claims.find((claim) => claim.name === 'exp')
  const expiry = exp?.issue ? 'Invalid expiration claim' : exp?.state ?? 'No expiration claim'
  return { claims, expiry }
}

function isHmacAlgorithm(value: string): value is JwtAlgorithm {
  return jwtAlgorithms.some((algorithm) => algorithm === value)
}

export async function verifyJwt(decoded: DecodedJwt, expectedAlgorithm: string, secret: string): Promise<boolean> {
  if (decoded.algorithm === 'none') throw new JwtError('Unsecured tokens with alg:none cannot be verified.')
  if (!expectedAlgorithm) throw new JwtError('Select the expected signing algorithm.')
  if (!isHmacAlgorithm(expectedAlgorithm) || !isHmacAlgorithm(decoded.algorithm)) {
    throw new JwtError('Signature verification supports HS256, HS384, and HS512 only.')
  }
  if (expectedAlgorithm !== decoded.algorithm) {
    throw new JwtError('The header algorithm does not match the expected algorithm.')
  }
  if (decoded.unsupportedExtension) throw new JwtError('This token uses unsupported signing extensions.')
  if (!secret) throw new JwtError('Enter the shared verification secret.')
  if (secret.length > jwtSecretLimit) throw new JwtError('The verification secret is limited to 4 KiB.')
  const encoder = new TextEncoder()
  const keyBytes = encoder.encode(secret)
  if (keyBytes.byteLength > jwtSecretLimit) throw new JwtError('The verification secret is limited to 4 KiB.')
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new JwtError('Web Crypto requires a secure browser context, such as HTTPS or localhost.')
  const key = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: hashes[expectedAlgorithm] }, false, ['verify'])
  return subtle.verify('HMAC', key, decoded.signature, encoder.encode(decoded.signingInput))
}
