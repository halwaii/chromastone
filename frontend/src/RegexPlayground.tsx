import { Copy, LockKeyhole, Play, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { regexByteSize, regexExamples, regexFits, regexFlags, regexPatternLimit, regexTextLimit, regexTimeoutMs } from './regex-model'
import type { RegexJob, RegexMatch, RegexResult, RegexSuccess } from './regex-model'

const count = new Intl.NumberFormat()
const timeoutMessage = 'The regular expression exceeded the 1-second limit. Try a simpler pattern or shorter test text.'
type ActiveRun = { worker: Worker; timer: number }

function stopRun(run: ActiveRun | null) {
  if (!run) return
  window.clearTimeout(run.timer)
  run.worker.terminate()
}

function HighlightedText({ text, matches, selected }: { text: string; matches: RegexMatch[]; selected: number }) {
  return (
    <pre className="regex-highlight" tabIndex={0} aria-label="Highlighted test text">
      {matches.map(({ start, end }, index) => {
        const prefix = text.slice(matches[index - 1]?.end ?? 0, start)
        return (
          <span key={index}>
            {prefix}
            {start === end
              ? <span className="regex-zero-width" aria-hidden="true" />
              : <mark className={index === selected ? 'regex-selected-match' : undefined}>{text.slice(start, end)}</mark>}
          </span>
        )
      })}
      {text.slice(matches.at(-1)?.end ?? 0)}
      {text === '' && matches.length === 0 && 'No test text.'}
    </pre>
  )
}

function MatchDetails({ matches, selected, onSelect }: { matches: RegexMatch[]; selected: number; onSelect: (index: number) => void }) {
  const current = matches[selected]
  return (
    <div className="regex-match-details">
      <label className="inspector-label" htmlFor="regex-match">Inspect match</label>
      <select className="inspector-input" id="regex-match" value={selected} onChange={(event) => onSelect(Number(event.target.value))}>
        {matches.map(({ start, end }, index) => <option value={index} key={index}>#{index + 1} · {start}–{end}{start === end ? ' (empty match)' : ''}</option>)}
      </select>
      <p className="inspector-note">Offsets are zero-based UTF-16 code units. The end is exclusive.</p>
      <h3>Capture groups</h3>
      {current.groups.length > 0 ? (
        <dl className="regex-captures">
          {current.groups.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value === undefined ? <span className="inspector-note">Unmatched</span> : value === '' ? <span className="inspector-note">Empty</span> : value}</dd>
            </div>
          ))}
        </dl>
      ) : !current.groupsTruncated && <p className="inspector-note">This pattern has no capture groups.</p>}
      {current.groupsTruncated && <p className="inspector-note">Some capture values exceeded the display budget.</p>}
    </div>
  )
}

