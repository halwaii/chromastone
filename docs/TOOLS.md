# Workspace tools

## Webhook Inspector

Open the workspace, create an endpoint or connect with an endpoint ID and management token, then send a request to the webhook URL. Select a capture to inspect its details.

Open **Send an example request** beneath the generated webhook URL for a synthetic first capture. Save the endpoint ID and token securely if you need to reconnect. **Forget locally** removes the connection from the workspace. The running server endpoint remains active. The public `/privacy` page explains browser-local processing, webhook retention, management tokens, and hosting logs.

The inspector keeps endpoint credentials in workspace memory until you reload or leave the workspace. The token is masked by default. Use **Reveal token** or **Copy token** and save it in a secure place if you need to reconnect. **Forget locally** removes the connection without revoking the endpoint. Request details display valid JSON in a formatted view with a raw toggle. **Copy body** copies the original text, or Base64 for binary data.

## JSON Studio

Open **JSON Studio** in the workspace. Paste JSON, import a UTF-8 file, or load the example. Choose **Format**, **Minify**, or **Validate**. The formatted or minified result can be copied or downloaded as `chromastone.json`. Use **Compare** to inspect structural changes between two inputs. The workspace displays input and output sizes in UTF-8 bytes.

JSON Studio processes data in a local browser worker and keeps the editor in memory. It works with the backend stopped. Formatting preserves numeric spelling and precision. Comparison ignores object key order and compares duplicate keys by occurrence. Arrays are compared by index, strings by their decoded value, and numbers by their original spelling, so `1` and `1.0` differ.

Each input can be up to 256 KiB, with at most 128 levels of nesting and 30,000 values. Formatting stops if the output exceeds 524,288 UTF-16 code units. Large editors display plain text to keep typing responsive. Comparison shows up to 300 changed paths, with shortened previews for large values.

## JWT Debugger

Open **JWT Debugger** in the workspace. Paste a compact three-segment JWT or load the dummy example, then inspect the syntax-highlighted header, payload, and standard claims. Temporal claims show UTC timestamps and relative status according to the browser clock. The decoded JSON preserves the original numeric tokens, including large integers.

For optional signature verification, explicitly select **HS256**, **HS384**, or **HS512**, enter the shared UTF-8 secret, and choose **Verify signature**. Web Crypto needs a secure context such as HTTPS or localhost. An unsecured token can be decoded for inspection, but `alg:none` is rejected for verification. A signature match establishes that the entered secret matches the signature. Issuer, audience, permissions, time claims, and key strength still require application policy.

The debugger keeps up to 32 KiB of compact token text and 4 KiB of UTF-8 secret in page memory. It clears them when the debugger is left or the page reloads. It never contacts a token-supplied URL or sends input to Go. Copying decoded JSON is an explicit clipboard action. Encrypted JWTs and asymmetric signature verification are outside the current scope.

## Encoding Toolkit

Open **Encoding Toolkit** to convert UTF-8 text with Base64, Base64URL, URL component escapes, or hexadecimal. Choose **Encode** or **Decode**, then copy the result or select **Swap** to reverse the direction. The editor accepts up to 256 KiB, shows UTF-8 byte counts, and keeps input and output in page memory. Conversions run in a local worker and work with the backend stopped. Clipboard writes require an explicit copy action.

Base64 needs standard padding where required. Base64URL produces unpadded output and accepts correctly padded input. Both reject whitespace and require decoded bytes to be valid UTF-8. Hexadecimal accepts pairs of digits without spaces or prefixes. URL decoding treats `+` as a literal plus.

Select **SHA-256**, **SHA-384**, or **SHA-512** to generate a lowercase hexadecimal digest using Web Crypto on HTTPS or localhost. Hashes cannot be reversed. Encoding changes representation, and encryption protects data using a key.

## Regex Playground

