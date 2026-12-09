import { useLayoutEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import { sqlLimits } from './protocol'

const tokens = /(--[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\])|\b(\d+(?:\.\d+)?)\b|\b([a-z_]\w*)\b/gi
const keywords = new Set('select distinct from where and or not null as join inner left right outer full cross on using group by having order asc desc limit offset union all intersect except with recursive values insert into update set delete returning create table view index trigger alter drop primary key foreign references unique default check begin commit rollback savepoint release case when then else end is in between like exists over partition cast explain'.split(' '))

export function SqlEditor({ value, onChange, editor, run }: {
  value: string; onChange: (value: string) => void; editor: RefObject<HTMLTextAreaElement | null>; run: () => void
}) {
  const numbers = useRef<HTMLPreElement>(null)
  const highlight = useRef<HTMLPreElement>(null)
  const lines = useMemo(() => Array.from({ length: value.split('\n').length }, (_, index) => index + 1).join('\n') + '\n', [value])
  const colored = useMemo(() => {
    if (value.length > 24 * 1024) return null
    const parts = []
    let end = 0
    let count = 0
    for (const match of value.matchAll(tokens)) {
      if (++count > 2400) return null
      const kind = match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'number' :
        keywords.has(match[0].toLowerCase()) ? 'keyword' : null
      if (!kind) continue
      parts.push(value.slice(end, match.index), <span key={match.index} className={`sql-token-${kind}`}>{match[0]}</span>)
      end = match.index + match[0].length
    }
    return [...parts, value.slice(end), '\n']
  }, [value])

  function syncScroll() {
    if (!editor.current) return
    if (numbers.current) numbers.current.scrollTop = editor.current.scrollTop
    if (highlight.current) {
      highlight.current.scrollTop = editor.current.scrollTop
      highlight.current.scrollLeft = editor.current.scrollLeft
    }
  }
  useLayoutEffect(syncScroll)

  return <div className="sql-editor">
    <pre ref={numbers} className="sql-line-numbers" aria-hidden="true">{lines}</pre>
    <div className={`sql-editor-input${colored ? ' sql-editor-colored' : ''}`}>
      {colored && <pre ref={highlight} aria-hidden="true">{colored}</pre>}
      <textarea ref={editor} id="sql-query" value={value} maxLength={sqlLimits.queryBytes} spellCheck={false} wrap="off"
        aria-describedby="sql-shortcut" autoComplete="off" autoCapitalize="off" autoCorrect="off"
        onScroll={syncScroll} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run() }
        }} />
    </div>
  </div>
}
