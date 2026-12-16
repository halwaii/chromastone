import { Brand } from './Brand'

export function Privacy() {
  return (
    <div className="landing min-h-screen">
      <header className="landing-header">
        <div className="site-width flex items-center justify-between gap-4">
          <Brand />
          <a className="text-link" href="/">Back to home</a>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="site-width privacy-page">
        <h1>Privacy and retention</h1>
        <section className="workspace-panel" aria-labelledby="privacy-local">
          <h2 id="privacy-local">Browser-local tools</h2>
          <p>JSON Studio, JWT Debugger, Encoding Toolkit, Regex Playground, and Cron Builder process inputs in your browser. These tools do not send inputs to Chromastone’s server or save them in persistent browser storage. Copy and download actions use your device when you choose them.</p>
          <p>When available, SQL Playground downloads a same-origin SQLite engine. Queries, database and CSV files, and results stay in your browser. Its database and query history are temporary. Leaving or reloading the tool clears both. Cancelling an operation restarts the worker with a fresh sample database. Downloads and clipboard copies require an explicit action. The fixed tool-open event contains no SQL or file data.</p>
        </section>
        <section className="workspace-panel" aria-labelledby="privacy-capture">
          <h2 id="privacy-capture">Webhook capture and retention</h2>
          <p>Anyone with a webhook URL can send requests to it. Webhook Inspector processes those requests on the server. Captured headers, query parameters, and bodies can contain sensitive information. Use synthetic data and avoid credentials and production secrets.</p>
          <p>Capture redacts Authorization, Proxy-Authorization, Cookie, and Set-Cookie headers. Other headers, query parameters, and bodies may still contain secrets.</p>
          <p>Endpoints expire after 24 hours. The service keeps up to 50 captures per endpoint in process memory, subject to a shared history budget that can evict captures earlier. Server restarts and redeployments can remove endpoints and history. Forget locally removes the workspace connection without deleting or deactivating the endpoint.</p>
        </section>
        <section className="workspace-panel" aria-labelledby="privacy-access">
          <h2 id="privacy-access">Management tokens</h2>
          <p>The server returns the token at creation and stores its hash. The workspace holds your token in memory. Reloading or leaving the workspace clears that copy. Save the endpoint ID and token securely if you need to reconnect. A lost token cannot be recovered. Create a new endpoint if you lose access.</p>
        </section>
        <section className="workspace-panel" aria-labelledby="privacy-runner">
          <h2 id="privacy-runner">API Runner</h2>
          <p>Hosted Mode requires an eligible account. Chromastone records daily attempt counts by internal account ID and a global payload reservation total for quota enforcement. Admitted attempts count even if they fail or are canceled. Records older than 30 days are removed in batches. These counters contain no target URLs, headers, credentials, request bodies, or response bodies.</p>
          <p>Browser Mode sends requests and any credentials you explicitly enter directly from your browser to the selected API. Browser CORS rules apply, and ambient credentials are omitted. Request details stay out of Chromastone’s servers and analytics. The session history retains only sanitized summaries in workspace memory.</p>
          <p>When the controlled beta is enabled, Chromastone’s server processes the destination URL, headers, credentials, and body you enter. It sends them to the selected destination and relays the bounded response to your browser. The destination can retain what you send. Use synthetic data or narrowly scoped credentials and choose HTTPS for requests with secrets.</p>
          <p>Chromastone’s runner does not log or retain request or response content. The workspace keeps the current request and response in page memory. Session history holds up to 25 entries with the method, destination origin, time, status, and duration. Leaving the workspace or reloading clears that history. Analytics may count opening the enabled tool and receives no runner request data, destinations, or history.</p>
        </section>
        <section className="workspace-panel" aria-labelledby="privacy-account">
          <h2 id="privacy-account">Optional GitHub sign-in</h2>
          <p>When sign-in is available and you choose to use it, Chromastone stores your numeric GitHub ID and public username in an account record. Your browser loads your public avatar from GitHub, which receives your IP address and browser information. Chromastone uses GitHub's access token to read your public identity and discards it after that lookup.</p>
          <p>A short-lived cookie binds the sign-in attempt to your browser. After sign-in, another cookie holds a random session token. Chromastone stores its hash and expiration. Signing out revokes the session. Expired sessions stop working immediately and are cleaned up in batches. Account records persist after logout. Browser-local tools remain available without an account.</p>
        </section>
        <section className="workspace-panel" aria-labelledby="privacy-logs">
          <h2 id="privacy-logs">Hosting and logs</h2>
          <p>The application emits server lifecycle logs. Railway handles hosting and can retain HTTP metadata such as request paths and source IP addresses under its own logging settings. Avoid putting secrets in URLs.</p>
          <a className="text-link" href="https://docs.railway.com/observability/logs">Railway logging documentation</a>
        </section>
        <section className="workspace-panel" aria-labelledby="privacy-analytics">
          <h2 id="privacy-analytics">Usage analytics</h2>
          <p>On the production site, Chromastone sends pageviews for the landing page and workspace tools, and fixed tool-open event names for available tools, to Umami Cloud. The request contains the public website ID, production hostname, and an allowlisted route path. Analytics excludes tool inputs and outputs, webhook contents and credentials, search parameters, URL fragments, and referring pages.</p>
          <p>Umami receives your IP address and browser User-Agent. It uses them to estimate visitors with a rotating identifier, infer approximate location, and classify browsers. Umami says it keeps IP addresses out of analytics records. Its operational or security logs may contain them. Chromastone uses no analytics cookies, custom visitor IDs, recordings, or advertising trackers.</p>
          <p>Chromastone honors Global Privacy Control, Do Not Track, and the <code>umami.disabled</code> local storage flag. You can also block requests to gateway.umami.is with a content blocker.</p>
          <a className="text-link" href="https://umami.is/privacy">Umami privacy policy</a>
        </section>
      </main>
    </div>
  )
}
