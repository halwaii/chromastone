import { Copy, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from './api'
import type { RequestDetail } from './api'
import { displayBody, inspectionError, prettyJSON } from './inspection'
import type { EndpointSession } from './inspection'

const views = ['Body', 'Headers', 'Query'] as const
type View = typeof views[number]

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: RequestDetail }

function DataFields({ values, empty }: { values: Record<string, string[]>; empty: string }) {
  const entries = Object.entries(values)
  if (!entries.length) return <p className="inspector-note">{empty}</p>

  return (
    <dl className="request-fields">
      {entries.map(([key, items]) => (
        <div key={key}>
          <dt>{key || '(empty name)'}</dt>
          <dd>{items.length ? items.map((item, index) => <div key={index}>{item || '(empty value)'}</div>) : '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

export function RequestDetails({ session, requestId, onClose }: {
  session: EndpointSession
  requestId: string
  onClose: () => void
}) {
  const { endpoint: { id }, token } = session
  const [state, setState] = useState<DetailState>({ status: 'loading' })
  const [view, setView] = useState<View>('Body')
  const [showRaw, setShowRaw] = useState(false)
  const [copyFeedback, setCopyFeedback] = useState('')
  const [attempt, setAttempt] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => heading.current?.focus(), [])

  useEffect(() => {
    const controller = new AbortController()
    void api.getRequest(id, requestId, token, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      .then((detail) => {
        if (!controller.signal.aborted) setState({ status: 'ready', detail })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const message = error instanceof ApiError && error.code === 'request_not_found'
            ? 'This request is no longer in retained history.'
            : inspectionError(error, 'Request details could not be loaded.')
          setState({ status: 'error', message })
        }
      })
    return () => controller.abort()
  }, [id, requestId, token, attempt])

  const body = useMemo(() => state.status === 'ready' && view === 'Body'
    ? displayBody(state.detail.raw_body)
    : null, [state, view])
  const formatted = useMemo(() => body?.format === 'UTF-8' ? prettyJSON(body.text) : null, [body])

  async function copyBody(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopyFeedback('Raw body copied.')
    } catch {
      setShowRaw(true)
      setCopyFeedback('Clipboard unavailable. Select the raw body to copy it manually.')
    }
  }

  return (
    <section className="workspace-panel request-detail" aria-labelledby="request-detail-title">
      <div className="panel-heading flex items-center justify-between gap-3">
        <h3 id="request-detail-title" ref={heading} tabIndex={-1}>Request details</h3>
        <button type="button" className="icon-button" aria-label="Close request details" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="inspector-panel-content">
        {state.status === 'loading' && <p className="inspector-note" role="status">Loading request details…</p>}
        {state.status === 'error' && (
          <div className="inspector-message">
            <p role="alert">{state.message}</p>
            <button type="button" className="button button-outline" onClick={() => {
              setState({ status: 'loading' })
              setAttempt((previous) => previous + 1)
            }}>Retry details</button>
          </div>
        )}
        {state.status === 'ready' && (
          <>
            <p className="detail-identity">
              <span className="method-label">{state.detail.method}</span>
              <code>{state.detail.id}</code>
            </p>
            <div className="detail-views" role="group" aria-label="Captured request data">
              {views.map((option) => (
                <button key={option} type="button" className="detail-view" aria-pressed={view === option} onClick={() => setView(option)}>
                  {option}
                </button>
              ))}
            </div>
            {body && (body.text ? (
              <div>
                <div className="body-format flex flex-wrap items-center justify-between gap-2">
                  <p className="inspector-note">{formatted !== null && !showRaw ? 'Formatted JSON' : body.format}</p>
                  <div className="flex flex-wrap gap-2">
                    {formatted !== null && (
                      <button type="button" className="button button-outline" onClick={() => setShowRaw((previous) => !previous)}>
                        {showRaw ? 'Show formatted' : 'Show raw'}
                      </button>
                    )}
                    <button type="button" className="button button-outline" onClick={() => void copyBody(body.text)}>
                      <Copy size={15} aria-hidden="true" /> Copy body
                    </button>
                  </div>
                </div>
                <pre className="request-body" aria-label="Captured body">{showRaw ? body.text : (formatted ?? body.text)}</pre>
                {copyFeedback && <p className="inspector-note" role="status">{copyFeedback}</p>}
              </div>
            ) : <p className="inspector-note">No request body.</p>)}
            {view === 'Headers' && <DataFields values={state.detail.headers} empty="No captured headers." />}
            {view === 'Query' && <DataFields values={state.detail.query} empty="No query parameters." />}
          </>
        )}
      </div>
    </section>
  )
}