Open **Regex Playground**, enter a pattern without surrounding slashes, select flags, and choose **Run pattern**. Inspect highlighted matches, zero-based UTF-16 positions with exclusive ends, and numbered or named capture groups. Enable **Find and replace** to preview JavaScript replacement strings such as `$&`, `$1`, `$<name>`, `$$`, and the prefix and suffix tokens. **Copy results** copies the preview in replace mode or the displayed matches as newline-separated text in find mode. [JavaScript `exec()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/exec) · [Replacement syntax](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/replace)

The playground uses the browser's JavaScript regex engine with `g`, `i`, `m`, `s`, `u`, and `y`. Without `g`, it returns at most one match. With `y`, the first match must start at position zero, and with `gy`, later matches must start at the previous match's end, advancing after an empty match. Empty matches advance by a Unicode code point with `u` and by a UTF-16 code unit otherwise. Other regex engines can interpret the same pattern differently.

The examples find common ASCII email shapes, hyphenated UUIDs, dates in YYYY-MM-DD form, and dotted IPv4 shapes. They do not establish deliverability, validate UUID version or variant bits, check calendar dates, or enforce the 0–255 IPv4 group range.

Processing stays in a browser worker with a one-second timeout. The tool accepts 4 KiB of pattern text and 64 KiB each for test text and replacement, measured in UTF-8. It shows up to 1,000 matches, can omit capture values when their display budget is exhausted, and withholds previews for incomplete results or output above 256 KiB. Clipboard writes require an explicit copy action.

## Cron Builder

Open **Cron Builder** to edit a schedule visually, enter a five-field expression, or start from a preset. The fields are minute (0–59), hour (0–23), day of month (1–31), month (1–12), and day of week (0–7). Sunday is both 0 and 7. Month and weekday names use case-insensitive three-letter abbreviations. Use `*` for all values, commas for lists, ascending hyphenated ranges, and slash steps on wildcards or ranges. Steps start at the first value of the wildcard or range and must be positive and within the field width. Wildcards mixed into lists, wrapping ranges, macros, Quartz modifiers, seconds, and year fields are unsupported. [Unix crontab syntax](https://man7.org/linux/man-pages/man5/crontab.5.html)

When day of month and day of week are both explicit, either day field can match. When either starts with `*`, including a step such as `*/2`, both fields must match. Minute, hour, and month must always match. Real calendar dates govern month lengths and leap years.

**Preview schedule** shows up to ten executions strictly after the current time, in UTC or the browser's timezone. In local time, missing wall-clock minutes are skipped and repeated minutes are shown at both offsets. A deployed scheduler may apply its own DST policy. The preview searches 18,300 days and has a two-second worker deadline. Expressions are limited to 256 ASCII characters. Processing stays in the current browser view.

## API Runner Browser Mode

Open **API Runner** in `npm run dev` or a Go-served production build. Select **Browser Mode**, enter a URL for an API that permits your site’s origin, and send the request. Use HTTPS for production destinations. HTTP and local-network requests remain subject to the browser’s mixed-content and network permissions.

For an API you control, return `Access-Control-Allow-Origin` for the frontend origin. Handle `OPTIONS` preflights with the allowed methods and requested headers, including `Authorization` when needed. Use `Access-Control-Expose-Headers` for additional response headers. Browsers can report CORS, failed preflight, DNS, TLS, redirects, and connectivity through the same Fetch error. A blocked response can still follow a request that reached the server. Use **Export cURL** when you need a non-browser client. [CORS guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)

Browser Mode waits up to 15 seconds and allows one active request. The composer caps the body at 256 KiB, the URL at 4 KiB, and headers at 128 rows and 16 KiB. It captures up to 1 MiB of browser-decoded response data and displays elapsed browser time and captured body size. The history stores 25 sanitized summaries in workspace memory. Browser requests go directly to the API, so Railway incurs no upstream API execution cost for this mode. Frontend asset delivery and the rest of the app still use hosting resources.

**Production:** After approval and merge, rebuild and deploy from `main`. Browser Mode is enabled when `VITE_API_RUNNER_DIRECT_ENABLED` is unset or `true`. Set it to `false` and rebuild for rollback. Keep `CHROMASTONE_RUNNER_ENABLED=false` in Railway. Open API Runner and confirm **Browser Mode** is selected and **Hosted Mode** displays **Coming Soon**. Verify a request against an API you control and check that the browser never calls `/api/runner/execute`.

## API Runner Hosted Mode (closed beta)

Hosted Mode is disabled by default. Use the [current authentication, quota and local beta setup](decisions/0005-hosted-runner-quotas.md#local-testing-and-configuration) before attempting a request. See the [authentication ADR](decisions/0004-github-authentication.md#setup-and-operations) for OAuth setup and rollback.

After configuring an isolated beta and signing in with an eligible account, select Hosted Mode, load the example, and send a request to an approved HTTPS fixture. Inspect the status, headers and body. To test capture, use a staging webhook URL on an approved public hostname. Localhost is outside the hosted destination policy.

Headers and credentials you enter, the full destination, and the body pass through the server. Use HTTPS for sensitive requests. The workspace keeps up to 25 sanitized summaries in memory. **Export cURL** can copy a redacted POSIX command or ask for confirmation before copying the full request. Upstream HTTP errors remain inspectable responses.

To disable, set `CHROMASTONE_RUNNER_ENABLED=false` or remove it, restart the backend, and reload the workspace. The same image and frontend build work in both modes. See the [runner contract, limits, and beta release checks](decisions/0002-secure-api-runner.md).

## SQL Playground

In `npm run dev`, open **SQL Playground** and run the sample sales query. The editor runs the current selection when it has one. Use **Run query**, **Ctrl+Enter**, or **Cmd+Enter**. Expand a table or view to inspect its columns or preview up to 20 rows. SQL Playground uses **SQLite SQL**. PostgreSQL and MySQL dialects are outside its scope.

Start with the fictional shop sample, create an empty database, or import a standalone `.sqlite` or `.db` file up to 10 MiB. CSV files up to 5 MiB use the first row for column names and store values as `TEXT` in a new table. The browser keeps the database and 25-query history in memory. Leaving or reloading the tool clears both. Cancel terminates the worker, discards the database and reloads the sample. Use **Download database** to retain a copy. Copy JSON or download CSV from a statement’s results. CSV export prefixes spreadsheet-sensitive text with an apostrophe.

Production builds display **Coming Soon** by default. To test a release candidate, build with `VITE_SQL_PLAYGROUND_ENABLED=true`, then serve `frontend/dist` from Go using the [same-origin development workflow](DEVELOPMENT.md#run-the-production-container). On a separately approved release, pass `--build-arg VITE_SQL_PLAYGROUND_ENABLED=true` to Docker or set that build variable in Railway and rebuild. Roll back by removing the variable or setting it to `false` and rebuilding. Keep `CHROMASTONE_RUNNER_ENABLED=false` for API Runner until its separate release. [SQLite design, limits, and release checks](decisions/0003-browser-local-sqlite.md)
