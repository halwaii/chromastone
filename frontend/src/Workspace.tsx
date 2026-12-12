import { LayoutGrid, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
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

function ToolNavigation({ active, tools, variant, onSelect }: {
  active: Tool
  tools: Tool[]
  variant: 'dock' | 'sheet'
  onSelect?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <nav className={`workspace-${variant}-nav`} aria-label="Workspace tools">
      <ul>
        {tools.map((tool) => (
          <li key={tool.id}>
            <a
              className="nav-tool"
              href={toolHref(tool.id)}
              aria-current={active.id === tool.id ? 'page' : undefined}
              aria-label={tool.name}
              aria-description={tool.availability === 'Coming Soon' ? 'Coming Soon' : undefined}
              onClick={onSelect}
            >
              <tool.icon size={19} strokeWidth={1.7} aria-hidden="true" />
              <span className="nav-tool-label" aria-hidden="true">
                {tool.name}
                {tool.availability === 'Coming Soon' && <span className="nav-soon">Soon</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function WorkspaceDock({ active, runnerEnabled }: { active: Tool; runnerEnabled: boolean }) {
  const sheet = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const tools = toolsFor(runnerEnabled)

  useEffect(() => {
    if (sheet.current?.open) sheet.current.close()
  }, [active.id])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 641px)')
    const closeOnDesktop = () => {
      if (desktop.matches && sheet.current?.open) sheet.current.close()
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  return (
    <div className="workspace-dock">
      <ToolNavigation active={active} tools={tools} variant="dock" />
      <button
        ref={trigger}
        className="workspace-tools-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-controls="workspace-tools-sheet"
        aria-expanded={open}
        onClick={(event) => {
          event.currentTarget.focus()
          sheet.current?.showModal()
          closeButton.current?.focus()
          setOpen(true)
        }}
      >
        <LayoutGrid size={18} aria-hidden="true" />
        Tools
      </button>
      <dialog
        ref={sheet}
        id="workspace-tools-sheet"
        className="workspace-tools-sheet"
        aria-labelledby="workspace-tools-title"
        onClose={() => {
          setOpen(false)
          if (trigger.current?.getClientRects().length) {
            trigger.current.focus()
          } else {
            document.querySelector<HTMLAnchorElement>('.workspace-dock-nav [aria-current="page"]')?.focus()
          }
        }}
      >
        <div className="workspace-sheet-heading">
          <h2 id="workspace-tools-title">Tools</h2>
          <button
            ref={closeButton}
            className="icon-button"
            type="button"
            aria-label="Close tools"
            onClick={() => sheet.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <ToolNavigation
          active={active}
          tools={tools}
          variant="sheet"
          onSelect={(event) => {
            if (event.currentTarget.getAttribute('aria-current') === 'page' &&
                !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              sheet.current?.close()
            }
          }}
        />
      </dialog>
    </div>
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
    <div className="workspace">
      <div className="workspace-pane">
        <header className="workspace-topbar">
          <Brand />
          <a className="text-link" href="/privacy">
            Data and privacy
          </a>
          {(active.id === 'webhook-inspector' || active.id === 'api-runner') && <BackendStatus />}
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
      <WorkspaceDock active={active} runnerEnabled={runnerEnabled} />
    </div>
  )
}
