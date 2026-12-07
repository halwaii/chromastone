import { useEffect, useState } from 'react'
import { api, ApiError, historyLimit } from './api'
import type { RequestSummary } from './api'
import { endpointProblem, inspectionError, mergeRequests } from './inspection'
import type { EndpointProblem, EndpointSession } from './inspection'
import { readRequestEvents } from './request-events'

const apiTimeout = 8000
const streamIdleTimeout = 45000

type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'stopped'

function pause(signal: AbortSignal, delay: number) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = window.setTimeout(finish, delay)
    function finish() {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    signal.addEventListener('abort', finish, { once: true })
  })
}

export function useLiveHistory({ endpoint, token }: EndpointSession) {
  const [requests, setRequests] = useState<RequestSummary[] | null>(null)
  const [status, setStatus] = useState<StreamStatus>('connecting')
  const [problem, setProblem] = useState<EndpointProblem | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { id, expires_at: expiresAt } = endpoint

  useEffect(() => {
    const session = new AbortController()
    const { signal } = session
    const expires = Date.parse(expiresAt)

    function stop(nextProblem: EndpointProblem) {
      setProblem(nextProblem)
      setStatus('stopped')
      session.abort()
    }

    // The Go registry sets a 24-hour TTL. Reschedule if the clock was adjusted.
    let expiryTimer: number
    function scheduleExpiry() {
      expiryTimer = window.setTimeout(() => {
        if (Date.now() < expires) scheduleExpiry()
        else stop('expired')
      }, Math.min(Math.max(0, expires - Date.now()), 24 * 60 * 60 * 1000))
    }
    scheduleExpiry()

    async function synchronize(takeBuffered: () => RequestSummary[] = () => []) {
      try {
        const page = await api.listRequests(id, token, { limit: historyLimit }, AbortSignal.any([signal, AbortSignal.timeout(apiTimeout)]))
        if (signal.aborted) return
        setRequests(mergeRequests(takeBuffered(), page.requests))
        setHistoryError(null)
      } catch (error) {
        if (signal.aborted) return
        const failure = endpointProblem(error)
        if (failure) {
          stop(failure)
          return
        }
        const buffered = takeBuffered()
        if (buffered.length) setRequests((previous) => mergeRequests(buffered, previous ?? []))
        setHistoryError(inspectionError(error, 'Request history could not be loaded.'))
      }
    }

    async function listen() {
      let retry = 1000
      while (!signal.aborted) {
        const connection = new AbortController()
        const connectionSignal = AbortSignal.any([signal, connection.signal])
        let timer = window.setTimeout(() => connection.abort(), apiTimeout)
        const resetWatchdog = () => {
          window.clearTimeout(timer)
          timer = window.setTimeout(() => connection.abort(), streamIdleTimeout)
        }
        let started: number | null = null
        let retryAfter = 0
        let snapshot: Promise<void> | undefined

        try {
          const stream = await api.openEvents(id, token, connectionSignal)
          if (signal.aborted) return
          started = Date.now()
          resetWatchdog()
          setStatus('live')
          let buffered: RequestSummary[] | null = []
          snapshot = synchronize(() => {
            const pending = buffered ?? []
            buffered = null
            return pending
          })
          await readRequestEvents(stream, (summary) => {
            if (signal.aborted) return
            if (buffered) buffered = mergeRequests([summary], buffered)
            else setRequests((previous) => mergeRequests([summary], previous ?? []))
          }, resetWatchdog)
        } catch (error) {
          if (signal.aborted) return
          const failure = endpointProblem(error)
          if (failure) {
            stop(failure)
            return
          }
          if (error instanceof ApiError) retryAfter = error.retryAfterMs
        } finally {
          window.clearTimeout(timer)
          connection.abort()
        }

        if (signal.aborted) return
        setStatus('reconnecting')
        // History is still usable when all SSE slots are occupied.
        if (snapshot) await snapshot
        else await synchronize()
        if (started !== null && Date.now() - started >= 15000) retry = 1000
        await pause(signal, Math.min(24 * 60 * 60 * 1000, Math.max(retry, retryAfter)))
        retry = Math.min(retry * 2, 15000)
      }
    }

    void listen()
    return () => {
      window.clearTimeout(expiryTimer)
      session.abort()
    }
  }, [id, token, expiresAt, attempt])

  return {
    requests, status, historyError, problem,
    reconnect() {
      setProblem(null)
      setHistoryError(null)
      setStatus('connecting')
      setAttempt((previous) => previous + 1)
    },
  }
}
