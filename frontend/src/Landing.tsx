import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Brand, Crystal } from './Brand'
import { AccountControl } from './Account'
import { sqlPlaygroundEnabled, toolHref, toolsFor } from './tools'

const workspaceHref = toolHref('webhook-inspector')

export function Landing({ runnerEnabled }: { runnerEnabled: boolean }) {
  return (
    <div className="landing min-h-screen">
      <header className="landing-header">
        <div className="site-width flex items-center justify-between gap-4">
          <Brand />
          <nav className="flex items-center gap-5 sm:gap-7" aria-label="Main navigation">
            <a className="header-link" href="#tools">Tools</a>
            <a className="button button-outline header-workspace" href={workspaceHref}>
              <span>Open Workspace</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
            <AccountControl />
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="site-width">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow flex items-center gap-2.5"><span className="violet-rule" /> Developer toolkit</p>
            <h1 id="hero-title">
              Backend tools,<br />
              <span>one workspace.</span>
            </h1>
            <p className="hero-description">
              {sqlPlaygroundEnabled ? 'Inspect webhooks live and use browser-local tools for JSON, JWTs, encoding, regular expressions, cron schedules, and SQLite.' :
                'Inspect webhooks live and use five browser-local tools for JSON, JWTs, encoding, regular expressions, and cron schedules.'}
            </p>
            <a className="button button-primary" href={workspaceHref}>
              Open Workspace <ArrowRight size={17} aria-hidden="true" />
            </a>
          </div>

          <div className="hero-art" aria-hidden="true">
            <span className="art-grid" />
            <span className="art-axis" />
            <span className="art-orbit art-orbit-outer" />
            <span className="art-orbit art-orbit-inner" />
            <span className="art-point art-point-left" />
            <span className="art-point art-point-right" />
            <Crystal className="hero-crystal" />
            <span className="art-corner art-corner-top" />
            <span className="art-corner art-corner-bottom" />
          </div>
        </section>

        <section id="tools" className="tools-section" aria-labelledby="tools-title">
          <div className="tools-heading flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="tools-title">Developer tools</h2>
            <a className="text-link" href={workspaceHref}>
              View workspace <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
          <ul className="tool-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {toolsFor(runnerEnabled).map((tool) => (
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
                    {tool.availability}
                  </span>
                </a>
              </li>
            ))}
          </ul>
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
              <a className="footer-feedback-link" href="https://x.com/xlr8_jay" target="_blank" rel="noopener noreferrer"
                aria-label="Reach out on X (opens in a new tab)">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.64 7.584H.47l8.6-9.835L0 1.154h7.594l5.243 6.932zm-1.29 19.492h2.039L6.488 3.24H4.3z" />
                </svg>
                Reach out on X.
              </a>
            </p>
          </div>
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Footer">
            <a className="text-link" href="/privacy">Privacy and retention</a>
            <a className="text-link" href="https://github.com/halwaii" target="_blank" rel="noopener noreferrer"
              aria-label="Jay on GitHub (opens in a new tab)">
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
