import { cronHorizonDays, cronPreviewCount, parseCron } from './cron.ts'
import type { CronJob, CronPreview, CronSchedule } from './cron.ts'

const minuteMs = 60_000
const dayMs = 24 * 60 * minuteMs

function matchesDate(schedule: CronSchedule, date: Date, utc: boolean): boolean {
  const month = utc ? date.getUTCMonth() : date.getMonth()
  if (!schedule.month.values.includes(month + 1)) return false
  const monthDay = schedule.monthDay.values.includes(utc ? date.getUTCDate() : date.getDate())
  const weekday = utc ? date.getUTCDay() : date.getDay()
  const weekDay = schedule.weekday.values.includes(weekday) || (weekday === 0 && schedule.weekday.values.includes(7))
  return schedule.monthDay.wildcard || schedule.weekday.wildcard ? monthDay && weekDay : monthDay || weekDay
}

export function buildCronPreview({ expression, zone, after }: CronJob): CronPreview {
  const parsed = parseCron(expression)
  if ('error' in parsed) return parsed
  if (!Number.isFinite(after) || (zone !== 'utc' && zone !== 'local')) return { error: 'Invalid preview start time or timezone.' }
  const schedule = parsed.schedule
  const start = (Math.floor(after / minuteMs) + 1) * minuteMs
  const end = start + cronHorizonDays * dayMs
  const times: number[] = []
  const date = new Date(start)

  for (let day = Math.floor(start / dayMs) * dayMs; day < end; day += dayMs) {
    date.setTime(day)
    if (zone === 'utc') {
      if (!matchesDate(schedule, date, true)) continue
      for (const hour of schedule.hour.values) {
        for (const minute of schedule.minute.values) {
          const time = day + (hour * 60 + minute) * minuteMs
          if (time < start || time >= end) continue
          times.push(time)
          if (times.length === cronPreviewCount) return { times }
        }
      }
    } else {
      // Local offsets are smaller than a day. Skip UTC days whose three possible
      // local calendar dates all fail before checking individual instants.
      if (![-dayMs, 0, dayMs].some((offset) => {
        date.setTime(day + offset)
        return matchesDate(schedule, date, true)
      })) continue

      for (let time = Math.max(day, start); time < Math.min(day + dayMs, end); time += minuteMs) {
        date.setTime(time)
        if (schedule.minute.values.includes(date.getMinutes()) && schedule.hour.values.includes(date.getHours())
          && matchesDate(schedule, date, false)) {
          times.push(time)
          if (times.length === cronPreviewCount) return { times }
        }
      }
    }
  }
  return { times }
}
