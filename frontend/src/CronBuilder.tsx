import { CalendarClock, Copy, LockKeyhole, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cronExample, cronExpressionLimit, cronFields, cronHorizonDays, cronPresets, cronPreviewCount, cronTokens, describeCron, parseCron } from './cron'
import type { CronJob, CronPreview, CronZone } from './cron'

const previewTimeout = 2000
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const emptyFields = () => cronFields.map(() => '')
const fieldModes = [
  ['any', 'Any value'],
  ['values', 'Values or list'],
  ['range', 'Range'],
  ['step', 'Step'],
  ['custom', 'Custom'],
] as const

type ActivePreview = { worker: Worker; timer: number }

function stopPreview(run: ActivePreview | null) {
  if (!run) return
  window.clearTimeout(run.timer)
  run.worker.terminate()
}

function fieldMode(value: string): string {
  if (value === '*') return 'any'
  if (value.includes('/')) return 'step'
  if (/^[a-z0-9]+-[a-z0-9]+$/i.test(value)) return 'range'
  if (/^[a-z0-9]+(?:,[a-z0-9]+)*$/i.test(value)) return 'values'
  return 'custom'
}

function fieldTemplate(mode: string, min: number, max: number): string {
  switch (mode) {
    case 'any': return '*'
    case 'values': return String(min)
    case 'range': return `${min}-${max}`
    case 'step': return '*/2'
    default: return ''
  }
}

const dateOptions: Intl.DateTimeFormatOptions = {
  weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', calendar: 'gregory',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset',
}
const dateFormat = {
  utc: new Intl.DateTimeFormat(undefined, { ...dateOptions, timeZone: 'UTC' }),
  local: new Intl.DateTimeFormat(undefined, dateOptions),
}

