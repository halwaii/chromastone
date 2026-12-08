import { useEffect, useRef, useState } from 'react'
import { Landing } from './Landing'
import { Privacy } from './Privacy'
import { toolFromHash } from './tools'
import { Workspace } from './Workspace'
import { recordView } from './analytics'

export function App() {
  const privacy = window.location.pathname === '/privacy'
  const [tool, setTool] = useState(() => toolFromHash(window.location.hash))
  const previousTool = useRef(tool)

  useEffect(() => {
    const onNavigation = () => setTool(toolFromHash(window.location.hash))
    window.addEventListener('hashchange', onNavigation)
    return () => window.removeEventListener('hashchange', onNavigation)
  }, [])

  useEffect(() => {
    if (privacy) return
    void recordView(tool?.id)
    document.title = tool ? `${tool.name} · Chromastone` : 'Chromastone · Webhook Inspector and Developer Tools'
    if (previousTool.current !== tool) {
      document.getElementById('main-content')?.focus()
      previousTool.current = tool
    }
  }, [privacy, tool])

  return (
    <>
      <button type="button" className="skip-link" onClick={() => document.getElementById('main-content')?.focus()}>
        Skip to content
      </button>
      {privacy ? <Privacy /> : tool ? <Workspace active={tool} /> : <Landing />}
    </>
  )
}
