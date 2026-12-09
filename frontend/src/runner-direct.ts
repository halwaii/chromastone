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
    function fail() { finish(); reject(new Error('The browser could not read the API response. Check HTTPS, CORS, redirects, and connectivity.')) }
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
