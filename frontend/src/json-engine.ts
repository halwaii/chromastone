export const jsonInputLimit = 256 * 1024
const maxDepth = 128
const maxValues = 30000
const maxOutput = 512 * 1024
const maxChanges = 300

export type JsonOperation = 'format' | 'minify' | 'validate' | 'compare'
export type Indentation = '2' | '4' | 'tab'
export type JsonJob = { operation: JsonOperation; source: string; other: string; indentation: Indentation }

type Span = { start: number; end: number }
type JsonNode = Span & (
  | { kind: 'object'; entries: { key: string; name: Span; value: JsonNode }[] }
  | { kind: 'array'; items: JsonNode[] }
  | { kind: 'string'; text: string }
  | { kind: 'number' | 'literal' }
)

export type JsonChange = { path: string; kind: 'Added' | 'Removed' | 'Modified'; left?: string; right?: string }
export type JsonResult =
  | { kind: 'output'; text: string }
  | { kind: 'valid' }
  | { kind: 'diff'; changes: JsonChange[]; truncated: boolean }
  | { kind: 'error'; side: 'Input' | 'Comparison'; message: string; line?: number; column?: number }

class JsonProblem extends Error {
  readonly offset?: number

  constructor(message: string, offset?: number) {
    super(message)
    this.offset = offset
  }
}

// eslint-disable-next-line no-control-regex -- JSON strings forbid unescaped control characters.
const stringToken = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"/y
const numberToken = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const literalToken = /true|false|null/y
const jsonWhitespace = /^[ \t\r\n]$/

