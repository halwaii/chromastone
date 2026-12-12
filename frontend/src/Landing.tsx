import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Code2,
  Globe2,
  Search,
  ShieldCheck,
  Webhook,
} from 'lucide-react'
import { useState } from 'react'
import { Brand, CrystalShowcase } from './Brand'
import { toolHref, toolsFor } from './tools'

const workspaceHref = toolHref('webhook-inspector')

const examples = [
  {
    event: 'deployment.ready',
    method: 'POST',
    path: '/deployments',
    time: 'Just now',
    body: '{\n  "event": "deployment.ready",\n  "project": "weekend-build",\n  "environment": "production",\n  "status": "ready",\n  "duration_ms": 1240\n}',
  },
  {
    event: 'issue.opened',
    method: 'POST',
    path: '/issues',
    time: '12s ago',
    body: '{\n  "event": "issue.opened",\n  "repository": "weekend-build",\n  "issue": {\n    "number": 42,\n    "title": "Ship something good"\n  }\n}',
  },
  {
    event: 'health.check',
    method: 'GET',
    path: '/health',
    time: '28s ago',
    body: '{\n  "source": "health.check",\n  "service": "weekend-build",\n  "status": "ok"\n}',
  },
]

function InspectorPreview() {
  const [selected, setSelected] = useState(0)
  const example = examples[selected]
  return (
    <section className="inspector-preview" aria-label="Interactive webhook example">
      <div className="preview-titlebar">
        <span className="preview-app">
          <Webhook size={16} aria-hidden="true" /> Webhook Inspector
        </span>
        <span className="preview-example">Sample workspace</span>
      </div>
      <div className="preview-endpoint">
        <span className="status-dot status-connected" /> Ready to receive <code>/webhooks/your-endpoint</code>
      </div>
      <div className="preview-layout">
        <div className="preview-requests" role="group" aria-label="Sample requests">
          <p>
            Incoming requests <span>3</span>
          </p>
          {examples.map((item, index) => (
            <button
              key={item.event}
              type="button"
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
              className="preview-request"
            >
              <span>
                <b>{item.method}</b>
                <small>{item.time}</small>
              </span>
              <strong>{item.event}</strong>
              <span className="preview-path">
                {item.path}
                <ChevronRight size={13} aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
        <div className="preview-detail">
          <div className="preview-detail-heading">
            <span>Request body</span>
            <span className="preview-format">JSON</span>
          </div>
          <pre key={selected} className="preview-code" aria-label="Sample request body">
            <code>
              {example.body.split('\n').map((line, index) => (
                <span className="preview-code-line" key={index}>
                  <span className="preview-line-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span>{line}</span>
                </span>
              ))}
            </code>
          </pre>
          <div className="preview-response">
            <Check size={14} aria-hidden="true" /> Captured <span>202 Accepted</span>
          </div>
        </div>
      </div>
      <div className="preview-bottom">
        <span>Example data. No requests are sent.</span>
        <span>Try selecting a request</span>
      </div>
    </section>
  )
}

export function Landing({ runnerEnabled }: { runnerEnabled: boolean }) {
  const [query, setQuery] = useState('')
  const allTools = toolsFor(runnerEnabled)
  const filteredTools = allTools.filter((tool) =>
    `${tool.name} ${tool.description}`.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <div className="landing min-h-screen">
      <header className="landing-header">
        <div className="site-width landing-header-inner">
          <Brand />
          <nav className="landing-navigation" aria-label="Main navigation">
            <a className="header-link" href="#tools">
              Explore tools
            </a>
            <a className="header-link" href="#workflow">
              How it works
            </a>
          </nav>
          <a className="button button-primary header-workspace" href={workspaceHref}>
            <span>Open Workspace</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="site-width">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="hero-intro">
              <span className="hero-mark">
                <Code2 size={14} aria-hidden="true" />
              </span>{' '}
              A little less setup. A lot more building.
            </p>
            <h1 id="hero-title">
              Your backend.
              <br />
              Under a better lens.
            </h1>
            <p className="hero-description">
              Catch the webhook. Untangle the JSON. Test the request. The everyday developer tools you need, together in
              one focused workspace.
            </p>
            <div className="hero-actions">
              <a className="button button-primary" href={workspaceHref}>
                Open Workspace <ArrowRight size={17} aria-hidden="true" />
              </a>
              <a className="hero-secondary" href="#tools">
                Find your tool <ChevronRight size={16} aria-hidden="true" />
              </a>
            </div>
            <p className="hero-footnote">
              <Check size={14} aria-hidden="true" /> No account needed <span /> Open and get to work
            </p>
          </div>
          <CrystalShowcase />
        </section>

        <div className="toolkit-notes" role="group" aria-label="Toolkit features">
          <p>
            <Webhook size={18} aria-hidden="true" />
            <span>Webhooks, in real time</span>
          </p>
          <p>
            <ShieldCheck size={18} aria-hidden="true" />
            <span>Browser-local utilities</span>
          </p>
          <p>
            <Globe2 size={18} aria-hidden="true" />
            <span>Nothing to install</span>
          </p>
        </div>
        <section className="preview-section" aria-labelledby="preview-heading">
          <div className="preview-section-copy">
            <p className="preview-section-label">
              <Webhook size={16} aria-hidden="true" /> Webhook Inspector
            </p>
            <h2 id="preview-heading">
              Every request.
              <br />
              Out in the open.
            </h2>
            <p>
              See what actually arrived. Inspect the headers and payload, follow incoming events, and get to the answer
              faster.
            </p>
            <a className="text-link" href={workspaceHref}>
              Open the inspector <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
          <InspectorPreview />
        </section>
        <section id="tools" className="tools-section" aria-labelledby="tools-title">
          <div className="tools-heading flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 id="tools-title">A tool for the task at hand.</h2>
              <p>Small, focused tools. Ready when you are.</p>
            </div>
            <label className="tool-search">
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Find a developer tool</span>
              <input
                type="search"
                placeholder="Find a tool…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>
          <ul className="tool-grid">
            {filteredTools.map((tool) => (
              <li key={tool.id}>
                <a className="tool-card" href={toolHref(tool.id)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`tool-icon ${tool.availability === 'Available' ? 'tool-icon-accent' : ''}`}>
                      <tool.icon size={19} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <ArrowUpRight className="tool-arrow" size={16} aria-hidden="true" />
                  </div>
                  <h3>{tool.name}</h3>
                  <p>{tool.description}</p>
                  <span className={`availability ${tool.availability === 'Available' ? 'availability-preview' : ''}`}>
                    {tool.availability === 'Available' ? (
                      <>
                        <span className="availability-dot" /> Open tool
                      </>
                    ) : (
                      tool.availability
                    )}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="tool-search-status" role="status">
            {query.trim()
              ? filteredTools.length
                ? `${filteredTools.length} matching ${filteredTools.length === 1 ? 'tool' : 'tools'}`
                : 'No tools found. Try JSON, webhook, or encoding.'
              : `${allTools.length} tools in your workspace`}
          </p>
        </section>
        <section id="workflow" className="workflow-section" aria-labelledby="workflow-title">
          <div className="workflow-intro">
            <h2 id="workflow-title">Stay in your flow.</h2>
            <p>From a strange payload to a clear answer, without another setup detour.</p>
            <a className="text-link" href={workspaceHref}>
              Go to the workspace <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
          <div className="workflow-steps">
            <div>
              <span>1</span>
              <div>
                <h3>Pick the tool you need</h3>
                <p>Jump straight into an inspector, editor, or playground. No sign-up screen in the way.</p>
              </div>
            </div>
            <div>
              <span>2</span>
              <div>
                <h3>Bring the interesting part</h3>
                <p>Send a webhook to your endpoint or paste a sample into a browser-local utility.</p>
              </div>
            </div>
            <div>
              <span>3</span>
              <div>
                <h3>Get back to building</h3>
                <p>Inspect the result, copy what you need, and carry on. Your workspace stays focused.</p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="site-width footer-content">
          <div className="footer-creator">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Brand />
              <span>Built by Jay</span>
            </div>
            <p>
              Have feedback, found a bug, or want to suggest a tool?{' '}
              <a
                className="footer-feedback-link"
                href="https://x.com/xlr8_jay"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Reach out on X (opens in a new tab)"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.64 7.584H.47l8.6-9.835L0 1.154h7.594l5.243 6.932zm-1.29 19.492h2.039L6.488 3.24H4.3z" />
                </svg>
                Reach out on X.
              </a>
            </p>
          </div>
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Footer">
            <a className="text-link" href="/privacy">
              Privacy and retention
            </a>
            <a
              className="text-link"
              href="https://github.com/halwaii"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Jay on GitHub (opens in a new tab)"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
              </svg>
              GitHub
            </a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
