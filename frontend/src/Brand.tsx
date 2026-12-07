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
      <span>Chromastone<span className="brand-period">.</span></span>
    </a>
  )
}