export function utf8Size(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export function fitsJsonInput(value: string): boolean {
  return value.length <= jsonInputLimit && utf8Size(value) <= jsonInputLimit
}

function parse(source: string): JsonNode {
  if (!fitsJsonInput(source)) throw new JsonProblem('Input exceeds the 256 KiB limit.')
  let position = 0
  let values = 0

  function fail(message: string): never {
    throw new JsonProblem(message, position)
  }

  function skipSpace() {
    while (jsonWhitespace.test(source[position] ?? '')) position++
  }

  function take(character: string) {
    skipSpace()
    if (source[position] !== character) return false
    position++
    return true
  }

  function token(pattern: RegExp) {
    pattern.lastIndex = position
    const result = pattern.exec(source)
    if (result) position = pattern.lastIndex
    return result?.[0]
  }

  function readString() {
    const start = position
    const value = token(stringToken)
    if (!value) fail('Unterminated string or invalid escape.')
    return { start, end: position, text: JSON.parse(value) as string }
  }

  function readValue(depth: number): JsonNode {
    skipSpace()
    if (depth > maxDepth) fail('JSON exceeds the 128-level nesting limit.')
    if (++values > maxValues) fail('JSON exceeds the 30,000-value limit.')
    const start = position
    switch (source[position]) {
      case '{': {
        position++
        const entries: Extract<JsonNode, { kind: 'object' }>['entries'] = []
        if (!take('}')) {
          for (;;) {
            skipSpace()
            if (source[position] !== '"') fail('Expected an object key in double quotes.')
            const name = readString()
            if (!take(':')) fail('Expected a colon after the object key.')
            entries.push({ key: name.text, name, value: readValue(depth + 1) })
            if (take('}')) break
            if (!take(',')) fail('Expected a comma or closing brace.')
          }
        }
        return { kind: 'object', start, end: position, entries }
      }
      case '[': {
        position++
        const items: JsonNode[] = []
        if (!take(']')) {
          for (;;) {
            items.push(readValue(depth + 1))
            if (take(']')) break
            if (!take(',')) fail('Expected a comma or closing bracket.')
          }
        }
        return { kind: 'array', start, end: position, items }
      }
      case '"':
        return { kind: 'string', ...readString() }
      default:
        if (token(numberToken)) return { kind: 'number', start, end: position }
        if (token(literalToken)) return { kind: 'literal', start, end: position }
        return fail('Expected a JSON value.')
    }
  }

  skipSpace()
  if (position === source.length) fail('Enter a JSON value.')
  const root = readValue(0)
  skipSpace()
  if (position !== source.length) fail('Unexpected text after the JSON value.')
  return root
}

function render(source: string, root: JsonNode, indent: string): string {
  const pieces: string[] = []
  let size = 0
  function append(text: string) {
    size += text.length
    if (size > maxOutput) throw new JsonProblem('Formatted output is too large. Use less indentation or minify.')
    pieces.push(text)
  }
  function line(depth: number) {
    if (indent) append('\n' + indent.repeat(depth))
  }
  function visit(node: JsonNode, depth: number) {
    if (node.kind !== 'object' && node.kind !== 'array') {
      append(source.slice(node.start, node.end))
      return
    }
    const object = node.kind === 'object'
    append(object ? '{' : '[')
    const values = object ? node.entries : node.items
    values.forEach((item, index) => {
      if (index) append(',')
      line(depth + 1)
      if ('name' in item) {
        append(source.slice(item.name.start, item.name.end))
        append(indent ? ': ' : ':')
        visit(item.value, depth + 1)
      } else visit(item, depth + 1)
    })
    if (values.length) line(depth)
    append(object ? '}' : ']')
  }
  visit(root, 0)
  return pieces.join('')
}

function groupEntries(node: Extract<JsonNode, { kind: 'object' }>) {
  const groups = new Map<string, JsonNode[]>()
  for (const { key, value } of node.entries) {
    const existing = groups.get(key)
    if (existing) existing.push(value)
    else groups.set(key, [value])
  }
  return groups
}

function summarize(source: string, node: JsonNode) {
  return source.slice(node.start, Math.min(node.end, node.start + 160)) +
    (node.end - node.start > 160 ? '…' : '')
}

function compare(left: string, right: string, a: JsonNode, b: JsonNode): JsonResult {
  const changes: JsonChange[] = []
  let truncated = false

  function change(path: string, before?: JsonNode, after?: JsonNode) {
    if (changes.length >= maxChanges) {
      truncated = true
      return
    }
    changes.push({
      path: path || '(root)', kind: before ? after ? 'Modified' : 'Removed' : 'Added',
      left: before && summarize(left, before), right: after && summarize(right, after),
    })
  }

  function visit(before: JsonNode | undefined, after: JsonNode | undefined, path: string) {
    if (truncated) return
    if (!before || !after || before.kind !== after.kind) return change(path, before, after)
    if (before.kind === 'object' && after.kind === 'object') {
      const from = groupEntries(before)
      const to = groupEntries(after)
      for (const key of new Set([...from.keys(), ...to.keys()])) {
        if (truncated) break
        const oldValues = from.get(key) ?? []
        const newValues = to.get(key) ?? []
        const length = Math.max(oldValues.length, newValues.length)
        const escaped = key.replaceAll('~', '~0').replaceAll('/', '~1')
        for (let index = 0; index < length && !truncated; index++) {
          const occurrence = length > 1 ? ` [occurrence ${index + 1}]` : ''
          // Bound displayed paths for unusually long keys.
          const suffix = '/' + escaped.slice(0, 120) + (escaped.length > 120 ? '…' : '') + occurrence
          visit(oldValues[index], newValues[index], path.length < 768 ? path + suffix : path)
        }
      }
      return
    }
    if (before.kind === 'array' && after.kind === 'array') {
      for (let index = 0; index < Math.max(before.items.length, after.items.length) && !truncated; index++) {
        visit(before.items[index], after.items[index], `${path}/${index}`)
      }
      return
    }
    const equal = before.kind === 'string' && after.kind === 'string'
      ? before.text === after.text
      : left.slice(before.start, before.end) === right.slice(after.start, after.end)
    if (!equal) change(path, before, after)
  }

  visit(a, b, '')
  return { kind: 'diff', changes, truncated }
}

export function runJsonJob({ operation, source, other, indentation }: JsonJob): JsonResult {
  let side: 'Input' | 'Comparison' = 'Input'
  try {
    const root = parse(source)
    if (operation === 'validate') return { kind: 'valid' }
    if (operation === 'compare') {
      side = 'Comparison'
      return compare(source, other, root, parse(other))
    }
    const indent = operation === 'minify' ? '' : indentation === 'tab' ? '\t' : ' '.repeat(Number(indentation))
    return { kind: 'output', text: render(source, root, indent) }
  } catch (error) {
    if (!(error instanceof JsonProblem)) throw error
    if (error.offset === undefined) return { kind: 'error', side, message: error.message }
    const lines = (side === 'Input' ? source : other).slice(0, error.offset).split(/\r\n|\r|\n/)
    return { kind: 'error', side, message: error.message, line: lines.length, column: lines[lines.length - 1].length + 1 }
  }
}

// Inspect a JSON object without coercing its property values to JS numbers.
export function inspectJsonObject(source: string) {
  try {
    const node = parse(source)
    if (node.kind !== 'object') return null
    return {
      formatted: render(source, node, '  '),
      entries: node.entries.map(({ key, value }) => ({
        key, kind: value.kind, raw: source.slice(value.start, value.end),
      })),
    }
  } catch (error) {
    if (error instanceof JsonProblem) return null
    throw error
  }
}
