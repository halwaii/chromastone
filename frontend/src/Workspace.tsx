import { ChevronRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { ApiRunner } from './ApiRunner'
import { BackendStatus } from './BackendStatus'
import { Brand } from './Brand'
import { CronBuilder } from './CronBuilder'
import { EncodingToolkit } from './EncodingToolkit'
import { JsonStudio } from './JsonStudio'
import { JwtDebugger } from './JwtDebugger'
import { RegexPlayground } from './RegexPlayground'
import type { HistoryEntry } from './runner'
import { directRunnerEnabled, sqlPlaygroundEnabled, toolHref, toolsFor } from './tools'
import type { Tool } from './tools'
import { WebhookInspector } from './WebhookInspector'
import type { InspectorSessions } from './WebhookInspector'

const SqlPlayground = sqlPlaygroundEnabled ? lazy(() => import('./SqlPlayground')) : null

function Sidebar({ active, runnerEnabled, collapsed }: { active: Tool; runnerEnabled: boolean; collapsed: boolean }) {
  return (
    <aside id="workspace-sidebar" className="workspace-sidebar" hidden={collapsed}>
      <div className="sidebar-brand">
        <Brand />
      </div>
      <nav className="sidebar-nav" aria-label="Workspace tools">
        <p className="eyebrow">Tools</p>
        <ul>
          {toolsFor(runnerEnabled).map((tool) => (
            <li key={tool.id}>
              <a
                className="nav-tool"
                href={toolHref(tool.id)}
                aria-current={active.id === tool.id ? 'page' : undefined}
              >
                <tool.icon size={17} strokeWidth={1.7} aria-hidden="true" />
                <span>{tool.name}</span>
                {tool.availability === 'Coming Soon' && <span className="nav-soon">Soon</span>}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="sidebar-footer">
        <p>A focused place to build.</p>
        <a className="text-link" href="/privacy">
          Data and privacy
        </a>
      </div>
      {(active.id === 'webhook-inspector' || active.id === 'api-runner') && <BackendStatus />}
    </aside>
  )
}

export function Workspace({
  active,
  runnerEnabled,
  disableRunner,
}: {
  active: Tool
  runnerEnabled: boolean
  disableRunner: () => void
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [sessions, setSessions] = useState<InspectorSessions>({ entries: [], activeId: null })
  const [runnerHistory, setRunnerHistory] = useState<HistoryEntry[]>([])
  let toolView
  switch (active.id) {
    case 'webhook-inspector':
      toolView = <WebhookInspector sessions={sessions} setSessions={setSessions} />
      break
    case 'json-studio':
      toolView = <JsonStudio />
      break
    case 'jwt-debugger':
      toolView = <JwtDebugger />
      break
    case 'encoding-toolkit':
      toolView = <EncodingToolkit />
      break
    case 'regex-playground':
      toolView = <RegexPlayground />
      break
    case 'cron-builder':
      toolView = <CronBuilder />
      break
    case 'api-runner':
      toolView =
        runnerEnabled || directRunnerEnabled ? (
          <ApiRunner
            history={runnerHistory}
            setHistory={setRunnerHistory}
            onDisable={disableRunner}
            hosted={runnerEnabled}
          />
        ) : (
          <section className="workspace-panel" aria-labelledby="workspace-panel-title">
            <div className="empty-state">
              <span className="empty-icon tool-icon tool-icon-accent">
                <active.icon size={25} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <h2 id="workspace-panel-title">Coming Soon</h2>
              <p>Hosted API Runner execution is disabled on this instance.</p>
            </div>
          </section>
        )
      break
    case 'sql-playground':
      toolView = SqlPlayground ? (
        <Suspense
          fallback={
            <p role="status" className="inspector-note">
              Loading SQL Playground…
            </p>
          }
        >
          <SqlPlayground />
        </Suspense>
      ) : (
        <section className="workspace-panel" aria-labelledby="workspace-panel-title">
          <div className="empty-state">
            <span className="empty-icon tool-icon tool-icon-accent">
              <active.icon size={25} aria-hidden="true" />
            </span>
            <h2 id="workspace-panel-title">Coming Soon</h2>
            <p>SQL Playground awaits release on this instance.</p>
          </div>
        </section>
      )
      break
  }

  return (
    <div className="workspace" data-sidebar-collapsed={sidebarCollapsed}>
      <Sidebar active={active} runnerEnabled={runnerEnabled} collapsed={sidebarCollapsed} />
      <div className="workspace-pane min-w-0">
        <header className="workspace-topbar flex items-center gap-2.5">
          <button
            className="icon-button sidebar-toggle"
            type="button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-controls="workspace-sidebar"
            aria-expanded={!sidebarCollapsed}
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={18} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={18} aria-hidden="true" />
            )}
          </button>
          <span>Workspace</span>
          <ChevronRight size={14} aria-hidden="true" />
          <span className="breadcrumb-current">{active.name}</span>
          <a className="text-link" href="/">
            Home
          </a>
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

          {toolView}
        </main>
      </div>
    </div>
  )
}
