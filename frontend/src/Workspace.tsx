import { ArrowUpRight, ChevronRight, PanelTop } from 'lucide-react'
import { BackendStatus } from './BackendStatus'
import { Brand } from './Brand'
import { toolHref, tools } from './tools'
import type { Tool } from './tools'

function Sidebar({ active }: { active: Tool }) {
  return (
    <aside className="workspace-sidebar">
      <div className="sidebar-brand"><Brand /></div>
      <nav className="sidebar-nav" aria-label="Workspace tools">
        <p className="eyebrow">Tools</p>
        <ul>
          {tools.map((tool) => (
            <li key={tool.id}>
              <a className="nav-tool" href={toolHref(tool.id)} aria-current={active.id === tool.id ? 'page' : undefined}>
                <tool.icon size={17} strokeWidth={1.7} aria-hidden="true" />
                <span>{tool.name}</span>
                {tool.availability === 'Coming Soon' && <span className="nav-soon">Soon</span>}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <BackendStatus />
    </aside>
  )
}

export function Workspace({ active }: { active: Tool }) {
  const isInspector = active.id === 'webhook-inspector'

  return (
    <div className="workspace">
      <Sidebar active={active} />
      <div className="workspace-pane min-w-0">
        <header className="workspace-topbar flex items-center gap-2.5">
          <PanelTop size={16} aria-hidden="true" />
          <span>Workspace</span>
          <ChevronRight size={14} aria-hidden="true" />
          <span className="breadcrumb-current">{active.name}</span>
        </header>

        <main id="main-content" tabIndex={-1} className="workspace-content">
          <div className="workspace-title flex items-start gap-4">
            <span className="tool-icon tool-icon-accent">
              <active.icon size={22} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <div>
              <h1>{active.name}</h1>
              <p>{active.description}</p>
            </div>
          </div>

          <section className="workspace-panel" aria-labelledby="workspace-panel-title">
            {isInspector && (
              <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
                <span>Endpoints</span>
                <span className="availability availability-preview">Preview</span>
              </div>
            )}
            <div className="empty-state">
              <span className="empty-icon tool-icon tool-icon-accent">
                <active.icon size={25} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <h2 id="workspace-panel-title">{isInspector ? 'No endpoints connected' : 'Coming Soon'}</h2>
              {isInspector && (
                <>
                  <p>Endpoint creation and request inspection will be available in the next milestone.</p>
                  <a className="button button-outline" href="https://github.com/halwaii/chromastone#generate-and-send-a-webhook-request">
                    Backend setup guide <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                </>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  )
}
