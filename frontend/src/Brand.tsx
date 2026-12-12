import { ArrowUpRight, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toolHref } from './tools'

export function Brand() {
  return (
    <a className="brand inline-flex items-center gap-2.5" href="/#/" aria-label="Chromastone home">
      <img className="cat-mark" src="/assets/chromastone-icon.svg" alt="" width="34" height="34" />
      <span>
        Chromastone<span className="brand-period">.</span>
      </span>
    </a>
  )
}

export function CatShowcase() {
  const [paused, setPaused] = useState(false)
  const pupilsRef = useRef<SVGUseElement>(null)

  useEffect(() => {
    const pupils = pupilsRef.current
    const svg = pupils?.ownerSVGElement
    if (!pupils || !svg || paused) return

    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)')
    let frame = 0
    let cursor: { x: number; y: number } | undefined

    function updateGaze() {
      frame = 0
      const matrix = svg?.getScreenCTM()
      if (!matrix || !cursor || !motion.matches) return
      const point = new DOMPoint(cursor.x, cursor.y).matrixTransform(matrix.inverse())
      // Measure from the midpoint between the eyes in the cat's SVG coordinate system.
      const dx = point.x - 543
      const dy = point.y - 371
      const distance = Math.max(160, Math.hypot(dx, dy))
      pupils?.setAttribute('transform', `translate(${14 * dx / distance} ${11 * dy / distance})`)
    }

    function schedule() {
      if (cursor && !frame && motion.matches) frame = requestAnimationFrame(updateGaze)
    }
    function follow(event: PointerEvent) {
      if (event.pointerType === 'touch' || !motion.matches) return
      cursor = { x: event.clientX, y: event.clientY }
      schedule()
    }
    function center() {
      cursor = undefined
      pupils?.removeAttribute('transform')
    }

    window.addEventListener('pointermove', follow)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    document.documentElement.addEventListener('pointerleave', center)
    motion.addEventListener('change', center)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', follow)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      document.documentElement.removeEventListener('pointerleave', center)
      motion.removeEventListener('change', center)
    }
  }, [paused])
  return (
    <div className="cat-showcase" data-paused={paused}>
      <div className="cat-scene">
        <svg className="hero-cat" viewBox="210 98 604 828" role="img" aria-label="Chromastone's black cat with yellow eyes">
          <use href="/assets/chromastone-cat.svg#silhouette" />
          <g className="cat-eyes">
            <use href="/assets/chromastone-cat.svg#eyes" />
            <use ref={pupilsRef} className="cat-gaze" href="/assets/chromastone-cat.svg#pupils" />
          </g>
        </svg>
      </div>
      <div className="cat-caption">
        <button
          className="cat-motion-toggle"
          type="button"
          aria-label={paused ? 'Play cat animation' : 'Pause cat animation'}
          title={paused ? 'Play animation' : 'Pause animation'}
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
        </button>
        <span className="cat-static-label sr-only">Motion reduced</span>
      </div>
      <nav className="cat-tools" aria-label="Featured tools">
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