export function RegexPlayground() {
  const [pattern, setPattern] = useState('')
  const [flags, setFlags] = useState('g')
  const [testText, setTestText] = useState('')
  const [replacement, setReplacement] = useState('')
  const [replace, setReplace] = useState(false)
  const [exampleId, setExampleId] = useState<string>(regexExamples[0].id)
  const [selectedMatch, setSelectedMatch] = useState(0)
  const [result, setResult] = useState<RegexSuccess | null>(null)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<ActiveRun | null>(null)
  const example = regexExamples.find(({ id }) => id === exampleId) ?? regexExamples[0]

  useEffect(() => () => {
    stopRun(active.current)
    active.current = null
  }, [])

  function clearResult() {
    stopRun(active.current)
    active.current = null
    setBusy(false)
    setResult(null)
    setSelectedMatch(0)
    setError('')
    setFeedback('')
  }

  function edit(value: string, setValue: (value: string) => void, limit: number, limitMessage: string) {
    clearResult()
    if (regexFits(value, limit)) setValue(value)
    else setError(limitMessage)
  }

  function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearResult()
    try {
      const deadline = performance.now() + regexTimeoutMs
      const worker = new Worker(new URL('./regex.worker.ts', import.meta.url), { type: 'module' })
      const timer = window.setTimeout(() => finish({ error: timeoutMessage }), regexTimeoutMs)
      active.current = { worker, timer }

      function finish(response: RegexResult) {
        if (active.current?.worker !== worker) return
        stopRun(active.current)
        active.current = null
        setBusy(false)
        if ('error' in response) setError(response.error)
        else setResult(response)
      }

      worker.addEventListener('message', (message: MessageEvent<RegexResult>) => {
        finish(performance.now() >= deadline ? { error: timeoutMessage } : message.data)
      })
      worker.addEventListener('error', (event) => {
        event.preventDefault()
        finish({ error: 'The browser could not run this pattern. Try again.' })
      })
      const job: RegexJob = { pattern, flags, text: testText }
      if (replace) job.replacement = replacement
      setBusy(true)
      worker.postMessage(job)
    } catch {
      clearResult()
      setError('The browser could not start the local regex worker.')
    }
  }

  async function copyResults() {
    if (!result) return
    const text = replace ? result.preview : result.matches.map(({ start, end }) => testText.slice(start, end)).join('\n')
    if (text === undefined) return
    setFeedback('')
    try {
      await navigator.clipboard.writeText(text)
      setFeedback('Results copied.')
    } catch {
      setFeedback('Clipboard access was denied. Select and copy the results manually.')
    }
  }

  return (
    <div className="json-studio regex-playground">
      <form className="json-studio" onSubmit={run}>
        <div className="workspace-panel regex-controls">
          <label className="inspector-label" htmlFor="regex-pattern">Pattern <span className="json-meta">· 4 KiB limit</span></label>
          <textarea className="inspector-input regex-source" id="regex-pattern" value={pattern} rows={1} spellCheck={false}
            autoComplete="off" autoCapitalize="off" autoCorrect="off" aria-describedby="regex-pattern-note"
            onChange={(event) => edit(event.target.value, setPattern, regexPatternLimit, 'Pattern exceeds the 4 KiB limit.')} />
          <p className="inspector-note" id="regex-pattern-note">Enter a JavaScript pattern without surrounding slashes. An empty pattern matches at zero-width positions.</p>

          <fieldset>
            <legend className="inspector-label">Flags</legend>
            <div className="regex-flags">
              {regexFlags.map(([flag, label]) => (
                <label key={flag}>
                  <input type="checkbox" checked={flags.includes(flag)} onChange={(event) => {
                    clearResult()
                    setFlags(event.target.checked ? flags + flag : flags.replace(flag, ''))
                  }} />
                  <code>{flag}</code> <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="regex-control-row">
            <label className="regex-mode">
              <input type="checkbox" checked={replace} onChange={(event) => {
                clearResult()
                setReplace(event.target.checked)
              }} /> Find and replace
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label className="inspector-label" htmlFor="regex-example">Example</label>
                <select className="inspector-input" id="regex-example" value={exampleId} onChange={(event) => setExampleId(event.target.value)}>
                  {regexExamples.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
                </select>
              </div>
              <button className="button button-outline" type="button" onClick={() => {
                clearResult()
                setPattern(example.pattern)
                setFlags(example.flags)
                setTestText(example.text)
                setReplacement('')
                setReplace(false)
              }}>Load example</button>
            </div>
          </div>
          <p className="inspector-note">{example.note}</p>
          {replace && (
            <div>
              <label className="inspector-label" htmlFor="regex-replacement">Replacement <span className="json-meta">· 64 KiB limit</span></label>
              <textarea className="inspector-input regex-source" id="regex-replacement" rows={2} value={replacement}
                spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off" aria-describedby="regex-replacement-note"
                onChange={(event) => edit(event.target.value, setReplacement, regexTextLimit, 'Replacement exceeds the 64 KiB limit.')} />
              <p className="inspector-note" id="regex-replacement-note">Use <code>$&amp;</code> for the full match, <code>$1</code> for a numbered group, or <code>$&lt;name&gt;</code> for a named group.</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button className="button button-primary" type="submit" disabled={busy}><Play size={15} aria-hidden="true" /> Run pattern</button>
            {busy && <button className="button button-outline" type="button" onClick={() => {
              clearResult()
              setFeedback('Run cancelled.')
            }}><Square size={15} aria-hidden="true" /> Cancel run</button>}
            <button className="button button-outline" type="button" onClick={() => {
              clearResult()
              setPattern('')
              setTestText('')
              setReplacement('')
              setFlags('g')
              setReplace(false)
            }}><Trash2 size={15} aria-hidden="true" /> Clear</button>
          </div>
        </div>

        <p className="json-privacy"><LockKeyhole size={15} aria-hidden="true" /> Patterns and text stay in this browser tab.</p>
        {busy && <p className="json-feedback" role="status">Running locally…</p>}
        {feedback && <p className="json-feedback" role="status">{feedback}</p>}
        {error && <p className="json-feedback json-error regex-error" role="alert">{error}</p>}

        <div className="json-panels">
          <section className="workspace-panel min-w-0">
            <div className="panel-heading json-panel-heading">
              <div><label htmlFor="regex-text">Test text</label><p className="json-meta">{count.format(regexByteSize(testText))} B · 64 KiB limit</p></div>
            </div>
            <div className="json-editor regex-editor">
              <textarea className="json-editor-layer regex-source" id="regex-text" value={testText} spellCheck={false}
                autoComplete="off" autoCapitalize="off" autoCorrect="off" placeholder="Enter sample text"
                onChange={(event) => edit(event.target.value, setTestText, regexTextLimit, 'Test text exceeds the 64 KiB limit.')} />
            </div>
          </section>
          <section className="workspace-panel min-w-0" aria-labelledby="regex-results-title">
            <div className="panel-heading json-panel-heading">
              <div><h2 id="regex-results-title">Results</h2>
                {result && <p className="json-meta" role="status">{count.format(result.matches.length)}{result.moreMatches ? '+' : ''} {result.matches.length === 1 ? 'match' : 'matches'}</p>}
              </div>
              <button className="button button-outline" type="button"
                disabled={!result || (replace ? result.preview === undefined : result.matches.length === 0)}
                onClick={() => void copyResults()}><Copy size={15} aria-hidden="true" /> Copy results</button>
            </div>
            {result ? (
              <>
                <HighlightedText text={testText} matches={result.matches} selected={selectedMatch} />
                {result.moreMatches && <p className="regex-panel-note inspector-note">Only the first 1,000 matches are shown.</p>}
                {result.matches.length > 0 && <MatchDetails matches={result.matches} selected={selectedMatch} onSelect={setSelectedMatch} />}
                {replace && (
                  <div className="regex-match-details">
                    <h3>Replacement preview</h3>
                    {result.previewError
                      ? <p className="json-feedback json-error" role="alert">{result.previewError}</p>
                      : <textarea className="inspector-input regex-source" aria-label="Replacement preview" value={result.preview ?? ''} readOnly rows={6} />}
                  </div>
                )}
              </>
            ) : <p className="regex-panel-note inspector-note">Run a pattern to highlight matches and inspect their positions.</p>}
          </section>
        </div>
      </form>
    </div>
  )
}
