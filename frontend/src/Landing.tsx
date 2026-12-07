import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Brand, Crystal } from './Brand'
import { toolHref, tools } from './tools'

const workspaceHref = toolHref('webhook-inspector')

export function Landing() {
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
              Inspect webhooks live and use five browser-local tools for JSON, JWTs, encoding, regular expressions, and cron schedules.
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
            {tools.map((tool) => (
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
        <div className="site-width flex flex-wrap items-center justify-between gap-4">
          <Brand />
          <div className="flex flex-wrap gap-4">
            <a className="text-link" href="/privacy">Privacy and retention</a>
            <a className="text-link" href="https://github.com/halwaii/chromastone">
              GitHub <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
