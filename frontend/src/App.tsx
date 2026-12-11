import { useEffect, useRef, useState } from 'react'
import { Landing } from './Landing'
import { Privacy } from './Privacy'
import { toolFromHash } from './tools'
import { Workspace } from './Workspace'
import { recordView } from './analytics'
import { api } from './api'
import { AuthProvider } from './Account'

export function App() {
  const privacy = window.location.pathname === '/privacy'
  const [hash, setHash] = useState(window.location.hash)
  const [runnerEnabled, setRunnerEnabled] = useState(false)
  const tool = toolFromHash(hash, runnerEnabled)
  const previousTool = useRef(tool?.id)
  const runnerCheckView = privacy ? undefined : tool?.id ?? 'landing'

  useEffect(() => {
    const onNavigation = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onNavigation)
    return () => window.removeEventListener('hashchange', onNavigation)
  }, [])

  useEffect(() => {
    if (runnerCheckView !== 'landing' && runnerCheckView !== 'api-runner') return
    const controller = new AbortController()
    void api.runnerEnabled(controller.signal).catch(() => false).then((enabled) => {
      if (!controller.signal.aborted) setRunnerEnabled(enabled)
    })
    return () => controller.abort()
  }, [runnerCheckView])

  useEffect(() => {
    if (privacy) return
    void recordView(tool)
    document.title = tool ? `${tool.name} · Chromastone` : 'Chromastone · Webhook Inspector and Developer Tools'
    if (previousTool.current !== tool?.id) {
      document.getElementById('main-content')?.focus()
      previousTool.current = tool?.id
    }
  }, [privacy, tool])

  return (
    <>
      <button type="button" className="skip-link" onClick={() => document.getElementById('main-content')?.focus()}>
        Skip to content
      </button>
      {privacy ? <Privacy /> : <AuthProvider>
        {tool ?
          <Workspace active={tool} runnerEnabled={runnerEnabled} disableRunner={() => setRunnerEnabled(false)} /> :
          <Landing runnerEnabled={runnerEnabled} />}
      </AuthProvider>}
    </>
  )
}
