import initialize from '@sqlite.org/sqlite-wasm'
import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm'
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url'
import { SqlEngine, sqlError } from './sql/engine'
import { sqlLimits } from './sql/protocol'
import type { Job, Reply } from './sql/protocol'

// The pinned module accepts Emscripten settings, although its declarations expose a no-arg initializer.
const initWasm = initialize as (settings: { locateFile: () => string; wasmMemory: WebAssembly.Memory }) => Promise<Sqlite3Static>
let engine: SqlEngine | undefined
let busy = false

async function respond({ id, command }: Job): Promise<Reply> {
  if (command.kind === 'init') {
    if (!engine) {
      // Disable the package's optional persistent VFSes before bootstrap.
      Object.assign(globalThis, { sqlite3ApiConfig: { disable: { vfs: {
        kvvfs: true, opfs: true, 'opfs-vfs': true, 'opfs-sahpool': true, 'opfs-wl': true,
      } } } })
      const wasmMemory = new WebAssembly.Memory({ initial: 128, maximum: sqlLimits.wasmMemory / 65536 })
      const sqlite = await initWasm({ locateFile: () => new URL(wasmUrl, self.location.href).href, wasmMemory })
      engine = new SqlEngine(sqlite)
    }
    return { id, kind: 'ready', dirty: false, schema: engine.replace('sample') }
  }
  if (!engine) throw new Error('SQLite is still initializing.')
  const result = { id, dirty: engine.dirty }
  switch (command.kind) {
    case 'sample':
    case 'empty':
      return { id, kind: 'ready', dirty: false, schema: engine.replace(command.kind) }
    case 'schema':
      return { ...result, kind: 'schema', schema: engine.schema() }
    case 'import-db':
      if (command.file.size > sqlLimits.databaseBytes) throw new Error('SQLite files can be up to 10 MiB.')
      return { id, kind: 'ready', dirty: false, schema: engine.replace('empty', await command.file.arrayBuffer()) }
    case 'import-csv': {
      if (command.file.size > sqlLimits.csvBytes) throw new Error('CSV files can be up to 5 MiB.')
      const imported = engine.importCsv(command.name, await command.file.arrayBuffer())
      return { id, kind: 'import-csv', dirty: true, name: command.name, ...imported }
    }
    case 'query': {
      const batch = engine.execute(command.sql)
      let schema
      if (engine.schemaChanged) {
        // Preserve statement outcomes if an imported schema is too complex to describe.
        try { schema = engine.schema() } catch { schema = { relations: [], incomplete: true } }
      }
      return { id, kind: 'query', dirty: engine.dirty, batch, schema }
    }
    case 'preview':
      return { ...result, kind: 'preview', name: command.name, grid: engine.preview(command.name) }
    case 'export':
      return { ...result, kind: 'export', bytes: engine.exportDatabase() }
  }
}

self.addEventListener('message', (event: MessageEvent<Job>) => {
  const { id } = event.data
  if (busy) {
    self.postMessage({ id, kind: 'error', dirty: engine?.dirty ?? false, message: 'SQLite is already processing an operation.' } satisfies Reply)
    return
  }
  busy = true
  void respond(event.data).then((reply) => {
    if (reply.kind === 'export') self.postMessage(reply, { transfer: [reply.bytes] })
    else self.postMessage(reply)
  }).catch((error) => {
    self.postMessage({ id, kind: 'error', dirty: engine?.dirty ?? false, message: sqlError(error) } satisfies Reply)
  }).finally(() => { busy = false })
})
