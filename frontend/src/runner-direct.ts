import type { RunnerRequest, RunnerResponse } from './runner'

export function executeDirect(request: RunnerRequest, signal: AbortSignal): Promise<RunnerResponse> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./runner-direct.worker.ts', import.meta.url), { type: 'module' })
    function finish() {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    function abort() { finish(); reject(signal.reason) }
    function fail() {
      finish()
      reject(new Error('Your browser could not complete or read this request. Check that the API allows this origin and any preflight, and check the URL, redirects, and network connection. The request may have reached the destination.'))
    }
    worker.onmessage = ({ data }: MessageEvent<RunnerResponse | null>) => {
      if (!data) { fail(); return }
      finish()
      resolve(data)
    }
    worker.onerror = fail
    worker.onmessageerror = fail
    signal.addEventListener('abort', abort, { once: true })
    try { worker.postMessage(request) } catch { fail() }
  })
}
