import { useLayoutEffect, useMemo, useRef } from 'react'

const syntax = /("(?:[^"\\\r\n]|\\.)*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)|(\b(?:true|false|null)\b)|([{}[\],:])/g
const highlightLimit = 24 * 1024

function highlight(value: string) {
  if (value.length > highlightLimit) return null
  const parts = []
  let end = 0
  let matches = 0
  for (const match of value.matchAll(syntax)) {
    if (++matches > 2200) return null
    const index = match.index
    parts.push(value.slice(end, index))
    end = index + match[0].length
    const kind = match[1]
      ? /^\s*:/.test(value.slice(end)) ? 'key' : 'string'
      : match[2] ? 'number' : match[3] ? 'literal' : 'punctuation'
    parts.push(<span className={`json-token-${kind}`} key={index}>{match[0]}</span>)
  }
  parts.push(value.slice(end), '\n')
  return parts
}

export function JsonEditor({ id, value, onChange, placeholder, invalid }: {
  id: string
  value: string
  onChange?: (value: string) => void
  placeholder: string
  invalid?: boolean
}) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const backdrop = useRef<HTMLPreElement>(null)
  const colored = useMemo(() => highlight(value), [value])

  function synchronizeScroll() {
    if (!textarea.current || !backdrop.current) return
    backdrop.current.scrollTop = textarea.current.scrollTop
    backdrop.current.scrollLeft = textarea.current.scrollLeft
  }
  useLayoutEffect(synchronizeScroll, [colored])

  return (
    <div className={`json-editor ${colored && value ? 'json-colored' : ''}`}>
      {colored && <pre ref={backdrop} aria-hidden="true" className="json-editor-layer">{colored}</pre>}
      <textarea id={id} ref={textarea} className="json-editor-layer" value={value}
        onChange={onChange && ((event) => onChange(event.target.value))} onScroll={synchronizeScroll}
        readOnly={!onChange} placeholder={placeholder} aria-invalid={invalid || undefined}
        spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off" wrap="off" />
    </div>
  )
}
