const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

type FieldDefinition = { label: string; min: number; max: number; help: string; names?: string[] }

export const cronFields = [
  { label: 'Minute', min: 0, max: 59, help: 'Minute within the hour' },
  { label: 'Hour', min: 0, max: 23, help: 'Hour on a 24-hour clock' },
  { label: 'Day of month', min: 1, max: 31, help: 'Calendar day within the month' },
  { label: 'Month', min: 1, max: 12, help: 'Calendar month, or JAN–DEC', names: monthNames },
  { label: 'Day of week', min: 0, max: 7, help: 'SUN–SAT, with 0 and 7 both Sunday', names: [...weekdayNames, 'Sunday'] },
] satisfies FieldDefinition[]

export const cronPresets = [
  { label: 'Every minute', expression: '* * * * *' },
  { label: 'Hourly', expression: '0 * * * *' },
  { label: 'Daily', expression: '0 9 * * *' },
  { label: 'Weekly', expression: '0 9 * * MON' },
  { label: 'Monthly', expression: '0 9 1 * *' },
  { label: 'Weekdays', expression: '0 9 * * MON-FRI' },
]
export const cronExample = '*/15 9-17 * * MON-FRI'
export const cronExpressionLimit = 256
export const cronPreviewCount = 10
export const cronHorizonDays = 18_300

type Term = { start: number; end: number; step: number }
type Selection = { wildcard: boolean; terms: Term[]; values: number[] }
export type CronSchedule = { minute: Selection; hour: Selection; monthDay: Selection; month: Selection; weekday: Selection }
export type CronZone = 'utc' | 'local'
export type CronJob = { expression: string; zone: CronZone; after: number }
export type CronPreview = { times: number[] } | { error: string }

export function cronTokens(expression: string): string[] {
  return expression.trim().split(/[ \t]+/).filter(Boolean)
}

function fieldValue(source: string, field: FieldDefinition): number {
  if (/^[0-9]{1,2}$/.test(source)) return Number(source)
  const index = field.names?.findIndex((name) => name.slice(0, 3).toLowerCase() === source.toLowerCase()) ?? -1
  return index >= 0 ? field.min + index : NaN
}

function parseField(source: string, field: FieldDefinition): Selection | null {
  const items = source.split(',')
  const values = new Set<number>()
  const terms: Term[] = []
  for (const item of items) {
    const [range, stepText, ...extra] = item.split('/')
    const [from, to, ...extraRange] = range.split('-')
    const any = range === '*'
    if (extra.length || extraRange.length || (any && items.length > 1)) return null
    if (stepText !== undefined && ((!any && to === undefined) || !/^[0-9]{1,2}$/.test(stepText))) return null
    const start = any ? field.min : fieldValue(from, field)
    const end = any ? field.max : to === undefined ? start : fieldValue(to, field)
    const step = Number(stepText ?? 1)
    if (!(start >= field.min && end <= field.max && start <= end) || step < 1 || step > field.max - field.min + 1) return null
    for (let value = start; value <= end; value += step) values.add(value)
    terms.push({ start, end, step })
  }
  return { wildcard: source.startsWith('*'), terms, values: [...values].sort((a, b) => a - b) }
}

export function parseCron(expression: string): { schedule: CronSchedule } | { error: string } {
  if (expression.length > cronExpressionLimit) return { error: 'Expression exceeds the 256-character limit.' }
  if (/[^\x20-\x7E\t]/.test(expression)) return { error: 'Enter a single-line expression using ASCII field characters.' }
  const tokens = cronTokens(expression)
  if (tokens.length !== cronFields.length) return { error: 'Enter exactly five fields: minute, hour, day of month, month, and day of week.' }
  const selections: Selection[] = []
  for (const [index, definition] of cronFields.entries()) {
    const selection = parseField(tokens[index], definition)
    if (!selection) {
      return {
        error: `${definition.label}: use ${definition.min}–${definition.max}${definition.names ? ' or three-letter names' : ''} with *, commas, ascending ranges, or steps on * and ranges.`,
      }
    }
    selections.push(selection)
  }
  const [minute, hour, monthDay, month, weekday] = selections
  return { schedule: { minute, hour, monthDay, month, weekday } }
}

const list = new Intl.ListFormat('en', { type: 'disjunction' })

function selectsEveryValue(selection: Selection): boolean {
  return selection.wildcard && selection.terms[0].step === 1
}

function selectionText(selection: Selection, label: string, name: (value: number) => string = String): string {
  if (selectsEveryValue(selection)) return `every ${label}`
  return list.format(selection.terms.map(({ start, end, step }) => {
    if (start === end) return `${label} ${name(start)}`
    if (step === 1) return `${label} ${name(start)} through ${name(end)}`
    return `${label} ${name(start)} through ${name(end)} in steps of ${step}`
  }))
}

export function describeCron({ minute, hour, monthDay, month, weekday }: CronSchedule): string {
  let time = `At ${selectionText(minute, 'minute')} during ${selectionText(hour, 'hour')}`
  if (minute.values.length === 1 && hour.values.length === 1) {
    time = `At ${[hour.values[0], minute.values[0]].map((value) => String(value).padStart(2, '0')).join(':')}`
  } else if (selectsEveryValue(hour)) {
    if (selectsEveryValue(minute)) time = 'Every minute'
    else if (minute.values.length === 1 && minute.values[0] === 0) time = 'At the start of every hour'
  }
  const day = selectsEveryValue(monthDay) ? '' : selectionText(monthDay, 'day of month')
  const week = selectsEveryValue(weekday) ? '' : selectionText(weekday, 'weekday', (value) => value === 7 ? 'Sunday (7)' : weekdayNames[value])
  const days = [day, week].filter(Boolean).join(monthDay.wildcard || weekday.wildcard ? ' and ' : ' or ')
  const months = selectsEveryValue(month) ? '' : ` in ${selectionText(month, 'month', (value) => monthNames[value - 1])}`
  return `${time}${days ? ` on ${days}` : ''}${months}.`
}
