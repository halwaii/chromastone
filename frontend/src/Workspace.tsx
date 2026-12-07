import { ChevronRight, PanelTop } from 'lucide-react'
import { useState } from 'react'
import { BackendStatus } from './BackendStatus'
import { Brand } from './Brand'
import { JsonStudio } from './JsonStudio'
import { JwtDebugger } from './JwtDebugger'
import { toolHref, tools } from './tools'
import type { Tool } from './tools'
import { WebhookInspector } from './WebhookInspector'
import type { InspectorSessions } from './WebhookInspector'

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
      {active.id !== 'json-studio' && active.id !== 'jwt-debugger' && <BackendStatus />}
    </aside>
  )
}

export function Workspace({ active }: { active: Tool }) {
  const isInspector = active.id === 'webhook-inspector'
  const [sessions, setSessions] = useState<InspectorSessions>({ entries: [], activeId: null })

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

          {isInspector ? <WebhookInspector sessions={sessions} setSessions={setSessions} />
            : active.id === 'json-studio' ? <JsonStudio />
              : active.id === 'jwt-debugger' ? <JwtDebugger /> : (
            <section className="workspace-panel" aria-labelledby="workspace-panel-title">
              <div className="empty-state">
                <span className="empty-icon tool-icon tool-icon-accent">
                  <active.icon size={25} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <h2 id="workspace-panel-title">Coming Soon</h2>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  )
}
