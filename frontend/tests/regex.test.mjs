import assert from 'node:assert/strict'
import test from 'node:test'
import { runRegexJob } from '../src/regex-engine.ts'
import { regexExamples, regexMatchLimit, regexOutputLimit, regexPatternLimit, regexTextLimit } from '../src/regex-model.ts'

function run(pattern, text, flags = 'g', replacement) {
  return runRegexJob({ pattern, flags, text, replacement })
}

function offsets(result) {
  return result.matches.map(({ start, end }) => [start, end])
}

test('reports positions, full matches and both capture group kinds', () => {
  const result = run('(?<word>[a-z]+)(-)?(\\d*)', 'Z-7 b', 'gi')
  assert.deepEqual(offsets(result), [[0, 3], [4, 5]])
  assert.deepEqual(result.matches[0].groups, [
    { label: '1', value: 'Z' }, { label: '2', value: '-' }, { label: '3', value: '7' }, { label: 'word', value: 'Z' },
  ])
  assert.deepEqual(result.matches[1].groups, [
    { label: '1', value: 'b' }, { label: '2', value: undefined }, { label: '3', value: '' }, { label: 'word', value: 'b' },
  ])
  assert.deepEqual(run('(?<__proto__>a)', 'a').matches[0].groups[1], { label: '__proto__', value: 'a' })
})

test('respects global, case-insensitive, multiline, dotAll, Unicode and sticky flags', () => {
  assert.deepEqual(offsets(run('a', 'AaA', 'i')), [[0, 1]])
  assert.deepEqual(offsets(run('a', 'AaA', 'gi')), [[0, 1], [1, 2], [2, 3]])
  assert.deepEqual(offsets(run('^a$', 'x\na\na', 'gm')), [[2, 3], [4, 5]])
  assert.deepEqual(offsets(run('a.b', 'a\nb', 's')), [[0, 3]])
  assert.deepEqual(offsets(run('.', '🚀雪', 'gu')), [[0, 2], [2, 3]])
  assert.deepEqual(offsets(run('.', '🚀雪', 'g')), [[0, 1], [1, 2], [2, 3]])
  assert.deepEqual(offsets(run('a', 'aaba', 'gy')), [[0, 1], [1, 2]])
  assert.deepEqual(offsets(run('a', 'ba', 'y')), [])
  assert.deepEqual(offsets(run('a', 'aa', 'y')), [[0, 1]])
})

test('advances zero-length matches using the current Unicode mode', () => {
  assert.deepEqual(offsets(run('(?:)', '🚀', 'gu')), [[0, 0], [2, 2]])
  assert.deepEqual(offsets(run('(?:)', '🚀', 'g')), [[0, 0], [1, 1], [2, 2]])
  assert.deepEqual(offsets(run('', '', 'g')), [[0, 0]])
  assert.deepEqual(offsets(run('(?=a)', 'aa', 'gy')), [[0, 0], [1, 1]])
  assert.equal(run('(?:)', '🚀', 'gu', '|').preview, '|🚀|')
})

test('replacement previews agree with native JavaScript replacement tokens and flags', () => {
  const patterns = [
    ['(?<name>a)(b)?', 'g'], ['(a)(b)?', ''], ['(a)(b)?', 'gy'], ['(a)(b)?', 'y'],
    ['(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)', 'g'], ['(?<__proto__>a)', 'g'], ['(?=a)', 'g'],
  ]
  const templates = ['$$/$&/$`/$\'/end', '$1-$2-$0-$01-$02-$03-$12-$11-$10-$99', '$<name>$<missing>$<__proto__>',
    '$<a$&>/$<not-closed$&', 'trail$', '', '🚀']
  for (const [pattern, flags] of patterns) {
    for (const template of templates) {
      const text = 'abcdefghijk aa aba'
      assert.equal(run(pattern, text, flags, template).preview, text.replace(new RegExp(pattern, flags), template))
    }
  }
})

test('validates malformed patterns, supported flags and UTF-8 byte limits', () => {
  assert.match(run('(', 'text').error, /regular expression|unterminated/i)
  assert.match(run('a', 'a', 'gg').error, /supported flag/)
  assert.match(run('a', 'a', 'v').error, /supported flag/)
  assert.match(run('🚀'.repeat(regexPatternLimit / 4 + 1), '').error, /4 KiB/)
  assert.match(run('.', '🚀'.repeat(regexTextLimit / 4 + 1)).error, /64 KiB/)
  assert.match(run('.', '', 'g', 'a'.repeat(regexTextLimit + 1)).error, /Replacement/)
  assert.equal(run('z', 'a'.repeat(regexTextLimit), 'g', '').preview.length, regexTextLimit)
  for (const { pattern, flags, text } of regexExamples) assert.ok(run(pattern, text, flags).matches.length > 0)
})

test('bounds match results, captures and both ASCII and Unicode replacement expansion', () => {
  const exact = run('a', 'a'.repeat(regexMatchLimit))
  assert.equal(exact.matches.length, regexMatchLimit)
  assert.equal(exact.moreMatches, false)
  const limited = run('a', 'a'.repeat(regexMatchLimit + 1), 'g', 'b')
  assert.equal(limited.matches.length, regexMatchLimit)
  assert.equal(limited.moreMatches, true)
  assert.match(limited.previewError, /1,000/)
  assert.equal(limited.preview, undefined)

  const atLimit = run('a', 'aaaa', 'g', 'x'.repeat(regexTextLimit))
  assert.equal(atLimit.preview.length, regexOutputLimit)
  for (const replacement of ['x'.repeat(regexTextLimit), '🚀'.repeat(regexTextLimit / 4)]) {
    const expanded = run('a', 'aaaaa', 'g', replacement)
    assert.equal(expanded.matches.length, 5)
    assert.match(expanded.previewError, /256 KiB/)
    assert.equal(expanded.preview, undefined)
  }

  const captures = run('(?=(a+))a', 'a'.repeat(regexMatchLimit))
  assert.equal(captures.matches.length, regexMatchLimit)
  assert.ok(captures.matches.some((match) => match.groupsTruncated))
})
