import { Copy, Eye, EyeOff, Link2, Plus, Webhook } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Dispatch, FormEvent, SetStateAction } from 'react'
import { api, isEndpointId, isManagementToken } from './api'
import { fullWebhookURL, inspectionError } from './inspection'
import type { EndpointSession } from './inspection'
import { RequestHistory } from './RequestHistory'

export interface InspectorSessions {
  entries: EndpointSession[]
  activeId: string | null
}

function WebhookURL({ session }: { session: EndpointSession }) {
  const url = fullWebhookURL(session.endpoint, window.location.origin)
  const input = useRef<HTMLInputElement>(null)
  const [feedback, setFeedback] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('Webhook URL copied.')
    } catch {
      input.current?.focus()
      input.current?.select()
      setFeedback('URL selected. Copy it manually.')
    }
  }

  return (
    <div>
      <label htmlFor="webhook-url" className="inspector-label">Webhook URL</label>
      <div className="webhook-url">
        <input id="webhook-url" ref={input} readOnly value={url} className="inspector-input" />
        <button type="button" className="button button-outline" onClick={() => void copy()}>
          <Copy size={15} aria-hidden="true" /> Copy URL
        </button>
      </div>
      <p className="inspector-note" role="status">{feedback}</p>
      <details className="webhook-example">
        <summary>Send an example request</summary>
        <p className="inspector-note">Run this in a macOS, Linux, or Git Bash terminal. Then open the new POST in Request history.</p>
        <pre><code>{`curl -H 'Content-Type: application/json' --data '{"event":"demo","message":"Hello Chromastone"}' '${url}'`}</code></pre>
      </details>
    </div>
  )
}

function ManagementToken({ token }: { token: string }) {
  const [visible, setVisible] = useState(false)
  const [feedback, setFeedback] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(token)
      setFeedback('Management token copied.')
    } catch {
      setFeedback('Clipboard unavailable. Reveal the token to copy it manually.')
    }
  }

  return (
    <div>
      <p className="inspector-label" id="active-token-label">Management token</p>
      <div className="webhook-url">
        <output className="inspector-input token-display" id="active-token" aria-labelledby="active-token-label">
          {visible ? token : <><span aria-hidden="true">••••••••••••••••</span><span className="sr-only">Hidden</span></>}
        </output>
        <button type="button" className="button button-outline" aria-controls="active-token" aria-expanded={visible}
          onClick={() => {
            setVisible((previous) => !previous)
            setFeedback('')
          }}>
          {visible ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
          {visible ? 'Hide token' : 'Reveal token'}
        </button>
        <button type="button" className="button button-outline" onClick={() => void copy()}>
          <Copy size={15} aria-hidden="true" /> Copy token
        </button>
      </div>
      <p className="inspector-note">Save the endpoint ID and token securely to use Connect existing. This workspace keeps the token in memory until you reload or leave the workspace. The server stores only its hash. If you lose your copy, create a new endpoint.</p>
      {feedback && <p className="inspector-note" role="status">{feedback}</p>}
    </div>
  )
}

