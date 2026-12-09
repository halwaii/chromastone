import { Database, Download, Play, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { displayCell, gridToCsv, gridToJson } from './sql/csv'
import { byteLength, sqlLimits } from './sql/protocol'
import type { Batch, Command, Grid, Schema } from './sql/protocol'
import { sqlExamples } from './sql/sample'
import { SqlEditor } from './sql/SqlEditor'
import { SqlWorkerClient, WorkerDeadline } from './sql/worker-client'

type Notice = { text: string; error?: boolean }
type Display = { kind: 'query'; batch: Batch } | { kind: 'preview'; name: string; grid: Grid }
type Attempt = { sql: string; time: number; started: number }
type Entry = Attempt & { duration: number; outcome: 'Succeeded' | 'Failed' | 'Cancelled' | 'Timed out' }
const actionClass = 'button button-outline'

function download(content: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function ResultGrid({ grid }: { grid: Grid }) {
  const [page, setPage] = useState(0)
  const [copy, setCopy] = useState('')
  const pageSize = 40
  const start = page * pageSize
  const stop = Math.min(start + pageSize, grid.rows.length)
  const hasRows = grid.rows.length > 0

  async function copyJson() {
    try {
      await navigator.clipboard.writeText(gridToJson(grid))
      setCopy('Results copied as JSON.')
    } catch { setCopy('Clipboard unavailable.') }
  }

  return <div className="sql-fields">
    <p className="inspector-note">{grid.rows.length.toLocaleString()} {grid.rows.length === 1 ? 'row' : 'rows'} {grid.truncated ? 'displayed · results truncated' : 'returned'}</p>
    {grid.columns.length > 0 && <>
      <div className="sql-actions">
        <button className={actionClass} onClick={() => void copyJson()}>Copy results as JSON</button>
        <button className={actionClass} onClick={() => download(gridToCsv(grid), 'chromastone-results.csv', 'text/csv;charset=utf-8')}>Export results as CSV</button>
      </div>
      {copy && <p className="inspector-note" role="status">{copy}</p>}
      <div className="sql-table-scroll" tabIndex={0} role="region" aria-label="Result table">
        <table>
          <thead><tr>{grid.columns.map((column, index) => <th scope="col" key={index}>{column}</th>)}</tr></thead>
          <tbody>{grid.rows.slice(start, stop).map((row, index) => <tr key={start + index}>
            {row.map((value, column) => <td key={column} className={value === null ? 'sql-null' : undefined}>{displayCell(value)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </>}
    {!hasRows && !grid.truncated && <p className="inspector-note">The result set is empty.</p>}
    {grid.rows.length > pageSize && <div className="sql-actions" aria-label="Results pagination">
      <button className={actionClass} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous rows</button>
      <span className="inspector-note">Rows {start + 1}–{stop} of {grid.rows.length}</span>
      <button className={actionClass} disabled={stop === grid.rows.length} onClick={() => setPage(page + 1)}>Next rows</button>
    </div>}
  </div>
}

function Results({ display }: { display: Display }) {
  const [selected, setSelected] = useState(0)
  if (display.kind === 'preview') return <>
    <h3 className="inspector-label">Preview of {display.name}</h3><ResultGrid grid={display.grid} />
  </>
  const { batch } = display
  const result = batch.statements[selected]
  const failed = batch.statements.find((statement) => statement.error)
  return <div className="sql-fields">
    <p className="inspector-note" role="status">{batch.duration} ms total{batch.openTransaction ? ' · Transaction open' : ''}</p>
    {failed && <p className="json-error sql-wrap" role="alert">Stopped at statement {failed.number}. Earlier outcomes are shown below. Changes follow SQLite transaction rules.</p>}
    <ol className="sql-actions" aria-label="Statement outcomes">
      {batch.statements.map((statement, index) => <li key={statement.number}>
        <button className={`${actionClass} json-toggle`} aria-pressed={selected === index} onClick={() => setSelected(index)}>
          Statement {statement.number} · {statement.error ? 'Failed' : 'Succeeded'}
        </button>
      </li>)}
    </ol>
    <h3 className="inspector-label">Statement {result.number} · {result.duration} ms</h3>
    {result.error ? <p className="json-error sql-wrap">{result.error}</p> : <>
      {result.affected !== undefined && <p className="inspector-note">{result.affected} {result.affected === 1 ? 'row' : 'rows'} affected</p>}
      {result.grid ? <ResultGrid key={result.number} grid={result.grid} /> : <p className="inspector-note">Statement completed.</p>}
    </>}
  </div>
}

export default function SqlPlayground() {
  const [sql, setSql] = useState<string>(sqlExamples[0].sql)
  const [example, setExample] = useState(0)
  const [schema, setSchema] = useState<Schema | null>(null)
  const [dirty, setDirty] = useState(false)
  const [operation, setOperation] = useState<Command['kind'] | null>('init')
  const [generation, setGeneration] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [result, setResult] = useState<Display | null>(null)
  const [resultVersion, setResultVersion] = useState(0)
  const [history, setHistory] = useState<Entry[]>([])
  const [csv, setCsv] = useState<{ file: File; name: string } | null>(null)
  const client = useRef<SqlWorkerClient | null>(null)
  const running = useRef(false)
  const attempt = useRef<Attempt | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const sqliteInput = useRef<HTMLInputElement>(null)
  const csvInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let session: SqlWorkerClient
    try { session = new SqlWorkerClient(new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module' })) }
    catch {
      // Run the failure notification after mounting, as with the asynchronous initialization path.
      const timer = window.setTimeout(() => {
        setOperation(null)
        setNotice({ text: 'Could not start the SQLite browser worker.', error: true })
      }, 0)
      return () => window.clearTimeout(timer)
    }
    client.current = session
    void session.send({ kind: 'init' }).then((reply) => {
      if (client.current !== session) return
      if (reply.kind !== 'ready' || !reply.schema) throw new Error('SQLite could not initialize in this browser.')
      setSchema(reply.schema)
    }).catch(() => {
      if (client.current === session) setNotice({ text: 'SQLite could not initialize. Check that the local WASM asset is available and try again.', error: true })
    }).finally(() => {
      if (client.current === session) setOperation(null)
    })
    return () => {
      if (client.current === session) client.current = null
      session.close()
    }
  }, [generation])

  function record(current: Attempt, duration: number, outcome: Entry['outcome']) {
    setHistory((entries) => [{ ...current, duration, outcome }, ...entries].slice(0, sqlLimits.history))
  }

  function restart(message: Notice | null, outcome?: Entry['outcome']) {
    if (attempt.current && outcome) record(attempt.current, Math.round(performance.now() - attempt.current.started), outcome)
    attempt.current = null
    const session = client.current
    client.current = null
    session?.close()
    running.current = false
    setOperation('init')
    setSchema(null)
    setDirty(false)
    setResult(null)
    setNotice(message)
    setGeneration((value) => value + 1)
  }

  async function send(command: Command) {
    const session = client.current
    if (!session || !schema || running.current) return
    running.current = true
    setOperation(command.kind)
    setNotice(null)
    if (command.kind === 'query') attempt.current = { sql: command.sql, time: Date.now(), started: performance.now() }
    try {
      const reply = await session.send(command)
      if (client.current !== session) return
      setDirty(reply.dirty)
      if (reply.schema) setSchema(reply.schema)
      const current = attempt.current
      switch (reply.kind) {
        case 'ready':
          setResult(null)
          setNotice({ text: command.kind === 'import-db' ? 'SQLite database imported.' :
            command.kind === 'empty' ? 'Empty SQLite database ready.' : 'Sample database loaded.' })
          break
        case 'error':
          setNotice({ text: reply.message, error: true })
          if (current) record(current, Math.round(performance.now() - current.started), 'Failed')
          break
        case 'query': {
          setResult(reply)
          setResultVersion((value) => value + 1)
          const error = reply.batch.statements.find((statement) => statement.error)?.error
          if (current) record(current, reply.batch.duration, error?.startsWith('Execution reached') ? 'Timed out' : error ? 'Failed' : 'Succeeded')
          break
        }
        case 'preview':
          setResult(reply)
          setResultVersion((value) => value + 1)
          break
        case 'import-csv':
          setCsv(null)
          setResult(null)
          setNotice({ text: `Imported ${reply.rows.toLocaleString()} rows into ${reply.name}.` })
          break
        case 'export':
          download(reply.bytes, 'chromastone.sqlite', 'application/vnd.sqlite3')
          setNotice({ text: 'SQLite database downloaded.' })
          break
      }
    } catch (error) {
      if (client.current !== session) return
      const timeout = error instanceof WorkerDeadline
      restart({ text: `${timeout ? 'SQLite timed out.' : 'The SQLite worker stopped.'} The previous database and unsaved changes were discarded. Reloading the sample.`, error: true },
        timeout ? 'Timed out' : 'Failed')
    } finally {
      if (client.current === session) {
        attempt.current = null
        running.current = false
        setOperation(null)
      }
    }
  }

  const disabled = !schema || operation !== null
  function runQuery() {
    if (disabled) return
    const selection = editor.current
    const source = selection && selection.selectionStart !== selection.selectionEnd ?
      sql.slice(selection.selectionStart, selection.selectionEnd) : sql
    if (!source.trim() || byteLength(source) > sqlLimits.queryBytes) {
      setNotice({ text: 'Enter a SQL query or selection up to 64 KiB.', error: true })
      return
    }
    void send({ kind: 'query', sql: source })
  }

  function replace(command: Command) {
    if (!dirty || window.confirm('Replace the current database and discard its changes? Download it first to keep a copy.')) void send(command)
  }

  function cancel() {
    if ((dirty || operation === 'query' || operation === 'import-csv') &&
        !window.confirm('Cancel execution and discard the current database? SQLite will reload a fresh sample.')) return
    restart({ text: 'Execution cancelled. The previous database and unsaved changes were discarded. Reloading the sample.' }, 'Cancelled')
  }

  return <div className="sql-workspace">
    <p className="inspector-note">SQLite runs in your browser. Your temporary database is cleared on reload, leaving this tool, or cancelling an operation. Download it to keep your changes.</p>
    {operation && <p className="inspector-note" role="status">{operation === 'init' ? 'Initializing SQLite…' : operation === 'query' ? 'Running SQL…' : 'Working with the database…'}</p>}
    {notice && <p className={`sql-wrap ${notice.error ? 'json-error' : 'inspector-note'}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    {!schema && !operation && <button className={`${actionClass} justify-self-start`} onClick={() => restart(null)}>Retry initialization</button>}
    <div className="sql-workspace-grid">
      <aside className="workspace-panel min-w-0" aria-labelledby="sql-explorer">
        <div className="panel-heading flex items-center gap-2"><Database size={17} aria-hidden="true" /><h2 id="sql-explorer">Database explorer</h2></div>
        <div className="inspector-panel-content sql-fields">
          <div className="sql-actions">
            <button className={actionClass} disabled={disabled} onClick={() => replace({ kind: 'sample' })}>Load sample database</button>
            <button className={actionClass} disabled={disabled} onClick={() => replace({ kind: 'empty' })}>New empty database</button>
            <button className={actionClass} disabled={disabled} onClick={() => sqliteInput.current?.click()}><Upload size={14} aria-hidden="true" /> Import SQLite</button>
            <button className={actionClass} disabled={disabled} onClick={() => csvInput.current?.click()}>Import CSV</button>
            <button className={actionClass} disabled={disabled} onClick={() => void send({ kind: 'export' })}><Download size={14} aria-hidden="true" /> Download database</button>
          </div>
          <input ref={sqliteInput} type="file" hidden aria-label="SQLite file" accept=".sqlite,.sqlite3,.db,.db3,application/vnd.sqlite3" onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            if (file.size > sqlLimits.databaseBytes) setNotice({ text: 'SQLite files can be up to 10 MiB.', error: true })
            else replace({ kind: 'import-db', file })
          }} />
          <input ref={csvInput} type="file" hidden aria-label="CSV file" accept=".csv,text/csv" onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            if (file.size > sqlLimits.csvBytes) setNotice({ text: 'CSV files can be up to 5 MiB.', error: true })
            else setCsv({ file, name: file.name.replace(/\.csv$/i, '').replace(/[^\w]+/g, '_').slice(0, 120) || 'csv_data' })
          }} />
          {csv && <form className="sql-fields" onSubmit={(event) => {
            event.preventDefault()
            void send({ kind: 'import-csv', file: csv.file, name: csv.name.trim() })
          }}>
            <p className="inspector-note sql-wrap">{csv.file.name} · The first row supplies column names. All values are imported as TEXT.</p>
            <label className="inspector-label" htmlFor="sql-csv-name">CSV table name</label>
            <input id="sql-csv-name" className="inspector-input" value={csv.name} maxLength={128} required
              onChange={(event) => setCsv({ ...csv, name: event.target.value })} />
            <div className="sql-actions">
              <button className="button button-primary" disabled={disabled}>Create table from CSV</button>
              <button type="button" className={actionClass} onClick={() => setCsv(null)}>Dismiss CSV</button>
            </div>
          </form>}
          {schema && <div className="sql-fields">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="inspector-label">Tables and views</h3>
              <button className={actionClass} disabled={disabled} onClick={() => void send({ kind: 'schema' })}>Refresh schema</button>
            </div>
            {schema.relations.length === 0 && <p className="inspector-note">No tables or views to display.</p>}
            {schema.incomplete && <p className="inspector-note">Some schema details exceed the explorer’s limits.</p>}
            <ul className="sql-relations" aria-label="Tables and views">
              {schema.relations.map((relation) => <li key={relation.name}>
                <details>
                  <summary><span>{relation.name}</span><span className="inspector-note">{relation.type}</span></summary>
                  <dl>{relation.columns.map((column, index) => <div key={index}>
                    <dt>{column.name}{column.primaryKey > 0 && <span className="sql-key">PK {column.primaryKey}</span>}</dt>
                    <dd>{column.type || 'No declared type'}</dd>
                  </div>)}</dl>
                  {relation.incomplete && <p className="inspector-note">Some column details are unavailable.</p>}
                  <button className={actionClass} disabled={disabled} onClick={() => void send({ kind: 'preview', name: relation.name })}>Preview {relation.name}</button>
                </details>
              </li>)}
            </ul>
          </div>}
        </div>
      </aside>
      <div className="sql-fields min-w-0">
        <section className="workspace-panel min-w-0" aria-labelledby="sql-editor-title">
          <div className="panel-heading flex items-center justify-between flex-wrap gap-2">
            <h2 id="sql-editor-title">Query editor</h2>
            <div className="sql-actions">
              <label className="sr-only" htmlFor="sql-example">Example query</label>
              <select className="inspector-input sql-example" id="sql-example" value={example} onChange={(event) => setExample(Number(event.target.value))}>
                {sqlExamples.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
              </select>
              <button className={actionClass} onClick={() => setSql(sqlExamples[example].sql)}>Load example query</button>
            </div>
          </div>
          <div className="inspector-panel-content sql-fields">
            <label className="sr-only" htmlFor="sql-query">SQL query</label>
            <SqlEditor value={sql} onChange={setSql} editor={editor} run={runQuery} />
            <div className="sql-actions">
              <button className="button button-primary" disabled={disabled} onClick={runQuery}><Play size={15} aria-hidden="true" /> Run query</button>
              <button className={actionClass} disabled={!operation || operation === 'init'} onClick={cancel}>Cancel execution</button>
              <button className={actionClass} onClick={() => { setSql(''); editor.current?.focus() }}>Clear editor</button>
            </div>
            <p className="inspector-note" id="sql-shortcut">Ctrl+Enter or ⌘+Enter runs the selection, or the full editor when nothing is selected.</p>
          </div>
        </section>
        <section className="workspace-panel min-w-0" aria-labelledby="sql-results">
          <div className="panel-heading flex items-center justify-between flex-wrap gap-2">
            <h2 id="sql-results">Results</h2><button className={actionClass} disabled={!result} onClick={() => setResult(null)}>Clear results</button>
          </div>
          <div className="inspector-panel-content">{result ? <Results key={resultVersion} display={result} /> :
            <p className="inspector-note">Run a query or preview a table to see results here.</p>}</div>
        </section>
      </div>
    </div>
    <section className="workspace-panel" aria-labelledby="sql-history">
      <div className="panel-heading flex items-center justify-between flex-wrap gap-2">
        <h2 id="sql-history">Query history</h2><button className={actionClass} disabled={!history.length} onClick={() => setHistory([])}>Clear history</button>
      </div>
      <div className="inspector-panel-content">
        {history.length === 0 ? <p className="inspector-note">Queries from this visit appear here.</p> :
          <ol className="sql-history-list" aria-label="Recent SQL queries">{history.map((entry) => <li key={entry.started}>
            <button className={actionClass} onClick={() => { setSql(entry.sql); editor.current?.focus() }}>Restore query</button>
            <code title={entry.sql.slice(0, 300)}>{entry.sql.trim()}</code>
            <span className="inspector-note">{entry.outcome} · {entry.duration} ms · <time dateTime={new Date(entry.time).toISOString()}>{new Date(entry.time).toLocaleTimeString()}</time></span>
          </li>)}</ol>}
      </div>
    </section>
  </div>
}
