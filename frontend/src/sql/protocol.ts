export const sqlLimits = {
  databaseBytes: 10 * 1024 * 1024,
  csvBytes: 5 * 1024 * 1024,
  queryBytes: 64 * 1024,
  executionMs: 5000,
  resultRows: 1000,
  resultBytes: 2 * 1024 * 1024,
  statements: 20,
  history: 25,
  previewRows: 20,
  csvRows: 25_000,
  csvColumns: 64,
  sqliteColumns: 128,
  valueBytes: 512 * 1024,
  wasmMemory: 64 * 1024 * 1024,
} as const

export type Cell = string | number | null |
  { type: 'blob'; base64: string } | { type: 'integer' | 'real'; value: string }

export interface Grid {
  columns: string[]
  rows: Cell[][]
  truncated: boolean
}

export interface StatementResult {
  number: number
  duration: number
  grid?: Grid
  affected?: number
  error?: string
}

export interface Batch {
  statements: StatementResult[]
  duration: number
  openTransaction: boolean
}

export interface Relation {
  name: string
  type: 'table' | 'view'
  columns: { name: string; type: string; primaryKey: number }[]
  incomplete: boolean
}

export interface Schema {
  relations: Relation[]
  incomplete: boolean
}

export type Command =
  | { kind: 'init' | 'sample' | 'empty' | 'schema' | 'export' }
  | { kind: 'query'; sql: string }
  | { kind: 'preview'; name: string }
  | { kind: 'import-db'; file: Blob }
  | { kind: 'import-csv'; file: Blob; name: string }

export interface Job { id: number; command: Command }

export type Reply = { id: number; dirty: boolean; schema?: Schema } & (
  | { kind: 'ready' | 'schema' }
  | { kind: 'query'; batch: Batch }
  | { kind: 'preview'; name: string; grid: Grid }
  | { kind: 'import-csv'; rows: number; name: string }
  | { kind: 'export'; bytes: ArrayBuffer }
  | { kind: 'error'; message: string }
)

const encoder = new TextEncoder()
export const byteLength = (value: string) => encoder.encode(value).byteLength

export function quoteIdentifier(value: string): string {
  if (!value || value.includes('\0')) throw new Error('A SQLite identifier must have a name and cannot contain a null byte.')
  return `"${value.replaceAll('"', '""')}"`
}
