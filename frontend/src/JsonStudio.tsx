import { Copy, Download, FileUp, GitCompareArrows, LockKeyhole, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { JsonEditor } from './JsonEditor'
import { fitsJsonInput, jsonInputLimit, utf8Size } from './json-engine'
import type { Indentation, JsonJob, JsonOperation, JsonResult } from './json-engine'

const example = '{"service":"webhooks","enabled":true,"deliveryId":9007199254740993,"regions":["us","eu"],"retry":{"attempts":3,"backoffMs":250}}'
const comparison = '{"service":"webhooks","enabled":false,"deliveryId":9007199254740993,"regions":["us","ap"],"retry":{"attempts":5},"owner":"platform"}'
const formatter = new Intl.NumberFormat()

function sizeLabel(value: string) {
  return `${formatter.format(utf8Size(value))} B`
}

function DiffResults({ result }: { result: Extract<JsonResult, { kind: 'diff' }> }) {
  return (
    <section className="workspace-panel" aria-labelledby="json-diff-title">
      <div className="panel-heading flex flex-wrap items-center justify-between gap-2">
        <h2 id="json-diff-title">Changes</h2>
        {result.changes.length > 0 && <span className="json-meta">{result.truncated ? 'First 300 changes' : `${result.changes.length} changes`}</span>}
      </div>
      {result.changes.length === 0 ? <p className="inspector-panel-content" role="status">No differences.</p> : (
        <div className="json-diff">
          <div className="json-diff-columns json-diff-header"><span>Input</span><span>Comparison</span></div>
          <ol className="json-diff-list">
            {result.changes.map((change, index) => (
              <li key={index}>
                <p className="json-diff-path">
                  <span className={`json-diff-label json-diff-${change.kind.toLowerCase()}`}>{change.kind}</span>
                  <code>{change.path}</code>
                </p>
                <div className="json-diff-columns">
                  <pre className={change.left !== undefined ? 'json-diff-before' : undefined}>{change.left ?? '—'}</pre>
                  <pre className={change.right !== undefined ? 'json-diff-after' : undefined}>{change.right ?? '—'}</pre>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}

export function JsonStudio() {
  const [source, setSource] = useState('')
  const [other, setOther] = useState('')
  const [mode, setMode] = useState<'edit' | 'compare'>('edit')
  const [indentation, setIndentation] = useState<Indentation>('2')
  const [result, setResult] = useState<JsonResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const importTarget = useRef<'input' | 'comparison'>('input')
  const worker = useRef<Worker | null>(null)
  const working = useRef(false)
  const importRevision = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const output = result?.kind === 'output' ? result.text : ''

  useEffect(() => () => {
    worker.current?.terminate()
    importRevision.current++
  }, [])

  function resetResult() {
    if (working.current) {
      worker.current?.terminate()
      worker.current = null
      working.current = false
    }
    setBusy(false)
    setResult(null)
    setMessage('')
    setActionError('')
  }

  function change(side: 'input' | 'comparison', value: string) {
    importRevision.current++
    if (!fitsJsonInput(value)) {
      setMessage('')
      setActionError('Each input must be 256 KiB or less.')
      return
    }
    resetResult()
    if (side === 'input') setSource(value)
    else setOther(value)
  }

  function run(operation: JsonOperation) {
    importRevision.current++
    resetResult()
    try {
      if (!worker.current) {
        const job = new Worker(new URL('./json.worker.ts', import.meta.url), { type: 'module' })
        function finish() {
          if (worker.current !== job || !working.current) return false
          working.current = false
          setBusy(false)
          return true
        }
        job.addEventListener('message', (event: MessageEvent<JsonResult>) => {
          if (finish()) setResult(event.data)
        })
        job.addEventListener('error', (event) => {
          event.preventDefault()
          if (finish()) {
            job.terminate()
            worker.current = null
            setActionError('JSON processing could not be completed. Try again.')
          }
        })
        worker.current = job
      }
      working.current = true
      setBusy(true)
      worker.current.postMessage({ operation, source, other, indentation } satisfies JsonJob)
    } catch {
      resetResult()
      setActionError('The browser could not start the JSON worker.')
    }
  }

  async function importFile(file: File, target: 'input' | 'comparison') {
    const revision = ++importRevision.current
    resetResult()
    if (file.size > jsonInputLimit) {
      setActionError('Choose a JSON file of 256 KiB or less.')
      return
    }
    try {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (revision !== importRevision.current) return
      change(target, value)
      setMessage('File imported.')
    } catch {
      if (revision === importRevision.current) setActionError('Could not read the file as UTF-8 JSON.')
    }
  }

  async function copyOutput() {
    setActionError('')
    setMessage('')
    try {
      await navigator.clipboard.writeText(output)
      setMessage('Output copied.')
    } catch {
      const textarea = document.getElementById('json-output')
      if (textarea instanceof HTMLTextAreaElement) {
        textarea.focus()
        textarea.select()
      }
      setMessage('Output selected. Copy it manually.')
    }
  }

  function downloadOutput() {
    const url = URL.createObjectURL(new Blob([output], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'chromastone.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const editing = mode === 'edit'
  return (
    <div className="json-studio">
      <div className="json-toolbar workspace-panel">
        <div className="json-toolbar-row">
          <div className="flex flex-wrap gap-2" role="group" aria-label="JSON Studio mode">
            <button type="button" className="button button-outline json-toggle" aria-pressed={editing}
              onClick={() => { importRevision.current++; resetResult(); setMode('edit') }}>Edit</button>
            <button type="button" className="button button-outline json-toggle" aria-pressed={!editing}
              onClick={() => { importRevision.current++; resetResult(); setMode('compare') }}>
              <GitCompareArrows size={16} aria-hidden="true" /> Compare
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button button-outline" onClick={() => {
              change('input', example)
              if (!editing) setOther(comparison)
            }}>Load example</button>
            <button type="button" className="button button-outline" onClick={() => {
              change('input', '')
              setOther('')
            }}><Trash2 size={15} aria-hidden="true" /> Clear</button>
          </div>
        </div>
        <div className="json-toolbar-row">
          {editing ? (
            <>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="button button-primary" onClick={() => run('format')}>Format</button>
                <button type="button" className="button button-outline" onClick={() => run('minify')}>Minify</button>
                <button type="button" className="button button-outline" onClick={() => run('validate')}>Validate</button>
              </div>
              <div className="json-indent">
                <label htmlFor="json-indent">Indentation</label>
                <select className="inspector-input" id="json-indent" value={indentation}
                  onChange={(event) => setIndentation(event.target.value as Indentation)}>
                  <option value="2">2 spaces</option>
                  <option value="4">4 spaces</option>
                  <option value="tab">Tabs</option>
                </select>
              </div>
            </>
          ) : <button type="button" className="button button-primary" onClick={() => run('compare')}>Compare JSON</button>}
        </div>
      </div>

      <p className="json-privacy"><LockKeyhole size={15} aria-hidden="true" /> JSON is processed in your browser. Chromastone neither sends nor saves your input. Up to 256 KiB per input.</p>
      {busy && <p className="json-feedback" role="status">Processing JSON…</p>}
      {message && <p className="json-feedback" role="status">{message}</p>}
      {actionError && <p className="json-feedback json-error" role="alert">{actionError}</p>}
      {result?.kind === 'valid' && <p className="json-feedback" role="status">Valid JSON.</p>}
      {result?.kind === 'error' && (
        <p className="json-feedback json-error" role="alert">
          {result.side}{result.line !== undefined && ` · Line ${result.line}, column ${result.column}`} · {result.message}
        </p>
      )}
      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void importFile(file, importTarget.current)
      }} />

      <div className="json-panels">
        <section className="workspace-panel min-w-0">
          <div className="panel-heading json-panel-heading">
            <div><label htmlFor="json-input">Input</label><p className="json-meta">{sizeLabel(source)}</p></div>
            <button type="button" className="button button-outline" onClick={() => {
              importTarget.current = 'input'
              fileInput.current?.click()
            }}><FileUp size={15} aria-hidden="true" /> Import file</button>
          </div>
          <JsonEditor id="json-input" value={source} onChange={(value) => change('input', value)}
            placeholder="Paste JSON or import a file" invalid={result?.kind === 'error' && result.side === 'Input'} />
        </section>

        <section className="workspace-panel min-w-0">
          <div className="panel-heading json-panel-heading">
            <div><label htmlFor={editing ? 'json-output' : 'json-comparison'}>{editing ? 'Output' : 'Comparison'}</label>
              <p className="json-meta">{sizeLabel(editing ? output : other)}</p></div>
            {editing ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="button button-outline" disabled={!output} onClick={() => void copyOutput()}>
                  <Copy size={15} aria-hidden="true" /> Copy
                </button>
                <button type="button" className="button button-outline" disabled={!output} onClick={downloadOutput}>
                  <Download size={15} aria-hidden="true" /> Download
                </button>
              </div>
            ) : (
              <button type="button" className="button button-outline" onClick={() => {
                importTarget.current = 'comparison'
                fileInput.current?.click()
              }}><FileUp size={15} aria-hidden="true" /> Import comparison</button>
            )}
          </div>
          {editing ? <JsonEditor key="output" id="json-output" value={output} placeholder="Formatted or minified output" /> : (
            <JsonEditor key="comparison" id="json-comparison" value={other} onChange={(value) => change('comparison', value)}
              placeholder="Paste the JSON to compare" invalid={result?.kind === 'error' && result.side === 'Comparison'} />
          )}
        </section>
      </div>
      {result?.kind === 'diff' && <DiffResults result={result} />}
    </div>
  )
}
