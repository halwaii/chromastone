import { Clipboard, Play, Plus, Terminal, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, FormEvent, SetStateAction } from 'react'
import { api, ApiError, InvalidResponse } from './api'
import { JsonEditor } from './JsonEditor'
import { useAccountSession } from './Account'
import { executeDirect } from './runner-direct'
import { directRunnerEnabled } from './tools'
import { addHistory, authModes, bodyModes, compose, createDraft, curlCommand, formatJSON, methods, rowLimit } from './runner'
import type { AuthMode, BodyMode, Draft, HistoryEntry, Row, RunnerResponse } from './runner'

const exampleURL = 'https://example.com/'
const browserExampleURL = 'https://api.github.com/'
const sections = ['Query', 'Headers', 'Auth', 'Body'] as const

function Rows({ label, rows, onChange, nextId }: {
  label: string; rows: Row[]; onChange: (rows: Row[]) => void; nextId: () => number
}) {
  function update(id: number, changes: Partial<Row>) {
    onChange(rows.map((row) => row.id === id ? { ...row, ...changes } : row))
  }
  return (
    <div className="runner-rows" role="group" aria-label={`${label} rows`}>
      {rows.map((row, index) => (
        <div className="runner-row" key={row.id}>
          <input type="checkbox" checked={row.enabled} aria-label={`Enable ${label.toLowerCase()} ${index + 1}`}
            onChange={(event) => update(row.id, { enabled: event.target.checked })} />
          <input className="inspector-input" aria-label={`${label} name ${index + 1}`} placeholder="Name"
            value={row.name} maxLength={16384} onChange={(event) => update(row.id, { name: event.target.value })} />
          <input className="inspector-input" aria-label={`${label} value ${index + 1}`} placeholder="Value"
            value={row.value} maxLength={16384} onChange={(event) => update(row.id, { value: event.target.value })} />
          <button type="button" className="button button-outline runner-icon-button" aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}
            onClick={() => onChange(rows.filter(({ id }) => id !== row.id))}><X size={15} aria-hidden="true" /></button>
        </div>
      ))}
      <button type="button" className="button button-outline justify-self-start" disabled={rows.length >= rowLimit}
        onClick={() => onChange([...rows, { id: nextId(), name: '', value: '', enabled: true }])}>
        <Plus size={14} aria-hidden="true" /> Add {label.toLowerCase()}
      </button>
    </div>
  )
}

function Authentication({ auth, onChange }: { auth: Draft['auth']; onChange: (value: Draft['auth']) => void }) {
  return (
    <div className="runner-fields">
      <div><label className="inspector-label" htmlFor="runner-auth-mode">Authentication</label>
        <select id="runner-auth-mode" className="inspector-input" value={auth.mode} onChange={(event) =>
          onChange({ mode: event.target.value as AuthMode, name: '', secret: '', location: 'header' })}>
          {authModes.map((mode) => <option key={mode}>{mode}</option>)}
        </select>
      </div>
      {auth.mode === 'API Key' && <div><label className="inspector-label" htmlFor="runner-key-location">Send API key in</label>
        <select id="runner-key-location" className="inspector-input" value={auth.location} onChange={(event) =>
          onChange({ ...auth, location: event.target.value as Draft['auth']['location'] })}>
          <option value="header">Header</option><option value="query">Query parameter</option>
        </select>
      </div>}
      {(auth.mode === 'Basic Auth' || auth.mode === 'API Key') && <label>
        <span className="inspector-label">{auth.mode === 'Basic Auth' ? 'Username' : 'API key name'}</span>
        <input className="inspector-input" value={auth.name} maxLength={16384} autoComplete="off"
          onChange={(event) => onChange({ ...auth, name: event.target.value })} />
      </label>}
      {auth.mode !== 'None' && <label>
        <span className="inspector-label">{auth.mode === 'Basic Auth' ? 'Password' : auth.mode === 'API Key' ? 'API key value' : 'Bearer token'}</span>
        <input type="password" className="inspector-input" value={auth.secret} maxLength={16384} autoComplete="off"
          onChange={(event) => onChange({ ...auth, secret: event.target.value })} />
      </label>}
    </div>
  )
}

