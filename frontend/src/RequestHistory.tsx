import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
import { useRef, useState } from 'react'
import { endpointProblemText } from './inspection'
import type { EndpointSession } from './inspection'
import { RequestDetails } from './RequestDetails'
import { useLiveHistory } from './useLiveHistory'

const pageSize = 10
const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
})
const connectionLabels = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  stopped: 'Disconnected',
}

export function RequestHistory({ session }: { session: EndpointSession }) {
  const { requests, status, historyError, problem, reconnect } = useLiveHistory(session)
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const historyHeading = useRef<HTMLHeadingElement>(null)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const count = requests?.length ?? 0
  const lastPage = Math.max(0, Math.ceil(count / pageSize) - 1)
  const visiblePage = Math.min(page, lastPage)
  const offset = visiblePage * pageSize

  return (
    <div className={`inspector-history ${selected && !problem ? 'inspector-history-split' : ''}`}>
      <section className="workspace-panel min-w-0" aria-labelledby="request-history-title">
        <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
          <h2 id="request-history-title" ref={historyHeading} tabIndex={-1}>Request history</h2>
          <span className={`stream-status stream-${status}`} role="status">
            <span aria-hidden="true" />{connectionLabels[status]}
          </span>
        </div>
        {problem ? (
          <div className="inspector-panel-content inspector-message">
            <p role="alert">{endpointProblemText[problem]}</p>
            <p className="inspector-note">Create an endpoint or connect another endpoint to continue.</p>
          </div>
        ) : (
          <>
            {(status === 'reconnecting' || historyError) && (
              <div className="history-notice flex flex-wrap items-center justify-between gap-3">
                {historyError ? <p role="alert">{historyError}</p> : <p>Live updates are reconnecting.</p>}
                <button type="button" className="button button-outline" onClick={reconnect}>Retry connection</button>
              </div>
            )}
            {!requests && !historyError && (
              <p className="inspector-panel-content inspector-note" role="status">Loading request history…</p>
            )}
            {requests && !count && (
              <div className="empty-state inspector-empty">
                <span className="tool-icon" aria-hidden="true"><Inbox size={20} /></span>
                <h3>No captured requests</h3>
                <p>Send a request to the webhook URL to see it here.</p>
              </div>
            )}
            {requests && count > 0 && (
              <>
                <ul className="request-list" aria-label="Captured requests">
                  {requests.slice(offset, offset + pageSize).map((request) => (
                    <li key={request.id}>
                      <button
                        type="button"
                        className="request-row"
                        aria-label={`Inspect request ${request.id}`}
                        aria-pressed={selected === request.id}
                        onClick={(event) => {
                          selectedRow.current = event.currentTarget
                          setSelected(request.id)
                        }}
                      >
                        <span className="method-label">{request.method}</span>
                        <time dateTime={request.received_at}>{dateFormatter.format(new Date(request.received_at))}</time>
                        <span className="request-size">{request.body_size_bytes} B</span>
                        <ChevronRight className="request-arrow" size={16} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="history-pagination flex flex-wrap items-center justify-between gap-3" aria-label="History pagination">
                  <p className="inspector-note">{offset + 1}–{Math.min(offset + pageSize, count)} of {count}</p>
                  <div className="flex items-center gap-2">
                    <button type="button" className="icon-button" aria-label="Previous page" disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>
                      <ChevronLeft size={17} aria-hidden="true" />
                    </button>
                    <button type="button" className="icon-button" aria-label="Next page" disabled={visiblePage === lastPage} onClick={() => setPage(visiblePage + 1)}>
                      <ChevronRight size={17} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </section>
      {selected && !problem && (
        <RequestDetails key={selected} session={session} requestId={selected} onClose={() => {
          setSelected(null)
          if (selectedRow.current?.isConnected) selectedRow.current.focus()
          else historyHeading.current?.focus()
        }} />
      )}
    </div>
  )
}
