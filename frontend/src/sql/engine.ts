import type { Database, Sqlite3Static, WasmPointer } from '@sqlite.org/sqlite-wasm'
import { csvColumnNames, readCsv } from './csv.ts'
import { byteLength, quoteIdentifier, sqlLimits } from './protocol.ts'
import type { Batch, Cell, Grid, Relation, Schema, StatementResult } from './protocol.ts'
import { sampleSql } from './sample.ts'

const utf8 = new TextDecoder('utf-8', { fatal: true })
const header = new TextEncoder().encode('SQLite format 3\0')
const timeoutMessage = 'Execution reached the five-second limit.'
const schemaBytes = 128 * 1024

export function sqlError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 400) : 'SQLite could not complete the operation.'
}

function validateDatabase(bytes: ArrayBuffer) {
  if (bytes.byteLength > sqlLimits.databaseBytes) throw new Error('SQLite files can be up to 10 MiB.')
  const data = new Uint8Array(bytes)
  if (data.length < 100 || !header.every((value, index) => data[index] === value)) {
    throw new Error('Choose a valid SQLite database file.')
  }
  const encoded = (data[16] << 8) | data[17]
  const pageSize = encoded === 1 ? 65536 : encoded
  if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0 || data.length % pageSize !== 0) {
    throw new Error('The SQLite file has an invalid page layout.')
  }
  if (data[18] !== 1 || data[19] !== 1) {
    throw new Error('Import a standalone SQLite file in rollback-journal format. WAL files need a checkpoint and conversion first.')
  }
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
  }
  return btoa(binary)
}

class ResultBudget {
  rows: number
  // Reserve room for refreshed schema and per-statement metadata.
  bytes = sqlLimits.resultBytes - schemaBytes - 16 * 1024

  constructor(rows: number) { this.rows = rows }

  charge(value: unknown): boolean {
    const length = byteLength(JSON.stringify(value)) + 2
    if (length > this.bytes) return false
    this.bytes -= length
    return true
  }
}

export class SqlEngine {
  readonly sqlite: Sqlite3Static
  #db: Database | null = null
  #deadline = Infinity
  #pragma = false
  #tracked: { dml: boolean; ddl: boolean } | null = null
  dirty = false
  schemaChanged = false

  constructor(sqlite: Sqlite3Static) { this.sqlite = sqlite }

