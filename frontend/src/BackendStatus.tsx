import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from './api'

type Status = 'checking' | 'connected' | 'unavailable'

const statusLabel: Record<Status, string> = {
  checking: 'Checking connection',
  connected: 'Backend connected',
  unavailable: 'Backend unavailable',
}

export function BackendStatus() {
  const [status, setStatus] = useState<Status>('checking')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      setStatus('unavailable')
      controller.abort()
    }, 5000)

    void api.health(controller.signal)
      .then(() => {
        if (!controller.signal.aborted) setStatus('connected')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('unavailable')
      })
      .finally(() => window.clearTimeout(timeout))

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt])

  return (
    <div className="backend-status">
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2" role="status">
          <span className={`status-dot status-${status}`} aria-hidden="true" />
          {statusLabel[status]}
        </p>
        <button
          type="button"
          className="icon-button"
          aria-label="Check backend connection"
          title="Check backend connection"
          disabled={status === 'checking'}
          onClick={() => {
            setStatus('checking')
            setAttempt((previous) => previous + 1)
          }}
        >
          <RefreshCw size={15} aria-hidden="true" />
        </button>
      </div>
      {status === 'unavailable' && <p className="status-help">Start the Go server and retry.</p>}
    </div>
  )
}
