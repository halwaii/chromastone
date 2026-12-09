import assert from 'node:assert/strict'
import test from 'node:test'
import initialize from '@sqlite.org/sqlite-wasm'
import { csvColumnNames, gridToCsv, gridToJson, readCsv } from '../src/sql/csv.ts'
import { SqlEngine } from '../src/sql/engine.ts'
import { quoteIdentifier, sqlLimits } from '../src/sql/protocol.ts'
import { sqlExamples } from '../src/sql/sample.ts'

const sqlite = await initialize({ wasmMemory: new WebAssembly.Memory({ initial: 128, maximum: 1024 }) })
const buffer = (text) => new TextEncoder().encode(text).buffer

function fixture(t, kind = 'empty') {
  const db = new SqlEngine(sqlite)
  t.after(() => db.close())
  const schema = db.replace(kind)
  return { db, schema }
}

function query(db, sql) {
  const result = db.execute(sql).statements[0]
  assert.equal(result.error, undefined)
  return result.grid.rows
}

test('starts real SQLite WASM with a relational sample and aggregate examples', (t) => {
  const { db, schema } = fixture(t, 'sample')
  assert.deepEqual(schema.relations.map(({ name }) => name), ['customers', 'order_items', 'orders', 'products'])
  assert.deepEqual(schema.relations[1].columns.slice(0, 2), [
    { name: 'order_id', type: 'INTEGER', primaryKey: 1 }, { name: 'product_id', type: 'INTEGER', primaryKey: 2 },
  ])
  assert.equal(db.dirty, false)
  const sales = query(db, sqlExamples[0].sql)
  assert.deepEqual(sales[0], ['Theo Park', 2, 149])
  assert.deepEqual(query(db, sqlExamples[2].sql), [['Jo Vega', 'Quito']])
  assert.match(db.execute(`INSERT INTO orders VALUES (999,999,'2026-01-01')`).statements[0].error, /foreign key/i)
  assert.equal(db.preview('customers').rows.length, 6)
})

test('executes batches incrementally, refreshes schema, and stops at an error without undoing earlier statements', (t) => {
  const { db, schema } = fixture(t)
  assert.deepEqual(schema.relations, [])
  const sql = `CREATE TABLE "user""table"(id INTEGER PRIMARY KEY, value TEXT);
    INSERT INTO "user""table" VALUES (1,'semi;colon'),(2,'old');
    UPDATE "user""table" SET value='fresh' WHERE id=1 RETURNING value;
    DELETE FROM "user""table" WHERE id=2;
    SELECT * FROM missing;
    INSERT INTO "user""table" VALUES (3,'not reached');`
  const batch = db.execute(sql)
  assert.equal(batch.statements.length, 5)
  assert.deepEqual(batch.statements.map(({ affected }) => affected), [undefined, 2, 1, 1, undefined])
  assert.deepEqual(batch.statements[2].grid.rows, [['fresh']])
  assert.match(batch.statements[4].error, /no such table/i)
  assert.equal(db.dirty, true)
  assert.equal(db.schemaChanged, true)
  assert.equal(db.schema().relations[0].name, 'user"table')
  assert.deepEqual(db.preview('user"table').rows, [[1, 'fresh']])
  assert.equal(db.execute('BEGIN; CREATE VIEW reviewed AS SELECT 1 AS ok').openTransaction, true)
  assert.throws(() => db.exportDatabase(), /transaction/)
  assert.equal(db.execute('ROLLBACK; -- ignore the trailing comment').openTransaction, false)
  assert.equal(db.schema().relations.some(({ name }) => name === 'reviewed'), false)
})

test('preserves NULL, duplicate names, large integers and BLOBs and safely exports CSV', (t) => {
  const { db } = fixture(t)
  const grid = db.execute(`SELECT NULL AS value, CAST(9223372036854775807 AS INTEGER) AS value,
    x'00ff' AS blob, 1.25 AS real, '  =2+2' AS formula, 'a"b' AS quoted`).statements[0].grid
  assert.deepEqual(grid.columns.slice(0, 2), ['value', 'value'])
  assert.deepEqual(grid.rows[0], [null, { type: 'integer', value: '9223372036854775807' },
    { type: 'blob', base64: 'AP8=' }, 1.25, '  =2+2', 'a"b'])
  assert.deepEqual(JSON.parse(gridToJson(grid)), grid)
  assert.ok(gridToCsv(grid).includes(`"NULL","9223372036854775807","base64:AP8=",1.25,"'  =2+2","a""b"`))
  assert.equal(gridToCsv({ columns: ['@name'], rows: [['\0=1'], [-2]], truncated: false }),
    `"'@name"\r\n"'\0=1"\r\n-2\r\n`)
})