  get db(): Database {
    if (!this.#db) throw new Error('Initialize SQLite first.')
    return this.#db
  }

  close() {
    this.#db?.close()
    this.#db = null
  }

  replace(kind: 'sample' | 'empty', bytes?: ArrayBuffer): Schema {
    return this.#bounded(() => {
      if (bytes) validateDatabase(bytes)
      const db = new this.sqlite.oo1.DB(':memory:', 'c')
      try {
        this.#configure(db)
        if (bytes) {
          const { capi: c, wasm } = this.sqlite
          const pointer = wasm.allocFromTypedArray(bytes)
          // FREEONCLOSE transfers ownership to SQLite, including on a deserialize error.
          db.checkRc(c.sqlite3_deserialize(db, 'main', pointer, bytes.byteLength, bytes.byteLength,
            c.SQLITE_DESERIALIZE_FREEONCLOSE | c.SQLITE_DESERIALIZE_RESIZEABLE))
        } else {
          // Materialize a single valid SQLite page even when no tables are created.
          db.exec('PRAGMA user_version = 0')
        }
        const pageSize = Number(db.selectValue('PRAGMA main.page_size'))
        const maxPages = Math.floor(sqlLimits.databaseBytes / pageSize)
        const pageLimit = Number(db.selectValue(`PRAGMA main.max_page_count = ${maxPages}`))
        if (pageLimit !== maxPages) throw new Error('The SQLite database exceeds the database size limit.')
        this.#attachAuthorizer(db)
        if (bytes && this.#withPragma(() => db.selectValue('PRAGMA main.quick_check(1)')) !== 'ok') {
          throw new Error('The SQLite database failed its integrity check.')
        }
        if (kind === 'sample') db.exec(sampleSql)
        const schema = this.#describe(db)
        this.#db?.close()
        this.#db = db
        this.dirty = false
        return schema
      } catch (error) {
        db.close()
        throw error
      }
    })
  }

  schema(): Schema {
    return this.#bounded(() => this.#describe(this.db))
  }

  execute(sql: string): Batch {
    this.schemaChanged = false
    if (!sql.trim() || sql.includes('\0') || byteLength(sql) > sqlLimits.queryBytes) {
      throw new Error('Enter SQL text up to 64 KiB without null bytes.')
    }
    return this.#bounded(() => this.#run(sql, new ResultBudget(sqlLimits.resultRows), true))
  }

  preview(name: string): Grid {
    if (byteLength(name) > 256) throw new Error('The table or view name exceeds the preview limit.')
    return this.#bounded(() => {
      const batch = this.#run(`SELECT * FROM main.${quoteIdentifier(name)} LIMIT ${sqlLimits.previewRows + 1}`,
        new ResultBudget(sqlLimits.previewRows), false)
      const statement = batch.statements[0]
      if (!statement?.grid) throw new Error(statement?.error ?? 'Could not preview the table or view.')
      return statement.grid
    })
  }

  importCsv(name: string, bytes: ArrayBuffer): { rows: number; schema: Schema } {
    if (!name.trim() || byteLength(name) > 128) throw new Error('Enter a table name up to 128 UTF-8 bytes.')
    if (bytes.byteLength > sqlLimits.csvBytes) throw new Error('CSV files can be up to 5 MiB.')
    return this.#bounded(() => {
      let text: string
      try { text = utf8.decode(bytes) } catch { throw new Error('Choose a UTF-8 CSV file.') }
      const records = readCsv(text, () => this.#checkTime())
      const first = records.next()
      if (first.done) throw new Error('CSV needs a header row.')
      const names = csvColumnNames(first.value)
      const table = `main.${quoteIdentifier(name)}`
      const db = this.db
      if (!this.sqlite.capi.sqlite3_get_autocommit(db)) {
        throw new Error('Commit or roll back the open SQL transaction before importing CSV.')
      }
      db.exec('SAVEPOINT chromastone_csv')
      let rows = 0
      try {
        db.exec(`CREATE TABLE ${table} (${names.map((column) => `${quoteIdentifier(column)} TEXT`).join(', ')})`)
        const stmt = db.prepare(`INSERT INTO ${table} VALUES (${names.map(() => '?').join(', ')})`)
        try {
          for (const row of records) {
            if (++rows > sqlLimits.csvRows) throw new Error(`CSV supports up to ${sqlLimits.csvRows.toLocaleString()} data rows.`)
            if (row.length !== names.length) throw new Error(`CSV data row ${rows} does not match the header's column count.`)
            stmt.bind(row).step()
            stmt.reset()
          }
        } finally {
          stmt.finalize()
        }
        const schema = this.#describe(db)
        this.#checkTime()
        db.exec('RELEASE chromastone_csv')
        this.dirty = true
        return { rows, schema }
      } catch (error) {
        // The timeout must not interrupt rollback. SQLite may already have rolled back on FULL/INTERRUPT.
        this.#deadline = Infinity
        if (!this.sqlite.capi.sqlite3_get_autocommit(db)) db.exec('ROLLBACK')
        throw error
      }
    })
  }

  exportDatabase(): ArrayBuffer {
    return this.#bounded(() => {
      const { capi: c } = this.sqlite
      if (!c.sqlite3_get_autocommit(this.db)) throw new Error('Commit or roll back the open SQL transaction before exporting.')
      // SQLite's serializer can prepare its own page-count PRAGMA.
      return this.#withPragma(() => c.sqlite3_js_db_export(this.db).buffer)
    })
  }

  #bounded<T>(run: () => T): T {
    const previous = this.#deadline
    // Leave a small window for the worker to return SQLite's interrupt before the UI watchdog.
    this.#deadline = Math.min(previous, performance.now() + sqlLimits.executionMs - 150)
    try {
      return run()
    } catch (error) {
      this.#checkTime()
      throw error
    } finally {
      this.#deadline = previous
    }
  }

  #checkTime() {
    if (performance.now() >= this.#deadline) throw new Error(timeoutMessage)
  }

  #withPragma<T>(run: () => T): T {
    this.#pragma = true
    try { return run() } finally { this.#pragma = false }
  }

  #configure(db: Database) {
    const { capi: c } = this.sqlite
    for (const option of [c.SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION, c.SQLITE_DBCONFIG_TRUSTED_SCHEMA,
      c.SQLITE_DBCONFIG_ENABLE_ATTACH_CREATE, c.SQLITE_DBCONFIG_ENABLE_ATTACH_WRITE] as const) {
      db.checkRc(c.sqlite3_db_config(db, option, 0, 0))
    }
    db.checkRc(c.sqlite3_db_config(db, c.SQLITE_DBCONFIG_DEFENSIVE, 1, 0))
    db.checkRc(c.sqlite3_db_config(db, c.SQLITE_DBCONFIG_ENABLE_FKEY, 1, 0))
    c.sqlite3_limit(db, c.SQLITE_LIMIT_ATTACHED, 0)
    c.sqlite3_limit(db, c.SQLITE_LIMIT_LENGTH, sqlLimits.valueBytes)
    c.sqlite3_limit(db, c.SQLITE_LIMIT_SQL_LENGTH, sqlLimits.queryBytes + 1)
    c.sqlite3_limit(db, c.SQLITE_LIMIT_COLUMN, sqlLimits.sqliteColumns)
    c.sqlite3_limit(db, c.SQLITE_LIMIT_EXPR_DEPTH, 100)
    c.sqlite3_limit(db, c.SQLITE_LIMIT_VDBE_OP, 50_000)
    c.sqlite3_limit(db, c.SQLITE_LIMIT_VARIABLE_NUMBER, 256)
    db.exec('PRAGMA temp_store = MEMORY')
    c.sqlite3_progress_handler(db, 1000, () => Number(performance.now() >= this.#deadline), 0)
  }

  #attachAuthorizer(db: Database) {
    const { capi: c } = this.sqlite
    const schemaActions = new Set<number>([c.SQLITE_CREATE_INDEX, c.SQLITE_CREATE_TABLE, c.SQLITE_CREATE_TRIGGER,
      c.SQLITE_CREATE_VIEW, c.SQLITE_DROP_INDEX, c.SQLITE_DROP_TABLE, c.SQLITE_DROP_TRIGGER,
      c.SQLITE_DROP_VIEW, c.SQLITE_ALTER_TABLE, c.SQLITE_ANALYZE, c.SQLITE_REINDEX])
    const unsafeFunctions = new Set(['load_extension', 'readfile', 'writefile', 'edit', 'eval', 'fts3_tokenizer'])
    db.checkRc(c.sqlite3_set_authorizer(db, (_, action, table, arg2, database, source) => {
      if (action === c.SQLITE_PRAGMA) return this.#pragma ? c.SQLITE_OK : c.SQLITE_DENY
      if (action === c.SQLITE_ATTACH || action === c.SQLITE_DETACH || action === c.SQLITE_CREATE_VTABLE ||
          action === c.SQLITE_DROP_VTABLE || (database && database !== 'main') ||
          (action === c.SQLITE_FUNCTION && unsafeFunctions.has(String(arg2).toLowerCase()))) return c.SQLITE_DENY
      if (this.#tracked && !source) {
        if (schemaActions.has(action)) this.#tracked.ddl = true
        if ((action === c.SQLITE_INSERT || action === c.SQLITE_UPDATE || action === c.SQLITE_DELETE) &&
            table && !table.toLowerCase().startsWith('sqlite_')) this.#tracked.dml = true
      }
      return c.SQLITE_OK
    }, 0))
  }

  #describe(db: Database): Schema {
    const relations: Relation[] = []
    let incomplete = false
    let remaining = schemaBytes
    // Exclude shadow and virtual tables using the SQLite catalog's table types.
    const catalog = this.#withPragma(() => db.selectArrays(`SELECT
      CASE WHEN length(CAST(name AS BLOB)) <= 256 THEN name ELSE NULL END, type
      FROM pragma_table_list WHERE schema = 'main' AND type IN ('table','view')
      AND substr(name,1,7) <> 'sqlite_' ORDER BY type, name LIMIT 81`))
    for (const [name, type] of catalog) {
      this.#checkTime()
      if (typeof name !== 'string' || (type !== 'table' && type !== 'view')) { incomplete = true; continue }
      if (relations.length === 80 || remaining < 1024) { incomplete = true; break }
      const relation: Relation = { name, type, columns: [], incomplete: false }
      remaining -= byteLength(JSON.stringify(relation)) + 2
      try {
        // table_xinfo includes generated columns but leaves hidden virtual columns outside this catalog.
        const stmt = this.#withPragma(() => db.prepare(`PRAGMA main.table_xinfo(${quoteIdentifier(name)})`))
        try {
          while (stmt.step()) {
            if (relation.columns.length === 64 || remaining < 1024) { relation.incomplete = true; break }
            const column = { name: String(stmt.get(1)).slice(0, 256), type: String(stmt.get(2)).slice(0, 256),
              primaryKey: Number(stmt.get(5)) }
            remaining -= byteLength(JSON.stringify(column)) + 2
            relation.columns.push(column)
          }
        } finally { stmt.finalize() }
      } catch {
        this.#checkTime()
        relation.incomplete = true
      }
      relations.push(relation)
    }
    return { relations, incomplete }
  }

  #run(sql: string, budget: ResultBudget, trackChanges: boolean): Batch {
    const { capi: c, wasm } = this.sqlite
    const started = performance.now()
    const db = this.db
    const statements: StatementResult[] = []
    wasm.scopedAllocCall(() => {
      const [source, bytes] = wasm.scopedAllocCString(sql, true)
      const [statementOut, tailOut] = wasm.scopedAllocPtr(2)
      const end = source + bytes
      let next = source
      while (next < end) {
        const start = performance.now()
        const number = statements.length + 1
        let pointer = 0
        const effects = { dml: false, ddl: false }
        this.#tracked = trackChanges ? effects : null
        try {
          this.#checkTime()
          const code = c.sqlite3_prepare_v3(db, next, end - next + 1, c.SQLITE_PREPARE_NO_VTAB, statementOut, tailOut)
          pointer = wasm.peekPtr(statementOut)
          next = wasm.peekPtr(tailOut)
          if (number > sqlLimits.statements && (pointer || code !== c.SQLITE_OK)) {
            throw new Error(`Execute at most ${sqlLimits.statements} statements per run.`)
          }
          db.checkRc(code)
          if (!pointer) break // Only whitespace or comments remain.
          const explain = Boolean(c.sqlite3_stmt_isexplain(pointer))
          const writes = !c.sqlite3_stmt_readonly(pointer) && !explain
          if (trackChanges && writes) {
            // A failed OR FAIL statement can still change rows before returning its error.
            this.dirty = true
            this.schemaChanged = true
          }
          if (trackChanges && !c.sqlite3_get_autocommit(db)) this.schemaChanged = true
          const grid = this.#collect(pointer, budget, writes)
          const affected = writes && effects.dml && !effects.ddl ? Number(c.sqlite3_changes64(db)) : undefined
          statements.push({ number, duration: Math.round(performance.now() - start), grid, affected })
        } catch (error) {
          statements.push({ number, duration: Math.round(performance.now() - start),
            error: performance.now() >= this.#deadline ? timeoutMessage : sqlError(error) })
          break
        } finally {
          if (pointer) c.sqlite3_finalize(pointer)
          this.#tracked = null
        }
      }
    })
    if (!statements.length) throw new Error('Enter at least one SQL statement.')
    return { statements, duration: Math.round(performance.now() - started), openTransaction: !c.sqlite3_get_autocommit(db) }
  }

  #collect(pointer: WasmPointer, budget: ResultBudget, writes: boolean): Grid | undefined {
    const { capi: c } = this.sqlite
    const count = c.sqlite3_column_count(pointer)
    const columns = Array.from({ length: count }, (_, index) => c.sqlite3_column_name(pointer, index))
    const grid: Grid | undefined = count ? { columns, rows: [], truncated: false } : undefined
    if (grid && !budget.charge(columns)) { grid.columns = []; grid.truncated = true }
    for (;;) {
      this.#checkTime()
      const code = c.sqlite3_step(pointer)
      if (code === c.SQLITE_DONE) return grid
      if (code !== c.SQLITE_ROW) this.db.checkRc(code)
      if (!grid) continue
      if (!grid.truncated && budget.rows > 0) {
        const row = this.#readRow(pointer, count, budget.bytes)
        if (row && budget.charge(row)) {
          grid.rows.push(row)
          budget.rows--
          continue
        }
      }
      grid.truncated = true
      if (!writes) return grid
      // Finish writes with RETURNING so SQLite can report their actual outcome.
    }
  }

  #readRow(pointer: WasmPointer, count: number, remaining: number): Cell[] | null {
    const { capi: c } = this.sqlite
    const row: Cell[] = []
    for (let index = 0; index < count; index++) {
      const type = c.sqlite3_column_type(pointer, index)
      if (type === c.SQLITE_TEXT || type === c.SQLITE_BLOB) {
        const bytes = c.sqlite3_column_bytes(pointer, index)
        remaining -= type === c.SQLITE_BLOB ? Math.ceil(bytes / 3) * 4 : bytes
        if (remaining < 0) return null
      }
      const value = c.sqlite3_column_js(pointer, index)
      if (typeof value === 'bigint') row.push({ type: 'integer', value: value.toString() })
      else if (value instanceof Uint8Array) row.push({ type: 'blob', base64: base64(value) })
      else if (typeof value === 'number' && !Number.isFinite(value)) row.push({ type: 'real', value: String(value) })
      else if (typeof value === 'string' || typeof value === 'number') row.push(value)
      else row.push(null)
    }
    return row
  }
}
