import assert from 'node:assert/strict'
import test from 'node:test'
import { cronExample, cronPresets, describeCron, parseCron } from '../src/cron.ts'
import { buildCronPreview } from '../src/cron-preview.ts'

function parse(expression) {
  const result = parseCron(expression)
  assert.ok('schedule' in result, result.error)
  return result.schedule
}

function preview(expression, after, zone = 'utc') {
  const result = buildCronPreview({ expression, after: Date.parse(after), zone })
  assert.ok('times' in result, result.error)
  return result.times.map((time) => new Date(time).toISOString())
}

function withTimezone(zone, callback) {
  const previous = process.env.TZ
  process.env.TZ = zone
  try {
    callback()
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
}

test('validates and expands five Unix fields, lists, ranges, steps, and aliases', () => {
  const schedule = parse(' 1,15-23/4,21\t*/6 1,15 jan-MAR FRI-7 ')
  assert.deepEqual(schedule.minute.values, [1, 15, 19, 21, 23])
  assert.deepEqual(schedule.hour.values, [0, 6, 12, 18])
  assert.deepEqual(schedule.monthDay.values, [1, 15])
  assert.deepEqual(schedule.month.values, [1, 2, 3])
  assert.deepEqual(schedule.weekday.values, [5, 6, 7])
  assert.deepEqual(parse('* * */10 */4 SUN,7').monthDay.values, [1, 11, 21, 31])
  assert.deepEqual(parse('* * */10 */4 SUN,7').month.values, [1, 5, 9])
  for (const { expression } of cronPresets) parse(expression)
  assert.match(describeCron(parse(cronExample)), /steps of 15.*Monday through Friday/)
  assert.equal(describeCron(parse('* * * * *')), 'Every minute.')
  assert.equal(describeCron(parse('0 9 13 * MON')), 'At 09:00 on day of month 13 or weekday Monday.')
})

test('rejects unsupported dialects, malformed lists, descending ranges, and invalid values', () => {
  for (const expression of [
    '', '@reboot', '0 0 * *', '0 0 9 * * *', '0 0 9 * * * 2026', '* * * * * run-job',
    '0 0 ? * MON', '0 0 L * *', '0 0 1W * *', '0 0 * * MON#3', '0 0 * * MONL',
    '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8',
    '* * * * FRI-MON', '* * * * JUL', '* * * MON *', '*/0 * * * *', '*/61 * * * *',
    '5/10 * * * *', '1-5/ * * * *', '1-5/2/3 * * * *', '5-2 * * * *', '1--5 * * * *',
    '*,2 * * * *', '1,,2 * * * *', '+1 * * * *', '5~8 * * * *', '* * * * *\n',
    '*\u00A0* * * *', '1'.repeat(257),
  ]) assert.match(parseCron(expression).error, /five fields|use |limit|ASCII/, expression)
})

test('uses chronological, minute-aligned times strictly after the start instant', () => {
  const everyMinute = preview('* * * * *', '2026-12-07T23:58:00Z')
  assert.equal(everyMinute.length, 10)
  assert.equal(everyMinute[0], '2026-12-07T23:59:00.000Z')
  assert.equal(everyMinute[1], '2026-12-08T00:00:00.000Z')
  assert.equal(everyMinute[9], '2026-12-08T00:08:00.000Z')
  assert.deepEqual(preview('10-20/5 9,10 * * *', '2026-12-07T09:10:01Z').slice(0, 4), [
    '2026-12-07T09:15:00.000Z', '2026-12-07T09:20:00.000Z', '2026-12-07T10:10:00.000Z', '2026-12-07T10:15:00.000Z',
  ])
})

test('applies day OR for two explicit fields, AND for wildcard steps, and the Sunday alias', () => {
  const after = '2026-03-01T00:00:00Z'
  assert.deepEqual(preview('0 0 13 * MON', after).slice(0, 4), [
    '2026-03-02T00:00:00.000Z', '2026-03-09T00:00:00.000Z', '2026-03-13T00:00:00.000Z', '2026-03-16T00:00:00.000Z',
  ])
  assert.deepEqual(preview('0 0 */2 * MON', after).slice(0, 2), ['2026-03-09T00:00:00.000Z', '2026-03-23T00:00:00.000Z'])
  assert.deepEqual(preview('0 0 * * 0,7,SUN', after), preview('0 0 * * SUN', after))
  assert.equal(preview('0 0 31 APR MON', after)[0], '2026-04-06T00:00:00.000Z')
})

test('respects month lengths and Gregorian leap years within the bounded horizon', () => {
  assert.deepEqual(preview('0 0 31 FEB *', '2026-12-07T00:00:00Z'), [])
  assert.equal(preview('0 0 31 * *', '2026-03-31T00:00:00Z')[0], '2026-05-31T00:00:00.000Z')
  const leapDays = preview('0 0 29 FEB *', '2095-12-07T00:00:00Z')
  assert.equal(leapDays.length, 10)
  assert.deepEqual(leapDays.slice(0, 3), ['2096-02-29T00:00:00.000Z', '2104-02-29T00:00:00.000Z', '2108-02-29T00:00:00.000Z'])
})

test('uses local weekdays and offsets, skips missing DST minutes, and includes both repeats', () => {
  withTimezone('America/New_York', () => {
    assert.equal(preview('0 0 * * MON', '2026-03-02T00:15:00Z', 'local')[0], '2026-03-02T05:00:00.000Z')
    assert.equal(preview('0 0 * * MON', '2026-03-02T00:15:00Z')[0], '2026-03-09T00:00:00.000Z')
    assert.equal(preview('30 2 * * *', '2026-03-08T05:00:00Z', 'local')[0], '2026-03-09T06:30:00.000Z')
    assert.deepEqual(preview('30 1 * * *', '2026-11-01T04:00:00Z', 'local').slice(0, 3), [
      '2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z', '2026-11-02T06:30:00.000Z',
    ])
    assert.equal(preview('30 1 * * *', '2026-11-01T05:45:00Z', 'local')[0], '2026-11-01T06:30:00.000Z')
    assert.deepEqual(preview('0 0 31 FEB *', '2026-12-07T00:00:00Z', 'local'), [])
  })
  withTimezone('Asia/Kathmandu', () => {
    assert.equal(preview('0 0 * * MON', '2026-03-01T18:00:00Z', 'local')[0], '2026-03-01T18:15:00.000Z')
  })
})
