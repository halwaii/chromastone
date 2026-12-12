import { ArrowUpRight, Pause, Play } from 'lucide-react'
import { useState } from 'react'
import { toolHref } from './tools'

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

// Project a unit triangle onto each cut of the hexagonal crystal.
type Point = [number, number, number]

function facet(origin: Point, b: Point, c: Point) {
  const edge = (point: Point) => point.map((value, i) => (value - origin[i]) / 100)
  return `matrix3d(${[...edge(b), 0, ...edge(c), 0, 0, 0, 1, 0, ...origin, 1]})`
}

const cuts = Array.from({ length: 6 }, (_, i) => {
  const angle = (i * Math.PI) / 3
  return [Math.cos(angle) * 78, -36, Math.sin(angle) * 78] as Point
})

const facets = cuts.flatMap((a, i) => {
  const b = cuts[(i + 1) % cuts.length]
  const lower = (p: Point): Point => [p[0] * 0.81, 48, p[2] * 0.81]
  return [
    facet([0, -122, 0], a, b),
    facet(a, b, lower(a)),
    facet(lower(a), b, lower(b)),
    facet([0, 127, 0], lower(b), lower(a)),
  ]
})

export function CrystalShowcase() {
  const [paused, setPaused] = useState(false)
  return (
    <div className="crystal-showcase" data-paused={paused}>
      <div className="crystal-scene" role="img" aria-label="Chromastone's faceted violet crystal logo">
        <div className="orbital-system">
          {[0, 1, 2].map((orbit) => (
            <div className={`orbital-plane orbital-plane-${orbit}`} key={orbit}>
              <span className="crystal-orbit">
                <span className="orbital-electron" />
              </span>
            </div>
          ))}
        </div>
        <div className="crystal-float">
          <div className="crystal-turn">
            {facets.map((transform, i) => (
              <span className="gem-facet" key={i} style={{ transform }} />
            ))}
          </div>
        </div>
      </div>
      <div className="crystal-caption">
        <button
          className="crystal-motion-toggle"
          type="button"
          aria-label={paused ? 'Play crystal animation' : 'Pause crystal animation'}
          title={paused ? 'Play animation' : 'Pause animation'}
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
        </button>
        <span className="crystal-static-label sr-only">Motion reduced</span>
      </div>
      <nav className="crystal-tools" aria-label="Featured tools">
        <a href={toolHref('webhook-inspector')}>
          Webhook Inspector <ArrowUpRight size={14} />
        </a>
        <a href={toolHref('json-studio')}>
          JSON Studio <ArrowUpRight size={14} />
        </a>
      </nav>
    </div>
  )
}
