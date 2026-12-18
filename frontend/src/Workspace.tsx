import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent, Ref } from 'react'
import { ApiRunner } from './ApiRunner'
import { BackendStatus } from './BackendStatus'
import { Brand } from './Brand'
import { AccountControl } from './Account'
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

const mobileSidebarQuery = '(max-width: 640px)'

function SidebarContent({ active, runnerEnabled, closeButton, onClose, onSelect }: {
  active: Tool
  runnerEnabled: boolean
  closeButton: Ref<HTMLButtonElement>
  onClose: () => void
  onSelect?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <>
      <div className="workspace-sidebar-header">
        <Brand />
        <button
          ref={closeButton}
          className="icon-button sidebar-toggle"
          type="button"
          aria-label="Close sidebar"
          title="Close sidebar"
          aria-expanded="true"
          onClick={onClose}
        >
          <PanelLeftClose size={18} aria-hidden="true" />
        </button>
      </div>
      <nav className="workspace-sidebar-nav" aria-label="Workspace tools">
        <ul>
          {toolsFor(runnerEnabled).map((tool) => (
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
                <span>{tool.name}</span>
                {tool.availability === 'Coming Soon' && <span className="nav-soon" aria-hidden="true">Soon</span>}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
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
  const [desktopOpen, setDesktopOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const desktopClose = useRef<HTMLButtonElement>(null)
  const drawerClose = useRef<HTMLButtonElement>(null)
  const main = useRef<HTMLElement>(null)
  const restoreDesktopFocus = useRef(false)
  const backdropPointerDown = useRef(false)

  useLayoutEffect(() => {
    if (restoreDesktopFocus.current) {
      restoreDesktopFocus.current = false
      const button = desktopOpen ? desktopClose : opener
      button.current?.focus()
    }
  }, [desktopOpen])

  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0
  }, [active.id])

  useEffect(() => {
    if (drawer.current?.open) drawer.current.close()
  }, [active.id])

  useEffect(() => {
    const mobile = window.matchMedia(mobileSidebarQuery)
    const closeOnDesktop = () => {
      if (!mobile.matches && drawer.current?.open) drawer.current.close()
    }
    mobile.addEventListener('change', closeOnDesktop)
    return () => mobile.removeEventListener('change', closeOnDesktop)
  }, [])

  function toggleDesktop(open: boolean) {
    restoreDesktopFocus.current = true
    setDesktopOpen(open)
  }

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
    <div className="workspace" data-sidebar-open={desktopOpen}>
      <aside id="workspace-sidebar" className="workspace-sidebar" aria-label="Workspace sidebar" inert={!desktopOpen}>
        <SidebarContent
          active={active}
          runnerEnabled={runnerEnabled}
          closeButton={desktopClose}
          onClose={() => toggleDesktop(false)}
        />
      </aside>
      <div className="workspace-pane">
        <header className="workspace-topbar">
          <button
            ref={opener}
            className="icon-button sidebar-toggle workspace-sidebar-opener"
            type="button"
            aria-label="Open sidebar"
            title="Open sidebar"
            aria-controls="workspace-sidebar workspace-drawer"
            aria-expanded={drawerOpen}
            onClick={(event) => {
              if (window.matchMedia(mobileSidebarQuery).matches) {
                event.currentTarget.focus()
                drawer.current?.showModal()
                drawerClose.current?.focus()
                setDrawerOpen(true)
              } else {
                toggleDesktop(true)
              }
            }}
          >
            <PanelLeftOpen size={18} aria-hidden="true" />
          </button>
          <div className="workspace-header-brand"><Brand /></div>
          <a className="text-link" href="/privacy">
            Data and privacy
          </a>
          <AccountControl />
          {(active.id === 'webhook-inspector' || active.id === 'api-runner') && <BackendStatus />}
        </header>

        <main ref={main} id="main-content" tabIndex={-1} className="workspace-content">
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
      <dialog
        ref={drawer}
        id="workspace-drawer"
        className="workspace-drawer"
        aria-label="Workspace sidebar"
        onClose={() => {
          setDrawerOpen(false)
          const button = opener.current?.getClientRects().length ? opener : desktopClose
          button.current?.focus()
        }}
        onPointerDown={(event) => {
          backdropPointerDown.current = event.target === event.currentTarget
        }}
        onClick={(event) => {
          if (backdropPointerDown.current && event.target === event.currentTarget) {
            event.currentTarget.close()
          }
        }}
      >
        <div className="workspace-drawer-content">
          <SidebarContent
            active={active}
            runnerEnabled={runnerEnabled}
            closeButton={drawerClose}
            onClose={() => drawer.current?.close()}
            onSelect={(event) => {
              if (event.currentTarget.getAttribute('aria-current') === 'page' &&
                  !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                drawer.current?.close()
              }
            }}
          />
        </div>
      </dialog>
    </div>
  )
}