export function CronBuilder() {
  const [mode, setMode] = useState<'builder' | 'manual'>('builder')
  const [expression, setExpression] = useState('')
  const [fields, setFields] = useState(emptyFields)
  const [zone, setZone] = useState<CronZone>('utc')
  const [times, setTimes] = useState<number[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const active = useRef<ActivePreview | null>(null)
  const expressionField = useRef<HTMLTextAreaElement>(null)
  const parsed = expression.trim() ? parseCron(expression) : null
  const validation = parsed && 'error' in parsed ? parsed.error : ''
  const description = parsed && 'schedule' in parsed ? describeCron(parsed.schedule) : ''

  useEffect(() => () => {
    stopPreview(active.current)
    active.current = null
  }, [])

  function resetPreview() {
    stopPreview(active.current)
    active.current = null
    setTimes(null)
    setBusy(false)
    setError('')
    setFeedback('')
  }

  function loadExpression(value: string) {
    resetPreview()
    if (value.length > cronExpressionLimit) {
      setError('Expression exceeds the 256-character limit.')
      return
    }
    const tokens = cronTokens(value)
    setExpression(value)
    setFields(cronFields.map((_, index) => tokens[index] ?? ''))
  }

  function editField(index: number, value: string) {
    resetPreview()
    if (/\s/.test(value)) {
      setError('Use one token per visual field. Separate multiple values with commas.')
      return
    }
    const next = fields.map((field, position) => position === index ? value : field)
    const combined = next.join(' ')
    if (combined.length > cronExpressionLimit) {
      setError('Expression exceeds the 256-character limit.')
      return
    }
    setFields(next)
    setExpression(combined.trim() ? combined : '')
  }

  function preview(after: number, startedAt: number) {
    resetPreview()
    if (!description) {
      if (!validation) setError('Build an expression or enter five cron fields first.')
      return
    }
    try {
      const deadline = startedAt + previewTimeout
      const worker = new Worker(new URL('./cron.worker.ts', import.meta.url), { type: 'module' })
      const timeout = { error: 'Preview timed out. Try a simpler schedule or switch to UTC.' }
      const timer = window.setTimeout(() => finish(timeout), previewTimeout)
      active.current = { worker, timer }

      function finish(result: CronPreview) {
        if (active.current?.worker !== worker) return
        stopPreview(active.current)
        active.current = null
        setBusy(false)
        if ('error' in result) setError(result.error)
        else setTimes(result.times)
      }

      worker.addEventListener('message', (event: MessageEvent<CronPreview>) => {
        finish(performance.now() >= deadline ? timeout : event.data)
      })
      worker.addEventListener('error', (event) => {
        event.preventDefault()
        finish({ error: 'The browser could not calculate this schedule.' })
      })
      setBusy(true)
      worker.postMessage({ expression, zone, after } satisfies CronJob)
    } catch {
      resetPreview()
      setError('The browser could not start the preview worker.')
    }
  }

  async function copyExpression() {
    setFeedback('')
    try {
      await navigator.clipboard.writeText(cronTokens(expression).join(' '))
      setFeedback('Expression copied.')
    } catch {
      expressionField.current?.focus()
      expressionField.current?.select()
      setFeedback('Expression selected. Copy it manually.')
    }
  }

  return (
    <div className="json-studio cron-builder">
      <section className="workspace-panel cron-controls">
        <div className="cron-mode-row">
          <div role="group" aria-label="Expression editor" className="flex flex-wrap gap-2">
            <button type="button" className="button button-outline json-toggle" aria-pressed={mode === 'builder'} onClick={() => setMode('builder')}>Visual builder</button>
            <button type="button" className="button button-outline json-toggle" aria-pressed={mode === 'manual'} onClick={() => setMode('manual')}>Manual entry</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button button-outline" onClick={() => loadExpression(cronExample)}>Load example</button>
            <button type="button" className="button button-outline" onClick={() => loadExpression('')}><Trash2 size={15} aria-hidden="true" /> Clear</button>
          </div>
        </div>
        <div>
          <p className="inspector-label">Presets</p>
          <div role="group" aria-label="Schedule presets" className="flex flex-wrap gap-2">
            {cronPresets.map(({ label, expression: preset }) => (
              <button key={label} type="button" className="button button-outline json-toggle" aria-pressed={preset === expression}
                onClick={() => loadExpression(preset)}>{label}</button>
            ))}
          </div>
        </div>
        {mode === 'builder' && (
          <div className="cron-fields">
            {cronFields.map(({ label, min, max, help }, index) => (
              <div className="cron-field" key={label}>
                <label className="inspector-label" htmlFor={`cron-field-${index}`}>{label}</label>
                <select className="inspector-input" aria-label={`${label} mode`} value={fieldMode(fields[index])}
                  onChange={(event) => editField(index, fieldTemplate(event.target.value, min, max))}>
                  {fieldModes.map(([value, name]) => <option value={value} key={value}>{name}</option>)}
                </select>
                <input className="inspector-input cron-token" id={`cron-field-${index}`} spellCheck={false}
                  autoComplete="off" autoCapitalize="off" autoCorrect="off" value={fields[index]} placeholder="e.g. *"
                  onChange={(event) => editField(index, event.target.value)}
                  aria-describedby={`cron-help-${index}`} />
                <p id={`cron-help-${index}`} className="inspector-note"><code>{min}–{max}</code> · {help}</p>
              </div>
            ))}
          </div>
        )}
        <div>
          <label className="inspector-label" htmlFor="cron-expression">Cron expression</label>
          <div className="cron-expression-row">
            <textarea id="cron-expression" ref={expressionField} className="inspector-input cron-token cron-expression" value={expression} rows={1}
              readOnly={mode === 'builder'} spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off"
              placeholder="* * * * *" aria-invalid={!!validation || undefined}
              aria-describedby={validation ? 'cron-syntax cron-validation' : 'cron-syntax'}
              onChange={(event) => loadExpression(event.target.value)} />
            <button type="button" className="button button-outline" disabled={!description} onClick={() => void copyExpression()}>
              <Copy size={15} aria-hidden="true" /> Copy expression
            </button>
          </div>
          <p className="inspector-note" id="cron-syntax">Unix cron uses five fields. Quartz and six-field expressions are unsupported.</p>
          {validation && <p id="cron-validation" className="json-feedback json-error" role="alert">{validation}</p>}
          {description && <p className="cron-description">{description}</p>}
        </div>
      </section>

      <p className="json-privacy"><LockKeyhole size={15} aria-hidden="true" /> Expressions and previews stay in this browser tab.</p>
      {error && <p className="json-feedback json-error" role="alert">{error}</p>}
      {feedback && <p className="json-feedback" role="status">{feedback}</p>}

      <section className="workspace-panel" aria-labelledby="cron-preview-title">
        <div className="panel-heading cron-mode-row">
          <div>
            <h2 id="cron-preview-title">Next {cronPreviewCount} executions</h2>
            <p className="inspector-note">Preview starts after the current time.</p>
          </div>
          <button className="button button-primary" type="button" disabled={busy} onClick={() => preview(Date.now(), performance.now())}>
            <CalendarClock size={16} aria-hidden="true" /> Preview schedule
          </button>
        </div>
        <div className="cron-preview-body">
          <fieldset>
            <legend className="inspector-label">Timezone</legend>
            <div className="cron-zone-options">
              {([['utc', 'UTC'], ['local', `Browser local${localZone ? ` (${localZone})` : ''}`]] as const).map(([value, label]) => (
                <label key={value}>
                  <input type="radio" name="cron-zone" checked={value === zone} onChange={() => {
                    resetPreview()
                    setZone(value)
                  }} /> {label}
                </label>
              ))}
            </div>
          </fieldset>
          {zone === 'local' && <p className="inspector-note">Skipped clock times are omitted. Repeated clock times appear twice with different offsets.</p>}
          {busy && <p className="json-feedback" role="status">Calculating locally…</p>}
          {times?.length === cronPreviewCount && <p className="sr-only" role="status">{cronPreviewCount} upcoming executions</p>}
          {times && times.length < cronPreviewCount && <p className="json-feedback" role="status">
            {times.length === 0 ? 'No upcoming executions' : `${times.length} upcoming executions`} within the ${cronHorizonDays.toLocaleString()}-day search horizon.
          </p>}
          {times && times.length > 0 && (
            <ol className="cron-times" aria-label="Upcoming executions">
              {times.map((time, index) => (
                <li key={time}><span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                  <time dateTime={new Date(time).toISOString()}>{dateFormat[zone].format(time)}</time>
                </li>
              ))}
            </ol>
          )}
          {!times && !busy && <p className="inspector-note">Run a preview to see the next scheduled times.</p>}
        </div>
      </section>

      <details className="workspace-panel cron-guide" open={mode === 'manual' || undefined}>
        <summary>Field reference</summary>
        <dl>{cronFields.map(({ label, min, max, help }) => (
          <div key={label}><dt>{label}</dt><dd><code>{min}–{max}</code> · {help}</dd></div>
        ))}</dl>
        <p className="inspector-note">Use <code>*</code> for any value, a comma for a list, a hyphen for a range, and a slash for a step on a wildcard or range. Explicit day-of-month and weekday fields match with OR. If either starts with <code>*</code>, both fields must match.</p>
      </details>
    </div>
  )
}
