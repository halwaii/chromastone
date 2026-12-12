import { Pause, Play } from 'lucide-react'
import { useState } from 'react'

export function Crystal({ className = '' }: { className?: string }) {
  return (
    <span className={`crystal ${className}`} aria-hidden="true">
      <span className="crystal-top" />
      <span className="crystal-left" />
      <span className="crystal-right" />
      <span className="crystal-core" />
      <span className="crystal-edge" />
    </span>
  )
}

export function Brand() {
  return (
    <a className="brand inline-flex items-center gap-2.5" href="/#/" aria-label="Chromastone home">
      <Crystal />
      <span>
        Chromastone<span className="brand-period">.</span>
      </span>
    </a>
  )
}

export function CrystalShowcase() {
  const [paused, setPaused] = useState(false)
  return (
    <div className="crystal-showcase" data-paused={paused}>
      <div className="crystal-scene" role="img" aria-label="Chromastone's faceted violet crystal logo">
        <span className="crystal-aura" />
        <span className="crystal-floor" />
        <div className="crystal-float">
          <Crystal className="showcase-crystal" />
        </div>
        <span className="crystal-spark crystal-spark-one" />
        <span className="crystal-spark crystal-spark-two" />
        <div className="crystal-chip crystal-chip-request">
          <span className="chip-method">POST</span>
          <code>/webhooks/your-endpoint</code>
          <span className="chip-status">202</span>
        </div>
        <div className="crystal-chip crystal-chip-json">
          <span className="chip-braces">{'{ }'}</span>
          <span>Make the complex clear.</span>
        </div>
      </div>
      <div className="crystal-caption">
        <span>One crystal. A whole toolkit.</span>
        <button className="crystal-motion-toggle" type="button" onClick={() => setPaused(!paused)}>
          {paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
          {paused ? 'Play crystal animation' : 'Pause crystal animation'}
        </button>
        <span className="crystal-static-label">Motion reduced</span>
      </div>
    </div>
  )
}
