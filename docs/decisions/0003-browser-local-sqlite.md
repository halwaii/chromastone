# ADR 0003 · Browser-local SQLite Playground

Status: implemented for review. Production builds default to unreleased. The owner approved this milestone before persistent infrastructure and authentication.

## Engine and lifecycle

SQL Playground uses SQLite 3.54.1 through the exact npm dependency `@sqlite.org/sqlite-wasm@3.54.1-build1`. We evaluated MIT-licensed sql.js. Its simpler database API supports stepped statements, while the official SQLite package exposes SQLite’s authorizer, parser tail, progress handler, connection limits, and deserialization controls through typed bindings. The npm package declares Apache-2.0 for its wrapper. SQLite itself is public domain, and the bundled Emscripten glue carries its upstream MIT/NCSA notice. [SQLite WASM package](https://github.com/sqlite/sqlite-wasm) · [SQLite WASM C interface](https://sqlite.org/wasm/doc/trunk/api-c-style.md) · [sql.js](https://github.com/sql-js/sql.js)

The production UI uses a build flag. Opening the enabled tool lazily imports the React view and starts a dedicated module worker. The worker initializes SQLite from a same-origin Vite asset and holds the active `:memory:` connection. The typed protocol allows one in-flight operation and covers initialization, query, schema, preview, sample and empty replacement, import, and export. The file inputs pass local blobs to the worker, which checks size before reading them. The Go app serves static assets and has no SQL execution endpoint. Its `wasm-unsafe-eval` CSP token is scoped to the hashed SQL worker script response. The document and other asset policies stay self-only for script execution. Chromium coverage exercises both Vite and Go-served production. [CSP `script-src`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src)

The worker prepares one statement at a time with SQLite’s parser, follows the unconsumed SQL tail, and steps rows incrementally. Failure stops the batch and keeps the outcomes of earlier statements. SQLite’s transaction and conflict rules determine which writes persist. DML reports direct row changes where SQLite provides them. Result collection stops at row or byte limits. Read-only statements can finish early once a limit is observed, while writes with `RETURNING` continue to a terminal SQLite status. Statements are finalized on each path. The explorer quotes identifiers, refreshes after writes, and previews at most 20 rows. The dialect is SQLite. PostgreSQL and MySQL syntax and server features are outside the scope.

The worker’s SQLite progress handler checks a deadline just before the five-second UI watchdog. An interrupt can return completed statement outcomes and keep the current connection when it arrives in time. The watchdog terminates any unresponsive worker. Explicit cancellation also terminates the worker immediately. Both termination paths discard the previous database and initialize a fresh sample. The UI reports the loss, and the editor and current visit’s history remain available after recovery. Leaving the tool or reloading clears the entire session. Database creation and file replacement require confirmation when changes are present. A failed import keeps the previous connection if the worker remains responsive.

## Safety and budgets

The worker disables optional OPFS and browser storage VFSes before bootstrap. SQLite disables trusted-schema and extension loading, limits attachments to zero, and enables defensive mode and foreign keys. The authorizer blocks user PRAGMAs, attachments, temporary schemas, virtual-table changes, and file or extension functions. The user statement parser also uses `SQLITE_PREPARE_NO_VTAB`. This excludes table-valued virtual features such as `json_each` for now. Internal metadata and export code use specific controlled PRAGMAs. SQLite temporary working data is kept in memory, and no external filesystem or network capability is supplied to SQL.

| Limit | Default |
| --- | --- |
| Standalone SQLite file and active database growth | 10 MiB, with SQLite `max_page_count` based on page size |
| CSV file | 5 MiB, 25,000 records after the header, 64 columns |
| SQL source | 64 KiB UTF-8 and 20 executable statements per run |
| Execution | Five-second main-thread watchdog, with an earlier in-worker progress deadline |
| SQLite WASM linear memory | 64 MiB maximum |
| SQLite string, BLOB, and row length | 512 KiB, with additional column and statement-complexity limits |
| Response | 1,000 captured rows per run and a 2 MiB JSON-equivalent budget including reserved schema and outcome metadata |
| Explorer | Up to 80 tables or views, 64 columns per relation, and bounded metadata and previews |
| Query history | 25 entries in memory |

The 64 MiB ceiling bounds WASM linear memory. The browser also allocates buffers, strings, bounded result copies, and DOM elements outside that ceiling. The UI paginates captured rows and renders one statement’s table at a time. Results display as text. Truncated results report the number displayed. SQL authorizer and resource controls limit intended engine capabilities. Browser and SQLite updates remain part of maintenance, especially for malformed imported files.

## File handling and privacy

SQLite import checks the file signature, size and page layout, and runs `quick_check` on the candidate connection before replacement. Import expects a standalone rollback-journal-format file. A database using WAL must be checkpointed and converted to rollback-journal format before import. CSV parsing handles UTF-8, quoted fields, embedded newlines, and escaped quotes. Blank headers receive names and duplicates are suffixed. Identifiers are quoted, values are bound as parameters, and CSV import is atomic inside its own transaction. All CSV values are `TEXT`, including empty fields. CSV import and SQLite export require the current SQL transaction to be closed.

JSON results export positional arrays to retain duplicate column names. It preserves JSON numbers, strings and nulls and tags BLOBs as Base64 and large integers as decimal strings. CSV uses `NULL` for nulls, `base64:` for BLOBs, and apostrophe-prefixed text for formula-sensitive headers or cells. The prefix intentionally alters those fields for spreadsheet safety. Result exports include the bounded captured rows across all pages of the selected result. The complete database download is a distinct SQLite file.

Queries, files, filenames, schema, results, and errors stay in the browser. No browser storage persists them. Downloads and clipboard copies require user action. Production analytics may emit `sql_open` after opening the available tool. It keeps the existing origin, collector, website ID, Do Not Track, Global Privacy Control, and opt-out behavior. Browser tests intercept the collector locally and assert the fixed payload.

## Release

1. Keep `VITE_SQL_PLAYGROUND_ENABLED` unset or `false` in production until the owner approves the separate release. Vite development enables the tool by default. The production build gate applies to navigation, worker startup, and analytics.
2. On an isolated release candidate, build with `VITE_SQL_PLAYGROUND_ENABLED=true` or run `docker build --build-arg VITE_SQL_PLAYGROUND_ENABLED=true -t chromastone:sql-candidate .` from the repository root. On Railway, set that variable only for the approved release and rebuild the Docker image. API Runner has its own runtime flag and stays disabled until separately approved. [Railway Docker build arguments](https://docs.railway.com/builds/dockerfiles)
3. Confirm the published worker CSP and same-origin `application/wasm` asset. Run a sample query and a local import/export round trip. Check `sql_open` with the existing analytics privacy controls and confirm that the disabled build shows Coming Soon and makes no worker request.
4. To roll back, unset `VITE_SQL_PLAYGROUND_ENABLED` or set it to `false`, and rebuild and redeploy only with owner approval.