function ResponseInspector({ response, busy, feedback, browser }: {
  browser: boolean
  response: RunnerResponse | null; busy: boolean; feedback: { text: string; error?: boolean } | null
}) {
  const [view, setView] = useState<'formatted' | 'raw'>('formatted')
  const [copy, setCopy] = useState('')
  const formatted = useMemo(() => {
    if (response?.body_state !== 'text' || response.truncated) return null
    const result = formatJSON(response.body)
    return result.kind === 'output' ? result.text : null
  }, [response])
  const displayed = view === 'formatted' && formatted !== null ? formatted : response?.body

  async function copyResponse() {
    try {
      await navigator.clipboard.writeText(displayed ?? '')
      setCopy('Response copied.')
    } catch {
      setCopy('Clipboard unavailable. Select the response text to copy it.')
    }
  }

  return (
    <section className="workspace-panel min-w-0" aria-labelledby="runner-response">
      <div className="panel-heading flex items-center justify-between gap-2 flex-wrap">
        <h2 id="runner-response">Response</h2>
        {response && <div className="runner-response-meta" role="status">
          <span className={`runner-status ${response.status >= 400 ? 'runner-status-error' : ''}`}>
            {response.status} {response.status_text}
          </span>
          <span>{response.duration_ms} ms {browser ? 'in browser' : 'upstream'}</span>
          <span>{response.truncated ? '≥ ' : ''}{response.body_bytes.toLocaleString()} bytes</span>
          <span>captured body</span>
        </div>}
      </div>
      {busy ? <div className="empty-state" role="status"><p>Waiting for the upstream response…</p></div> : feedback ?
        <div className="inspector-panel-content" role={feedback.error ? 'alert' : 'status'}>{feedback.text}</div> : !response ?
          <div className="empty-state">
            <span className="empty-icon tool-icon tool-icon-accent"><Terminal size={24} aria-hidden="true" /></span>
            <h3>No response yet</h3><p>Send a request to inspect the upstream status, headers, and body.</p>
          </div> : (
            <div className="inspector-panel-content runner-fields">
              <details className="runner-response-headers">
                <summary>Response headers ({response.headers.length})</summary>
                {response.headers.length > 0 && <dl>{response.headers.map(({ name, value }, index) =>
                  <div key={index}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
              </details>
              {response.truncated && <p className="inspector-note">{browser ?
                'Capture limit reached. The response may be truncated.' : 'Response truncated at the capture limit.'}</p>}
              {response.body_state === 'empty' && <p className="inspector-note">The response has no body.</p>}
              {response.body_state === 'unsupported' && <p className="inspector-note">This response body uses an unsupported format, compression, or character encoding.</p>}
              {response.body_state === 'text' && <>
                <div className="runner-actions">
                  {formatted !== null && <button type="button" className="button button-outline json-toggle"
                    aria-pressed={view === 'formatted'} onClick={() => setView('formatted')}>Formatted JSON</button>}
                  <button type="button" className="button button-outline json-toggle"
                    aria-pressed={view === 'raw' || formatted === null} onClick={() => setView('raw')}>Raw text</button>
                  <button type="button" className="button button-outline" onClick={() => void copyResponse()}>
                    <Clipboard size={14} aria-hidden="true" /> Copy response
                  </button>
                </div>
                <label className="sr-only" htmlFor="runner-response-body">Response body</label>
                {view === 'formatted' && formatted !== null ?
                  <JsonEditor id="runner-response-body" value={formatted} placeholder="" /> :
                  <textarea className="inspector-input runner-text" id="runner-response-body" readOnly value={displayed} spellCheck={false} />}
                {copy && <p className="inspector-note" role="status">{copy}</p>}
              </>}
            </div>
          )}
    </section>
  )
}

export function ApiRunner({ history, setHistory, onDisable, hosted }: {
  history: HistoryEntry[]; setHistory: Dispatch<SetStateAction<HistoryEntry[]>>; onDisable: () => void; hosted: boolean
}) {
  const [direct, setDirect] = useState(true)
  const session = useAccountSession()
  const [usageRevision, refreshUsage] = useState(0)
  const [usageResult, setUsageResult] = useState<
    { session: typeof session; value: Awaited<ReturnType<typeof api.runnerUsage>> | 'ineligible' | 'unavailable' | 'signed-out' } | null
  >(null)
  const currentUsage = hosted && session?.kind === 'authenticated' && usageResult?.session === session
    ? usageResult.value
    : undefined
  const available = typeof currentUsage === 'object'
  const canSend = direct ? directRunnerEnabled : available && currentUsage.remaining > 0

  useEffect(() => {
    if (!hosted || session?.kind !== 'authenticated') return
    const controller = new AbortController()
    void api.runnerUsage(controller.signal).then((value) => {
      if (!controller.signal.aborted) setUsageResult({ session, value })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setUsageResult({
        session, value: error instanceof ApiError && error.status === 401 ? 'signed-out' :
          error instanceof ApiError && error.code === 'beta_ineligible' ? 'ineligible' : 'unavailable',
      })
    })
    return () => controller.abort()
  }, [hosted, session, usageRevision])
  const [responseFromBrowser, setResponseFromBrowser] = useState(false)
  const [draft, setDraft] = useState(() => createDraft())
  const [section, setSection] = useState<typeof sections[number]>('Query')
  const [validation, setValidation] = useState('')
  const [showExport, setShowExport] = useState(false)
  const [copy, setCopy] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null)
  const [response, setResponse] = useState<RunnerResponse | null>(null)
  const active = useRef<AbortController | null>(null)
  const rowId = useRef(0)

  useEffect(() => () => {
    active.current?.abort()
    active.current = null
  }, [])

  function edit(patch: Partial<Draft>) {
    setDraft((previous) => ({ ...previous, ...patch }))
    setValidation('')
    setCopy('')
    setShowExport(false)
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (active.current || !canSend) return
    let request
    try {
      request = compose(draft, direct)
      if (direct && new URL(request.url).origin === location.origin) {
        throw new Error('Choose an HTTP or HTTPS API on a different origin.')
      }
    } catch (error) {
      setValidation((error as Error).message)
      return
    }
    setValidation('')
    setBusy(true)
    setFeedback(null)
    setResponse(null)
    const controller = new AbortController()
    active.current = controller
    const timestamp = Date.now()
    const started = performance.now()
    let timedOut = false
    const deadline = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, direct ? 15000 : 32000)
    try {
      const result = await (direct ? executeDirect(request, controller.signal) : api.executeRunner(request, controller.signal))
      if (active.current !== controller) return
      controller.signal.throwIfAborted()
      setResponseFromBrowser(direct)
      setResponse(result)
      setHistory((entries) => addHistory(entries, request, timestamp, result.status, result.duration_ms))
    } catch (error) {
      if (active.current !== controller) return
      if (error instanceof ApiError && error.code === 'runner_disabled') {
        onDisable()
        return
      }
      const timeout = timedOut || (error instanceof ApiError && error.code === 'timeout')
      const cancelled = !timeout && controller.signal.aborted
      let text = 'Could not reach the API Runner. Check your connection and try again.'
      if (timeout) text = 'The request timed out.'
      else if (cancelled) text = 'Request cancelled.'
      else if (error instanceof ApiError || error instanceof InvalidResponse) text = error.message
      else if (direct && error instanceof Error) text = error.message
      setFeedback({ text, error: !cancelled })
      const duration = Math.round(performance.now() - started)
      setHistory((entries) => addHistory(entries, request, timestamp, timeout ? 'Timed out' : cancelled ? 'Cancelled' : 'Failed', duration))
    } finally {
      window.clearTimeout(deadline)
      if (active.current === controller) {
        active.current = null
        setBusy(false)
        if (!direct) refreshUsage((value) => value + 1)
      }
    }
  }

  async function exportCurl(includeSecrets: boolean) {
    let command: string
    try {
      command = curlCommand(compose(draft, direct), includeSecrets)
    } catch (error) {
      setValidation((error as Error).message)
      return
    }
    try {
      await navigator.clipboard.writeText(command)
      setCopy(includeSecrets ? 'Full cURL command copied.' : 'Redacted cURL command copied.')
    } catch {
      setCopy('Clipboard unavailable. Try again in a secure browser context.')
    }
  }

  const nextId = () => ++rowId.current
  return (
    <div className="runner-workspace">
      <p className="inspector-note runner-notice">{direct ?
        'Send HTTP requests directly from your browser. No signup required. Subject to browser CORS restrictions.' :
        'Requests, credentials, and responses pass through the Chromastone server. This beta reaches only approved public hosts.'} <a className="text-link" href="/privacy" target="_blank" rel="noopener noreferrer">Privacy and retention</a></p>
      <div className="runner-actions" role="group" aria-label="Execution mode">
        {directRunnerEnabled && <button type="button" className="button button-outline json-toggle" aria-pressed={direct}
          disabled={busy} onClick={() => setDirect(true)}>Browser Mode <span className="inspector-note">Free</span></button>}
        <button type="button" className="button button-outline json-toggle" aria-pressed={!direct} disabled={!available || busy}
          onClick={() => setDirect(false)}>Hosted Mode {!hosted && <span className="inspector-note">Coming Soon</span>}</button>
        {hosted && (session?.kind === 'anonymous' || currentUsage === 'signed-out') &&
          <a className="text-link" href="/api/auth/github/login">Continue with GitHub for Hosted Mode</a>}
        {hosted && (session?.kind === 'checking' || session?.kind === 'loading' ||
          (session?.kind === 'authenticated' && currentUsage === undefined)) &&
          <p className="inspector-note">Checking Hosted Mode access</p>}
        {currentUsage === 'ineligible' && <p className="inspector-note">This account is not eligible for Hosted Mode.</p>}
        {hosted && (session?.kind === 'unavailable' || session?.kind === 'disabled' || currentUsage === 'unavailable') &&
          <p className="inspector-note">Hosted Mode is temporarily unavailable.</p>}
        {available && <p className="inspector-note">
          {currentUsage.remaining === 0 ? 'Daily Hosted Mode quota exhausted.' :
            `${currentUsage.remaining} hosted requests remaining today.`}
          {' '}Resets <time dateTime={currentUsage.resetAt}>{new Date(currentUsage.resetAt).toUTCString()}</time>.
        </p>}
        {session?.kind === 'authenticated' && hosted && (currentUsage === 'unavailable' || (available && currentUsage.remaining === 0)) &&
          <button type="button" className="button button-outline" onClick={() => refreshUsage((value) => value + 1)}>Refresh usage</button>}
      </div>
      {direct && <details className="runner-response-headers">
        <summary>Browser request limits and CORS setup</summary>
        <p className="inspector-note">Use HTTPS when possible. Mixed-content and local-network rules may block HTTP or private destinations. Browsers control some request headers and only expose permitted response headers. Redirects stop before the next request, and their status and headers may be unavailable.</p>
        <p className="inspector-note">On an API you own, allow this site’s origin with Access-Control-Allow-Origin. For preflighted requests, handle OPTIONS and allow the requested method and headers. Use Access-Control-Expose-Headers for extra response headers. Export cURL when browser execution is unsuitable.</p>
      </details>}
      <div className="runner-grid">
        <section className="workspace-panel min-w-0" aria-labelledby="runner-request">
          <div className="panel-heading flex items-center justify-between gap-2 flex-wrap">
            <h2 id="runner-request">Request</h2>
            <button type="button" className="button button-outline" onClick={() => edit(createDraft(direct ? browserExampleURL : exampleURL))}>Load example</button>
          </div>
          <form className="inspector-panel-content runner-fields" onSubmit={(event) => void send(event)} noValidate autoComplete="off">
            <div className="runner-address">
              <div><label className="inspector-label" htmlFor="runner-method">Method</label>
                <select id="runner-method" className="inspector-input" value={draft.method} onChange={(event) => edit({ method: event.target.value as Draft['method'] })}>
                  {methods.map((method) => <option key={method}>{method}</option>)}
                </select>
              </div>
              <label><span className="inspector-label">Request URL</span>
                <input type="url" className="inspector-input" value={draft.url} placeholder={exampleURL} maxLength={4096}
                  spellCheck={false} onChange={(event) => edit({ url: event.target.value })} />
              </label>
            </div>
            <div className="runner-actions" role="group" aria-label="Request settings">
              {sections.map((name) => <button type="button" key={name} aria-pressed={section === name} aria-controls="runner-settings"
                className="button button-outline json-toggle" onClick={() => setSection(name)}>{name}</button>)}
            </div>
            <div id="runner-settings" className="runner-fields">
              {section === 'Query' && <Rows label="Parameter" rows={draft.query} onChange={(query) => edit({ query })} nextId={nextId} />}
              {section === 'Headers' && <Rows label="Header" rows={draft.headers} onChange={(headers) => edit({ headers })} nextId={nextId} />}
              {section === 'Auth' && <Authentication auth={draft.auth} onChange={(auth) => edit({ auth })} />}
              {section === 'Body' && <>
                <div><label className="inspector-label" htmlFor="runner-body-mode">Body mode</label>
                  <select id="runner-body-mode" className="inspector-input" value={draft.bodyMode} onChange={(event) => edit({ bodyMode: event.target.value as BodyMode })}>
                    {bodyModes.map((mode) => <option key={mode}>{mode}</option>)}
                  </select>
                </div>
                {draft.bodyMode === 'JSON' && <>
                  <div className="flex items-center justify-between gap-3">
                    <label className="inspector-label" htmlFor="runner-body">Request body</label>
                    <button type="button" className="button button-outline" onClick={() => {
                      const formatted = formatJSON(draft.body)
                      if (formatted.kind === 'output') edit({ body: formatted.text })
                      else if (formatted.kind === 'error') setValidation(formatted.message)
                    }}>Format JSON</button>
                  </div>
                  <JsonEditor id="runner-body" value={draft.body} onChange={(body) => edit({ body })} placeholder='{"message":"hello"}' />
                </>}
                {draft.bodyMode === 'Raw Text' && <label><span className="inspector-label">Request body</span>
                  <textarea className="inspector-input runner-text" value={draft.body} spellCheck={false} onChange={(event) => edit({ body: event.target.value })} />
                </label>}
                {draft.bodyMode === 'URL-encoded form' && <Rows label="Field" rows={draft.form} onChange={(form) => edit({ form })} nextId={nextId} />}
              </>}
            </div>
            <div className="runner-actions">
              <button type="submit" className="button button-primary" disabled={busy || !canSend}><Play size={15} aria-hidden="true" /> Send</button>
              <button type="button" className="button button-outline" disabled={!busy} onClick={() => active.current?.abort()}>Cancel</button>
              <button type="button" className="button button-outline" aria-expanded={showExport} aria-controls="runner-export"
                onClick={() => setShowExport((visible) => !visible)}>Export cURL</button>
            </div>
            <div id="runner-export" hidden={!showExport}>
              <p className="inspector-note mb-2">For Bash or another POSIX shell. Redacted export includes the method and origin. A full export may copy credentials, the URL path and query, headers, and body to your clipboard.</p>
              <div className="runner-actions">
                <button type="button" className="button button-outline" onClick={() => void exportCurl(false)}>Copy redacted command</button>
                <button type="button" className="button button-outline" onClick={() => void exportCurl(true)}>Confirm and copy full command</button>
              </div>
            </div>
            {validation && <p className="json-error" role="alert">{validation}</p>}
            {copy && <p className="inspector-note" role="status">{copy}</p>}
          </form>
        </section>
        <ResponseInspector key={response ? 'result' : 'pending'} response={response} busy={busy} feedback={feedback} browser={responseFromBrowser} />
      </div>
      <section className="workspace-panel" aria-labelledby="runner-history">
        <div className="panel-heading flex items-center justify-between gap-2 flex-wrap">
          <h2 id="runner-history">Session history</h2>
          <button type="button" className="button button-outline" disabled={history.length === 0} onClick={() => setHistory([])}>
            <Trash2 size={14} aria-hidden="true" /> Clear history
          </button>
        </div>
        <div className="inspector-panel-content">
          {history.length === 0 ? <p className="inspector-note">Requests in this workspace session will appear here.</p> :
            <ul className="runner-history" aria-label="Recent requests">
              {history.map((entry, index) => <li key={`${entry.time}-${index}`}>
                <strong>{entry.method}</strong><span>{entry.destination}</span><span>{entry.status}</span>
                <span>{entry.duration} ms</span><time dateTime={new Date(entry.time).toISOString()}>{new Date(entry.time).toLocaleTimeString()}</time>
              </li>)}
            </ul>}
        </div>
      </section>
    </div>
  )
}
