import { useEffect, useRef, useState } from 'react'
import { Landing } from './Landing'
import { toolFromHash } from './tools'
import { Workspace } from './Workspace'

export function App() {
  const [tool, setTool] = useState(() => toolFromHash(window.location.hash))
  const previousTool = useRef(tool)

  useEffect(() => {
    const onNavigation = () => setTool(toolFromHash(window.location.hash))
    window.addEventListener('hashchange', onNavigation)
    return () => window.removeEventListener('hashchange', onNavigation)
  }, [])

  useEffect(() => {
    document.title = tool ? `${tool.name} · Chromastone` : 'Chromastone · Developer Toolkit'
    if (previousTool.current !== tool) {
      document.getElementById('main-content')?.focus()
      previousTool.current = tool
    }
  }, [tool])

  return (
    <>
      <button type="button" className="skip-link" onClick={() => document.getElementById('main-content')?.focus()}>
        Skip to content
      </button>
      {tool ? <Workspace active={tool} /> : <Landing />}
    </>
  )
}
