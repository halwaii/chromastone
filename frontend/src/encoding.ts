export const encodingInputLimit = 256 * 1024

export const codecs = [
  { id: 'base64', label: 'Base64', example: 'Q2hyb21hc3RvbmUg8J+agA==' },
  { id: 'base64url', label: 'Base64URL', example: 'Q2hyb21hc3RvbmUg8J-agA' },
  { id: 'url', label: 'URL component', example: 'Chromastone%20%F0%9F%9A%80' },
  { id: 'hex', label: 'Hexadecimal', example: '4368726f6d6173746f6e6520f09f9a80' },
] as const

export const hashAlgorithms = ['SHA-256', 'SHA-384', 'SHA-512'] as const
export type EncodingMethod = typeof codecs[number]['id'] | typeof hashAlgorithms[number]
export type EncodingDirection = 'encode' | 'decode'
export type EncodingJob = { method: EncodingMethod; direction: EncodingDirection; input: string }
export type EncodingResult = { output: string } | { error: string }

const utf8 = new TextEncoder()
const hexPairs = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'))

class EncodingError extends Error {}

export function isHash(method: EncodingMethod): method is typeof hashAlgorithms[number] {
  return hashAlgorithms.some((algorithm) => algorithm === method)
}

export function encodingByteSize(text: string): number {
  return utf8.encode(text).byteLength
}

export function fitsEncodingInput(text: string): boolean {
  return text.length <= encodingInputLimit && encodingByteSize(text) <= encodingInputLimit
}

function toHex(bytes: Uint8Array): string {
  const pairs = new Array<string>(bytes.length)
  for (let index = 0; index < bytes.length; index++) pairs[index] = hexPairs[bytes[index]]
  return pairs.join('')
}

function fromHex(text: string): Uint8Array {
  if (text.length % 2 !== 0 || /[^0-9a-f]/i.test(text)) {
    throw new EncodingError('Hexadecimal needs an even number of digits (0–9 and A–F), with no spaces or prefix.')
  }
  const bytes = new Uint8Array(text.length / 2)
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(text.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

function toBase64(bytes: Uint8Array, urlSafe: boolean): string {
  const chunks: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)))
  }
  const encoded = btoa(chunks.join(''))
  return urlSafe ? encoded.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : encoded
}

function fromBase64(text: string, urlSafe: boolean): Uint8Array {
  const invalid = new EncodingError(urlSafe
    ? 'Invalid Base64URL. Use the URL-safe alphabet (A–Z, a–z, 0–9, - and _) and omit padding or use it correctly.'
    : 'Invalid Base64. Use the standard alphabet (A–Z, a–z, 0–9, + and /) and include required padding.')
  const pattern = urlSafe ? /^[A-Za-z0-9_-]*={0,2}$/ : /^[A-Za-z0-9+/]*={0,2}$/
  if (!pattern.test(text)) throw invalid
  const standard = urlSafe ? text.replaceAll('-', '+').replaceAll('_', '/') : text
  let binary: string
  try {
    binary = atob(standard)
  } catch {
    throw invalid
  }
  // A canonical round trip rejects incorrect padding and unused trailing bits.
  const canonical = btoa(binary)
  if (standard !== canonical && !(urlSafe && standard === canonical.replace(/=+$/, ''))) throw invalid
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function toText(bytes: Uint8Array, format: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new EncodingError(`The ${format} bytes do not form valid UTF-8 text.`)
  }
}

export async function runEncodingJob({ method, direction, input }: EncodingJob): Promise<EncodingResult> {
  try {
    if (!fitsEncodingInput(input)) throw new EncodingError('Input exceeds the 256 KiB limit.')
    // With the Unicode flag this matches lone surrogates, not valid pairs.
    if (/[\uD800-\uDFFF]/u.test(input)) throw new EncodingError('Input contains an invalid Unicode character.')
    if (isHash(method)) {
      const subtle = globalThis.crypto?.subtle
      if (!subtle) throw new EncodingError('Hashing requires a secure browser context, such as HTTPS or localhost.')
      return { output: toHex(new Uint8Array(await subtle.digest(method, utf8.encode(input)))) }
    }
    if (method === 'url') {
      try {
        return { output: direction === 'encode' ? encodeURIComponent(input) : decodeURIComponent(input) }
      } catch {
        throw new EncodingError('Invalid URL component. Check the percent escapes and their UTF-8 bytes.')
      }
    }
    if (method === 'hex') {
      return { output: direction === 'encode' ? toHex(utf8.encode(input)) : toText(fromHex(input), 'hexadecimal') }
    }
    const urlSafe = method === 'base64url'
    return {
      output: direction === 'encode'
        ? toBase64(utf8.encode(input), urlSafe)
        : toText(fromBase64(input, urlSafe), urlSafe ? 'Base64URL' : 'Base64'),
    }
  } catch (error) {
    if (error instanceof EncodingError) return { error: error.message }
    return { error: 'Processing could not be completed. Try again.' }
  }
}
