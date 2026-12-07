export const regexPatternLimit = 4 * 1024
export const regexTextLimit = 64 * 1024
export const regexOutputLimit = 256 * 1024
export const regexMatchLimit = 1000
export const regexTimeoutMs = 1000

export const regexFlags = [
  ['g', 'Global'],
  ['i', 'Ignore case'],
  ['m', 'Multiline'],
  ['s', 'Dot matches newlines'],
  ['u', 'Unicode'],
  ['y', 'Sticky'],
] as const

export const regexExamples = [
  {
    id: 'email', label: 'Email',
    pattern: String.raw`\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b`, flags: 'gi',
    text: 'Email dev@example.com or ops+alerts@example.org.',
    note: 'Finds common ASCII email shapes. Quoted local parts and international addresses are outside the example, and a match says nothing about deliverability.',
  },
  {
    id: 'uuid', label: 'UUID',
    pattern: String.raw`\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b`, flags: 'gi',
    text: 'Request ID: a1b2c3d4-e5f6-4789-a012-3456789abcde',
    note: 'Checks the hyphenated hexadecimal shape. UUID version and variant bits are outside the example.',
  },
  {
    id: 'date', label: 'Date',
    pattern: String.raw`\b(?<year>[0-9]{4})-(?<month>0[1-9]|1[0-2])-(?<day>0[1-9]|[12][0-9]|3[01])\b`, flags: 'g',
    text: 'Published 2026-12-07. Updated 2026-12-10.',
    note: 'Finds YYYY-MM-DD with month and day ranges. Calendar rules such as leap years are outside the example.',
  },
  {
    id: 'ipv4', label: 'IPv4',
    pattern: String.raw`\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b`, flags: 'g',
    text: 'Server 192.0.2.10, client 203.0.113.42.',
    note: 'Finds four decimal groups. Valid IPv4 addresses also require each group to be within 0–255.',
  },
] as const

export type RegexJob = { pattern: string; flags: string; text: string; replacement?: string }
export type RegexGroup = { label: string; value: string | undefined }
export type RegexMatch = { start: number; end: number; groups: RegexGroup[]; groupsTruncated: boolean }
export type RegexSuccess = { matches: RegexMatch[]; moreMatches: boolean; preview?: string; previewError?: string }
export type RegexResult = RegexSuccess | { error: string }

const utf8 = new TextEncoder()

export function regexByteSize(value: string): number {
  return utf8.encode(value).byteLength
}

export function regexFits(value: string, limit: number): boolean {
  return value.length <= limit && regexByteSize(value) <= limit
}