test('imports CSV with quotes, embedded newlines and safe identifiers in an atomic transaction', (t) => {
  const { db } = fixture(t)
  const csv = '\uFEFFName,name,,Note,Label\r\n"Ada, B.","He said ""hi""",,"two\r\nlines","SQL-like value: SELECT 1;"\r\n'
  assert.deepEqual([...readCsv('a,b,c\n1,2,', () => {})], [['a', 'b', 'c'], ['1', '2', '']])
  assert.deepEqual(csvColumnNames(['a', 'A', 'a_2', '']), ['a', 'A_2', 'a_2_2', 'column_4'])
  const name = 'local"data'
  const imported = db.importCsv(name, buffer(csv))
  assert.equal(imported.rows, 1)
  assert.deepEqual(imported.schema.relations[0].columns.map(({ name, type }) => [name, type]), [
    ['Name', 'TEXT'], ['name_2', 'TEXT'], ['column_3', 'TEXT'], ['Note', 'TEXT'], ['Label', 'TEXT'],
  ])
  assert.deepEqual(query(db, `SELECT * FROM ${quoteIdentifier(name)}`), [
    ['Ada, B.', 'He said "hi"', '', 'two\r\nlines', 'SQL-like value: SELECT 1;'],
  ])
  assert.throws(() => db.importCsv('bad', buffer('a,b\n1,2\n3')), /does not match/)
  assert.throws(() => db.importCsv('bad', buffer('a,b\n1,"unterminated')), /unclosed/)
  assert.throws(() => db.importCsv('bad', new Uint8Array([0xff]).buffer), /UTF-8/)
  assert.throws(() => db.importCsv('bad', buffer('a\n' + 'v\n'.repeat(sqlLimits.csvRows + 1))), /data rows/)
  assert.throws(() => db.importCsv('bad', buffer('a,'.repeat(sqlLimits.csvColumns) + 'b\n')), /64 columns/)
  assert.deepEqual(db.schema().relations.map(({ name }) => name), ['local"data'])
})

test('validates SQLite imports and round-trips exported sample and empty databases', (t) => {
  const { db } = fixture(t, 'sample')
  const exported = db.exportDatabase()
  assert.equal(new TextDecoder().decode(exported.slice(0, 16)), 'SQLite format 3\0')
  assert.deepEqual(query(db, 'SELECT COUNT(*) FROM customers'), [[6]])
  assert.throws(() => db.replace('empty', buffer('plain text')), /valid SQLite/)
  assert.throws(() => db.replace('empty', exported.slice(0, 100)), /page layout/)
  const corrupt = exported.slice(0)
  new Uint8Array(corrupt)[100] = 0
  assert.throws(() => db.replace('empty', corrupt), /malformed|integrity|corrupt/i)
  assert.throws(() => db.replace('empty', new ArrayBuffer(sqlLimits.databaseBytes + 1)), /10 MiB/)
  assert.deepEqual(query(db, 'SELECT COUNT(*) FROM customers'), [[6]])
  assert.equal(db.replace('empty').relations.length, 0)
  assert.equal(db.replace('empty', db.exportDatabase()).relations.length, 0)
  assert.equal(db.replace('empty', exported).relations.length, 4)
  assert.deepEqual(query(db, 'SELECT COUNT(*) FROM order_items'), [[14]])
})

test('enforces input, statement, result rows, result bytes and database growth budgets', (t) => {
  const { db } = fixture(t)
  assert.throws(() => db.execute('é'.repeat(sqlLimits.queryBytes)), /64 KiB/)
  const capped = db.execute('SELECT 1; '.repeat(21))
  assert.equal(capped.statements.filter((row) => !row.error).length, 20)
  assert.match(capped.statements[20].error, /at most 20/)
  const many = 'WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<700) SELECT x FROM n;'
  const batch = db.execute(many.repeat(2))
  assert.equal(batch.statements[0].grid.rows.length, 700)
  assert.equal(batch.statements[1].grid.rows.length, 300)
  assert.equal(batch.statements[1].grid.truncated, true)
  const large = db.execute('WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<12) SELECT hex(zeroblob(200000)) FROM n;')
  assert.equal(large.statements[0].grid.truncated, true)
  assert.ok(Buffer.byteLength(JSON.stringify(large)) <= sqlLimits.resultBytes)
  db.execute('CREATE TABLE growth(data BLOB)')
  const growing = db.execute(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<100)
    INSERT INTO growth SELECT zeroblob(131072) FROM n;`)
  assert.match(growing.statements[0].error, /full/i)
  assert.equal(db.exportDatabase().byteLength <= sqlLimits.databaseBytes, true)
})

test('blocks attachment, external files, extensions, temporary schemas and virtual tables', (t) => {
  const { db } = fixture(t)
  for (const source of ["ATTACH DATABASE ':memory:' AS extra", 'PRAGMA writable_schema=ON',
    "VACUUM INTO 'external.sqlite'", "SELECT load_extension('example')", 'CREATE TEMP TABLE t(x)',
    'CREATE VIRTUAL TABLE t USING fts5(x)', "SELECT * FROM json_each('[1,2]')"]) {
    assert.match(db.execute(source).statements[0].error, /authoriz|prohibit|no such table|no such function|virtual table|too many attached/i, source)
  }
  assert.deepEqual(query(db, 'SELECT 7'), [[7]])
})