export function WebhookInspector({ sessions, setSessions }: {
  sessions: InspectorSessions
  setSessions: Dispatch<SetStateAction<InspectorSessions>>
}) {
  const active = sessions.entries.find((entry) => entry.endpoint.id === sessions.activeId)
  const [operation, setOperation] = useState<'create' | 'connect' | 'refresh' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showConnect, setShowConnect] = useState(false)
  const [endpointInput, setEndpointInput] = useState('')
  const [tokenInput, setTokenInput] = useState('')
  const inFlight = useRef<AbortController | null>(null)

  useEffect(() => () => inFlight.current?.abort(), [])

  function put(session: EndpointSession) {
    setSessions((previous) => {
      const id = session.endpoint.id
      return { entries: [session, ...previous.entries.filter((item) => item.endpoint.id !== id)], activeId: id }
    })
  }

  async function manage(kind: NonNullable<typeof operation>, load: (signal: AbortSignal) => Promise<EndpointSession>, success: string) {
    if (inFlight.current) return
    const controller = new AbortController()
    inFlight.current = controller
    setOperation(kind)
    setError('')
    setNotice('')
    try {
      const session = await load(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      if (controller.signal.aborted) return
      put(session)
      setNotice(success)
      if (kind === 'connect') {
        setShowConnect(false)
        setEndpointInput('')
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(inspectionError(failure, 'The endpoint action failed. Try again.'))
    } finally {
      inFlight.current = null
      if (!controller.signal.aborted) setOperation(null)
    }
  }

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const id = endpointInput.trim()
    const token = tokenInput.trim()
    if (!isEndpointId(id) || !isManagementToken(token)) {
      setError('Enter a valid endpoint ID and management token.')
      return
    }
    setTokenInput('')
    void manage('connect', async (signal) => ({ endpoint: await api.getEndpoint(id, token, signal), token }), 'Endpoint connected.')
  }

  function forget(id: string) {
    setError('')
    setNotice('Endpoint removed from this workspace.')
    setSessions((previous) => {
      const entries = previous.entries.filter((entry) => entry.endpoint.id !== id)
      return { entries, activeId: entries[0]?.endpoint.id ?? null }
    })
  }

  return (
    <div className="inspector-stack">
      <section className="workspace-panel" aria-labelledby="endpoints-title">
        <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
          <h2 id="endpoints-title">Endpoints</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="button button-outline" aria-expanded={showConnect} onClick={() => {
              setShowConnect((shown) => !shown)
              setTokenInput('')
              setError('')
            }} disabled={operation !== null}>
              <Link2 size={16} aria-hidden="true" /> Connect existing
            </button>
            <button type="button" className="button button-primary" aria-describedby="capture-notice" disabled={operation !== null} onClick={() => {
              void manage('create', async (signal) => {
                const result = await api.createEndpoint(signal)
                return { endpoint: result.endpoint, token: result.management_token }
              }, 'Endpoint created.')
            }}>
              <Plus size={16} aria-hidden="true" /> {operation === 'create' ? 'Creating…' : 'Create endpoint'}
            </button>
          </div>
        </div>
        <div className="inspector-panel-content webhook-notice">
          <p id="capture-notice">Anyone with the webhook URL can send requests. Captured headers, query parameters, and bodies may contain sensitive information. Use synthetic data and avoid credentials or production secrets. Endpoints expire after 24 hours. Bounded history may be evicted earlier. A server restart or redeploy can remove endpoints and history.</p>
          <a className="text-link" href="/privacy" target="_blank" rel="noopener noreferrer">Privacy and retention <span className="sr-only">(opens in a new tab)</span></a>
        </div>
        {showConnect && (
          <form className="inspector-panel-content endpoint-form" method="post" autoComplete="off" onSubmit={connect}>
            <div>
              <label htmlFor="endpoint-id" className="inspector-label">Endpoint ID</label>
              <input id="endpoint-id" className="inspector-input" autoComplete="off" spellCheck={false} value={endpointInput}
                onChange={(event) => setEndpointInput(event.target.value)} required />
            </div>
            <div>
              <label htmlFor="management-token" className="inspector-label">Management token</label>
              <input id="management-token" className="inspector-input" type="password" autoComplete="off" spellCheck={false} value={tokenInput}
                onChange={(event) => setTokenInput(event.target.value)} required />
            </div>
            <button className="button button-outline" type="submit" disabled={operation !== null}>
              {operation === 'connect' ? 'Connecting…' : 'Connect endpoint'}
            </button>
          </form>
        )}
        {(error || notice) && (
          <div className="inspector-panel-content endpoint-feedback">
            {error ? <p role="alert">{error}</p> : <p role="status">{notice}</p>}
          </div>
        )}
        {active ? (
          <div className="inspector-panel-content endpoint-controls">
            <div>
              <label htmlFor="active-endpoint" className="inspector-label">Active endpoint</label>
              <div className="endpoint-select">
                <select id="active-endpoint" className="inspector-input" value={active.endpoint.id} disabled={operation !== null}
                  onChange={(event) => {
                    const activeId = event.target.value
                    setError('')
                    setNotice('')
                    setSessions((previous) => ({ ...previous, activeId }))
                  }}>
                  {sessions.entries.map(({ endpoint }) => <option key={endpoint.id} value={endpoint.id}>{endpoint.id}</option>)}
                </select>
                <button className="button button-outline" type="button" disabled={operation !== null} onClick={() => {
                  void manage('refresh', async (signal) => ({
                    ...active, endpoint: await api.getEndpoint(active.endpoint.id, active.token, signal),
                  }), 'Endpoint verified.')
                }}>{operation === 'refresh' ? 'Checking…' : 'Check endpoint'}</button>
                <button className="button button-outline" type="button" disabled={operation !== null} onClick={() => forget(active.endpoint.id)}>
                  Forget locally
                </button>
              </div>
              <p className="inspector-note">Forget locally removes the connection from this workspace. The server endpoint stays active.</p>
            </div>
            <WebhookURL key={`url:${active.endpoint.id}`} session={active} />
            <ManagementToken key={`token:${active.endpoint.id}`} token={active.token} />
            <p className="inspector-note">
              Scheduled expiry <time dateTime={active.endpoint.expires_at}>{new Date(active.endpoint.expires_at).toLocaleString()}</time>.
              Captures can contain secrets. History is kept in memory and is cleared on eviction, expiry, or restart.
            </p>
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-icon tool-icon tool-icon-accent"><Webhook size={25} aria-hidden="true" /></span>
            <h3>No endpoints connected</h3>
            <p>Create a webhook endpoint or connect one using its management token.</p>
          </div>
        )}
      </section>
      {active && <RequestHistory key={`${active.endpoint.id}:${active.endpoint.created_at}`} session={active} />}
    </div>
  )
}
