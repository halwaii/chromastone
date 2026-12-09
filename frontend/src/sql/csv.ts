import { byteLength, sqlLimits } from './protocol.ts'
import type { Cell, Grid } from './protocol.ts'

export function* readCsv(text: string, check: () => void): Generator<string[]> {
  let index = 0
  let row: string[] = []
  let fields = 0
  while (index < text.length) {
    if (!(fields++ % 128)) check()
    let value = ''
    if (text[index] === '"') {
      let start = ++index
      for (;;) {
        const end = text.indexOf('"', start)
        if (end < 0) throw new Error('CSV contains an unclosed quoted field.')
        if (end - index > sqlLimits.valueBytes) throw new Error('A CSV field is too large.')
        value += text.slice(start, end)
        index = end + 1
        if (text[index] !== '"') break
        value += '"'
        index++
        start = index
        if (value.length > sqlLimits.valueBytes) throw new Error('A CSV field is too large.')
      }
      if (index < text.length && !',\r\n'.includes(text[index])) {
        throw new Error('CSV contains text after a closing quotation mark.')
      }
    } else {
      const start = index
      while (index < text.length && !',\r\n'.includes(text[index])) {
        if (text[index] === '"') throw new Error('CSV quotation marks must be inside a quoted field.')
        index++
      }
      value = text.slice(start, index)
    }
    if (byteLength(value) > sqlLimits.valueBytes || value.includes('\0')) throw new Error('A CSV field is too large or contains a null byte.')
    row.push(value)
    if (row.length > sqlLimits.csvColumns) throw new Error(`CSV supports up to ${sqlLimits.csvColumns} columns.`)
    if (text[index] === ',') {
      if (++index < text.length) continue
      if (row.length === sqlLimits.csvColumns) throw new Error(`CSV supports up to ${sqlLimits.csvColumns} columns.`)
      row.push('')
    } else if (text[index++] === '\r' && text[index] === '\n') {
      index++
    }
    yield row
    row = []
  }
}

const asciiLower = (value: string) => value.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

export function csvColumnNames(header: string[]): string[] {
  const used = new Set<string>()
  return header.map((name, index) => {
    const base = name.trim() || `column_${index + 1}`
    if (byteLength(base) > 120) throw new Error('CSV column names can be up to 120 UTF-8 bytes.')
    let candidate = base
    for (let suffix = 2; used.has(asciiLower(candidate)); suffix++) candidate = `${base}_${suffix}`
    used.add(asciiLower(candidate))
    return candidate
  })
}

function csvField(value: string): string {
  // Neutralize spreadsheet formulas, including formulas preceded by whitespace.
  const first = value.charCodeAt(0)
  // eslint-disable-next-line no-control-regex -- Spreadsheet importers can ignore leading controls.
  const formula = /^[\s\u0000-\u0020\u007F-\u009F]*[=+\-@＝＋－＠]/u.test(value)
  const safe = formula || first < 32 || (first >= 127 && first <= 159) ? "'" + value : value
  return `"${safe.replaceAll('"', '""')}"`
}

export function displayCell(value: Cell): string {
  if (value === null) return 'NULL'
  if (typeof value !== 'object') return String(value)
  return value.type === 'blob' ? `base64:${value.base64}` : value.value
}

export function gridToCsv(grid: Grid): string {
  return [grid.columns.map(csvField).join(','), ...grid.rows.map((row) => row.map((value) =>
    typeof value === 'number' ? String(value) : csvField(displayCell(value))).join(','))].join('\r\n') + '\r\n'
}

export function gridToJson(grid: Grid): string {
  // Preserve duplicate column names and distinguish SQL NULL, BLOB and large integers.
  return JSON.stringify(grid, null, 2)
}
