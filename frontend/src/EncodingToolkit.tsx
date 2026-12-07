import { ArrowLeftRight, Copy, LockKeyhole, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { codecs, encodingByteSize, encodingInputLimit, fitsEncodingInput, hashAlgorithms, isHash } from './encoding'
import type { EncodingDirection, EncodingJob, EncodingMethod, EncodingResult } from './encoding'

const exampleText = 'Chromastone 🚀'
const formatBytes = new Intl.NumberFormat()

export function EncodingToolkit() {
  const [method, setMethod] = useState<EncodingMethod>('base64')
  const [direction, setDirection] = useState<EncodingDirection>('encode')
  const [input, setInput] = useState('')
  const [output, setOutput] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const worker = useRef<Worker | null>(null)
  const working = useRef(false)
  const outputField = useRef<HTMLTextAreaElement>(null)
  const inputBytes = useMemo(() => encodingByteSize(input), [input])
  const outputBytes = useMemo(() => encodingByteSize(output ?? ''), [output])
  const hashing = isHash(method)
  const action = hashing ? 'Generate hash' : direction === 'encode' ? 'Encode' : 'Decode'
  const swapTooLarge = !hashing && output !== null && outputBytes > encodingInputLimit

  useEffect(() => () => worker.current?.terminate(), [])

  function resetResult() {
    if (working.current) {
      worker.current?.terminate()
      worker.current = null
      working.current = false
    }
    setBusy(false)
    setOutput(null)
    setError('')
    setFeedback('')
  }

  function processInput() {
    resetResult()
    try {
      if (!worker.current) {
        const localWorker = new Worker(new URL('./encoding.worker.ts', import.meta.url), { type: 'module' })

        function finish() {
          if (worker.current !== localWorker || !working.current) return false
          working.current = false
          setBusy(false)
          return true
        }

        localWorker.addEventListener('message', (event: MessageEvent<EncodingResult>) => {
          if (!finish()) return
          const result = event.data
          if ('error' in result) setError(result.error)
          else {
            setOutput(result.output)
            setFeedback(result.output === '' ? 'Output is empty.' : 'Output ready.')
          }
        })
        localWorker.addEventListener('error', (event) => {
          event.preventDefault()
          if (!finish()) return
          localWorker.terminate()
          worker.current = null
          setError('The browser could not process this input. Try again.')
        })
        worker.current = localWorker
      }
      working.current = true
      setBusy(true)
      worker.current.postMessage({ method, direction, input } satisfies EncodingJob)
    } catch {
      resetResult()
      setError('The browser could not start the local worker.')
    }
  }

  async function copyOutput() {
    if (output === null) return
    setFeedback('')
    try {
      await navigator.clipboard.writeText(output)
      setFeedback('Output copied.')
    } catch {
      outputField.current?.focus()
      outputField.current?.select()
      setFeedback('Output selected. Copy it manually.')
    }
  }

  function swap() {
    if (hashing || output === null || swapTooLarge) return
    const previousInput = input
    resetResult()
    setInput(output)
    setOutput(previousInput)
    setDirection(direction === 'encode' ? 'decode' : 'encode')
    setFeedback('Input and output swapped.')
  }

  return (
    <div className="json-studio encoding-toolkit">
      <div className="json-toolbar workspace-panel">
        <div className="json-toolbar-row">
          <div className="encoding-options">
            <div>
              <label className="inspector-label" htmlFor="encoding-method">Format or algorithm</label>
              <select id="encoding-method" className="inspector-input" value={method} onChange={(event) => {
                setMethod(event.target.value as EncodingMethod)
                resetResult()
              }}>
                <optgroup label="Encoding">
                  {codecs.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </optgroup>
                <optgroup label="Hashing">
                  {hashAlgorithms.map((algorithm) => <option key={algorithm} value={algorithm}>{algorithm}</option>)}
                </optgroup>
              </select>
            </div>
            {!hashing && (
              <div>
                <label className="inspector-label" htmlFor="encoding-direction">Direction</label>
                <select id="encoding-direction" className="inspector-input" value={direction} onChange={(event) => {
                  setDirection(event.target.value as EncodingDirection)
                  resetResult()
                }}>
                  <option value="encode">Encode</option>
                  <option value="decode">Decode</option>
                </select>
              </div>
            )}
          </div>
          <div className="encoding-actions flex flex-wrap gap-2">
            <button type="button" className="button button-outline" onClick={() => {
              resetResult()
              setInput(hashing || direction === 'encode' ? exampleText : codecs.find(({ id }) => id === method)?.example ?? '')
            }}>Load example</button>
            <button type="button" className="button button-outline" onClick={() => {
              resetResult()
              setInput('')
            }}><Trash2 size={15} aria-hidden="true" /> Clear</button>
          </div>
        </div>
        <div className="json-toolbar-row">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="button button-primary" disabled={busy} onClick={processInput}>{action}</button>
            {!hashing && (
              <button type="button" className="button button-outline" disabled={output === null || swapTooLarge || busy}
                aria-describedby={swapTooLarge ? 'encoding-swap-limit' : undefined} onClick={swap}>
                <ArrowLeftRight size={15} aria-hidden="true" /> Swap
              </button>
            )}
          </div>
          {hashing && <span className="json-meta">Hexadecimal digest</span>}
          {swapTooLarge && <span className="inspector-note" id="encoding-swap-limit">Output exceeds the 256 KiB input limit.</span>}
        </div>
      </div>

      <p className="json-privacy">
        <LockKeyhole size={15} aria-hidden="true" />
        Processing stays in your browser. Chromastone does not send or store your input.
      </p>
      <p className="inspector-note">Encoding changes representation. Hashing creates a fixed-length digest that cannot be reversed. Encryption protects data using a key.</p>
      {busy && <p className="json-feedback" role="status">Processing locally…</p>}
      {feedback && <p className="json-feedback" role="status">{feedback}</p>}
      {error && <p className="json-feedback json-error" role="alert" id="encoding-error">{error}</p>}

      <div className="json-panels">
        <section className="workspace-panel min-w-0">
          <div className="panel-heading json-panel-heading">
            <div><label htmlFor="encoding-input">Input</label><p className="json-meta">{formatBytes.format(inputBytes)} B · 256 KiB limit</p></div>
          </div>
          <div className="json-editor">
            <textarea id="encoding-input" className="json-editor-layer encoding-text" value={input}
              placeholder={hashing || direction === 'encode' ? 'Enter UTF-8 text' : 'Paste encoded text'}
              spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off"
              aria-invalid={!!error || undefined} aria-describedby={error ? 'encoding-error' : undefined}
              onChange={(event) => {
                resetResult()
                if (fitsEncodingInput(event.target.value)) setInput(event.target.value)
                else setError('Input exceeds the 256 KiB limit.')
              }} />
          </div>
        </section>
        <section className="workspace-panel min-w-0">
          <div className="panel-heading json-panel-heading">
            <div><label htmlFor="encoding-output">Output</label><p className="json-meta">{formatBytes.format(outputBytes)} B</p></div>
            <button type="button" className="button button-outline" disabled={!output} onClick={() => void copyOutput()}>
              <Copy size={15} aria-hidden="true" /> Copy output
            </button>
          </div>
          <div className="json-editor">
            <textarea id="encoding-output" ref={outputField} className="json-editor-layer encoding-text"
              value={output ?? ''} placeholder={hashing ? 'Hash digest' : 'Converted text'} spellCheck={false} readOnly />
          </div>
        </section>
      </div>
    </div>
  )
}
