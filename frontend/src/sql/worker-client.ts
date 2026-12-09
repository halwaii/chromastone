import type { Command, Job, Reply } from './protocol'
import { sqlLimits } from './protocol'

export class WorkerDeadline extends Error {}

export class SqlWorkerClient {
  readonly worker: Worker
  #next = 0
  #pending: { id: number; timer: number; resolve: (reply: Reply) => void; reject: (error: Error) => void } | null = null

  constructor(worker: Worker) {
    this.worker = worker
    worker.onmessage = (event: MessageEvent<Reply>) => {
      if (!this.#pending || event.data.id !== this.#pending.id) return
      const pending = this.#pending
      this.#clear()
      pending.resolve(event.data)
    }
    worker.onerror = () => this.#abort(new Error('The SQLite worker stopped unexpectedly.'))
    worker.onmessageerror = () => this.#abort(new Error('The SQLite worker could not transfer its result.'))
  }

  send(command: Command): Promise<Reply> {
    if (this.#pending) return Promise.reject(new Error('SQLite is already processing an operation.'))
    const id = ++this.#next
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => this.#abort(new WorkerDeadline('SQLite reached the time limit.')),
        command.kind === 'init' ? 15000 : sqlLimits.executionMs)
      this.#pending = { id, timer, resolve, reject }
      try { this.worker.postMessage({ id, command } satisfies Job) } catch {
        this.#abort(new Error('Could not send the operation to the SQLite worker.'))
      }
    })
  }

  close() { this.#abort(new Error('SQLite worker closed.')) }

  #clear() {
    window.clearTimeout(this.#pending?.timer)
    this.#pending = null
  }

  #abort(error: Error) {
    const pending = this.#pending
    this.#clear()
    this.worker.terminate()
    pending?.reject(error)
  }
}
