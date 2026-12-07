import assert from 'node:assert/strict'
import test from 'node:test'
import { fitsJsonInput, jsonInputLimit, runJsonJob, utf8Size } from '../src/json-engine.ts'

function job(operation, source, other = '', indentation = '2') {
  return runJsonJob({ operation, source, other, indentation })
}

test('format and minify preserve precision, keys, duplicates, and literal escape spelling', () => {
  const raw = String.raw`{ "n": 9007199254740993, "n": 0.1234567890123456789, "s": "\uD83D\uDE80", "a": [null, 1e400, {}] }`
  const compact = String.raw`{"n":9007199254740993,"n":0.1234567890123456789,"s":"\uD83D\uDE80","a":[null,1e400,{}]}`
  assert.deepEqual(job('minify', raw), { kind: 'output', text: compact })
  for (const [style, indent] of [['2', '  '], ['4', '    '], ['tab', '\t']]) {
    const formatted = job('format', raw, '', style)
    assert.equal(formatted.kind, 'output')
    assert.match(formatted.text, new RegExp(`^\\{\\n${indent}"n": 9007199254740993,`))
    assert.equal(job('minify', formatted.text).text, compact)
  }
})

test('accepts root primitives, nested Unicode, and empty containers', () => {
  for (const input of ['null', 'false', '0', '-0', '"雪🚀"', '[]', '{}', '[{"nested":["🐈"]}]']) {
    assert.deepEqual(job('validate', input), { kind: 'valid' })
  }
  assert.equal(utf8Size('雪🚀'), 7)
})

test('validation locates errors and distinguishes the comparison input', () => {
  assert.deepEqual(job('validate', ' \n'), { kind: 'error', side: 'Input', line: 2, column: 1, message: 'Enter a JSON value.' })
  const invalid = job('validate', '{\r\n  "items": [1,]\r\n}')
  assert.deepEqual(invalid, { kind: 'error', side: 'Input', line: 2, column: 15, message: 'Expected a JSON value.' })
  assert.equal(job('compare', 'null', '{"x":}').side, 'Comparison')
  for (const input of ['{"x": 1,}', '01', '1e+', 'Infinity', '"\\q"', '"bad\nstring"', '[1 2]', '{} true', 'undefined']) {
    assert.equal(job('validate', input).kind, 'error', input)
  }
})

test('diff ignores object key order and string escapes but keeps array indices and numeric spelling', () => {
  const left = '{"a":[1,2],"b":"雪","drop":true,"n":9007199254740993,"x":1.0}'
  const right = String.raw`{"x":1,"b":"\u96ea","a":[2,1],"n":9007199254740992,"new":null}`
  const result = job('compare', left, right)
  assert.equal(result.kind, 'diff')
  assert.deepEqual(result.changes.map(({ path, kind }) => [path, kind]), [
    ['/a/0', 'Modified'], ['/a/1', 'Modified'], ['/drop', 'Removed'], ['/n', 'Modified'], ['/x', 'Modified'], ['/new', 'Added'],
  ])
  assert.equal(result.changes[3].left, '9007199254740993')
  assert.equal(result.changes[3].right, '9007199254740992')
  assert.deepEqual(job('compare', '{"a":1,"b":2}', '{"b":2,"a":1}').changes, [])
})

test('diff addresses duplicates and treats object keys, including prototype names, as data', () => {
  const left = '{"a/b~":1,"a/b~":2,"__proto__":true}'
  const right = '{"__proto__":true,"a/b~":1,"a/b~":3}'
  assert.deepEqual(job('compare', left, right).changes, [
    { path: '/a~1b~0 [occurrence 2]', kind: 'Modified', left: '2', right: '3' },
  ])
  assert.deepEqual(job('compare', '[]', '{}').changes, [
    { path: '(root)', kind: 'Modified', left: '[]', right: '{}' },
  ])
})

test('limits UTF-8 size, nesting, node count, expanded output, and number of diff rows', () => {
  assert.ok(fitsJsonInput('a'.repeat(jsonInputLimit)))
  assert.ok(!fitsJsonInput('🚀'.repeat(jsonInputLimit / 4 + 1)))
  assert.match(job('validate', '"' + 'x'.repeat(jsonInputLimit) + '"').message, /256 KiB/)
  assert.match(job('validate', '['.repeat(129) + '0' + ']'.repeat(129)).message, /nesting/)
  assert.match(job('validate', '[' + '0,'.repeat(30000) + '0]').message, /30,000/)
  const dense = '['.repeat(120) + '[' + '0,'.repeat(1500) + '0]' + ']'.repeat(120)
  assert.match(job('format', dense, '', '4').message, /output is too large/)
  const many = JSON.stringify(Array.from({ length: 301 }, (_, index) => index))
  const comparison = job('compare', '[]', many)
  assert.equal(comparison.changes.length, 300)
  assert.equal(comparison.truncated, true)
})
