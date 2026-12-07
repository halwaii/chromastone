import { Copy, Eye, EyeOff, LockKeyhole, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { JsonEditor } from './JsonEditor'
import { decodeJwt, inspectJwtClaims, jwtAlgorithms, JwtError, jwtInputLimit, jwtSecretLimit, verifyJwt } from './jwt-debugger'
import type { DecodedJwt, JwtAlgorithm } from './jwt-debugger'

// Fixed demonstration token. Its signing key is public and only for this example.
const exampleToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2V4YW1wbGUuaW52YWxpZCIsInN1YiI6ImRlbW8tdXNlciIsImF1ZCI6WyJjaHJvbWFzdG9uZS1kZW1vIl0sImlhdCI6MTc2NzIyNTYwMCwibmJmIjoxNzY3MjI1NjAwLCJleHAiOjIwNTEyMjI0MDAsImp0aSI6ImRlbW8tMDEiLCJsYXJnZV9pZCI6OTAwNzE5OTI1NDc0MDk5MywibGFiZWwiOiLpm6og8J-agCJ9.wBik3n89s5unvw0H7SW8HTQBjhOG7xf-00b-M9PRCFo'
const exampleSecret = 'chromastone-demo-key-for-hs256-only'

type Verification = { kind: 'idle' | 'pending' | 'match' | 'mismatch' | 'error'; text: string }
const signatureUnchecked: Verification = { kind: 'idle', text: 'Signature unchecked.' }

function ClaimsPanel({ decoded, now }: { decoded: DecodedJwt; now: number }) {
  const { claims, expiry } = inspectJwtClaims(decoded, now)
  return (
    <section className="workspace-panel" aria-labelledby="jwt-claims-title">
      <div className="panel-heading flex flex-wrap items-center justify-between gap-2">
        <h2 id="jwt-claims-title">Standard claims</h2>
        <span className={`availability ${expiry === 'Expired' || expiry === 'Invalid expiration claim' ? 'jwt-warning-badge' : ''}`}>{expiry}</span>
      </div>
      <dl className="jwt-claims">
        {claims.map(({ name, raw, timestamp, state, issue }) => (
          <div key={name}>
            <dt><code>{name}</code></dt>
            <dd>
              {raw === undefined ? <span className="inspector-note">Absent</span> : <code className="jwt-claim-value">{raw}</code>}
              {timestamp && <time className="inspector-note" dateTime={timestamp}>{timestamp.replace('T', ' ').replace('Z', ' UTC')}</time>}
              {state && state !== expiry && <span className="inspector-note">{state}</span>}
              {issue && <span className="jwt-claim-issue">{issue}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function errorText(error: unknown, fallback: string) {
  return error instanceof JwtError ? error.message : fallback
}

export function JwtDebugger() {
  const [token, setToken] = useState('')
  const [decoded, setDecoded] = useState<DecodedJwt | null>(null)
  const [decodeError, setDecodeError] = useState('')
  const [now, setNow] = useState(0)
  const [expected, setExpected] = useState<JwtAlgorithm | ''>('')
  const [secret, setSecret] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [verification, setVerification] = useState<Verification>(signatureUnchecked)
  const [copyFeedback, setCopyFeedback] = useState('')
  const verifyRevision = useRef(0)

  useEffect(() => () => { verifyRevision.current++ }, [])
  useEffect(() => {
    if (!decoded) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [decoded])

  function resetVerification() {
    verifyRevision.current++
    setVerification(signatureUnchecked)
  }

  function resetCredentials() {
    setExpected('')
    setSecret('')
    setShowSecret(false)
  }

  function decode(value: string) {
    resetVerification()
    setDecodeError('')
    setCopyFeedback('')
    try {
      setDecoded(decodeJwt(value))
      setNow(Date.now())
    } catch (error) {
      setDecoded(null)
      setDecodeError(errorText(error, 'The token could not be decoded.'))
    }
  }

  async function verify() {
    if (!decoded) return
    const revision = ++verifyRevision.current
    setVerification({ kind: 'pending', text: 'Checking signature…' })
    try {
      const matches = await verifyJwt(decoded, expected, secret)
      if (revision === verifyRevision.current) {
        setVerification(matches
          ? { kind: 'match', text: 'Signature matches the entered secret.' }
          : { kind: 'mismatch', text: 'Signature does not match the entered secret.' })
      }
    } catch (error) {
      if (revision === verifyRevision.current) {
        setVerification({ kind: 'error', text: errorText(error, 'Signature verification could not be completed.') })
      }
    }
  }

  async function copy(section: 'header' | 'payload') {
    if (!decoded) return
    try {
      await navigator.clipboard.writeText(decoded[section])
      setCopyFeedback(`Decoded ${section} copied.`)
    } catch {
      const textarea = document.getElementById(`jwt-${section}`)
      if (textarea instanceof HTMLTextAreaElement) {
        textarea.focus()
        textarea.select()
      }
      setCopyFeedback(`Decoded ${section} selected. Copy it manually.`)
    }
  }

  return (
    <div className="json-studio jwt-debugger">
      <p className="json-privacy">
        <LockKeyhole size={15} aria-hidden="true" /> Tokens and secrets are processed locally. Chromastone does not send or store them.
      </p>
      <section className="workspace-panel" aria-labelledby="jwt-input-title">
        <div className="panel-heading flex flex-wrap items-center justify-between gap-2">
          <h2 id="jwt-input-title">Token input</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button button-outline" onClick={() => {
              resetCredentials()
              setToken(exampleToken)
              decode(exampleToken)
            }}>Load example</button>
            <button type="button" className="button button-outline" onClick={() => {
              resetCredentials()
              resetVerification()
              setToken('')
              setDecoded(null)
              setDecodeError('')
              setCopyFeedback('')
            }}><Trash2 size={15} aria-hidden="true" /> Clear</button>
          </div>
        </div>
        <div className="inspector-panel-content jwt-token-controls">
          <label className="inspector-label" htmlFor="jwt-input">Compact JWT</label>
          <textarea id="jwt-input" className="inspector-input jwt-input" value={token} placeholder="Paste header.payload.signature"
            spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off"
            aria-invalid={!!decodeError || undefined}
            onChange={(event) => {
              const value = event.target.value
              const oversized = value.length > jwtInputLimit
              setToken(oversized ? '' : value)
              setDecoded(null)
              resetCredentials()
              setDecodeError(oversized ? 'The token is limited to 32 KiB.' : '')
              setCopyFeedback('')
              resetVerification()
            }} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className="button button-primary" onClick={() => decode(token)}>Decode token</button>
            <span className="json-meta">{token.length.toLocaleString()} / 32,768 characters</span>
          </div>
          {decodeError && <p role="alert" className="json-feedback json-error">{decodeError}</p>}
          {token === exampleToken && <p className="inspector-note">Example key for HS256 <code>{exampleSecret}</code></p>}
        </div>
      </section>

      {decoded && (
        <>
          <section className="workspace-panel" aria-labelledby="jwt-verify-title">
            <div className="panel-heading flex flex-wrap items-center justify-between gap-2">
              <h2 id="jwt-verify-title">Signature verification</h2>
              <span className="availability availability-preview">{decoded.algorithm === 'none' ? 'Unsecured token' : 'Decoded JSON'}</span>
            </div>
            <div className="inspector-panel-content jwt-verification">
              <dl className="jwt-structure">
                <div><dt>Header algorithm</dt><dd><code>{decoded.algorithm}</code></dd></div>
                {(['Header', 'Payload', 'Signature'] as const).map((label, index) => (
                  <div key={label}><dt>{label} segment</dt>
                    <dd><code>{decoded.segmentLengths[index].toLocaleString()} chars</code></dd></div>
                ))}
              </dl>
              <p className="inspector-note">A signature match only checks the supplied key. Your application still needs to validate issuer, audience, permissions, and time claims.</p>
              <div className="jwt-verification-fields">
                <div>
                  <label className="inspector-label" htmlFor="jwt-expected">Expected algorithm</label>
                  <select className="inspector-input" id="jwt-expected" value={expected} onChange={(event) => {
                    setExpected(event.target.value as JwtAlgorithm | '')
                    resetVerification()
                  }}>
                    <option value="">Select an algorithm</option>
                    {jwtAlgorithms.map((algorithm) => <option key={algorithm} value={algorithm}>{algorithm}</option>)}
                  </select>
                </div>
                <div>
                  <label className="inspector-label" htmlFor="jwt-secret">Shared secret (UTF-8)</label>
                  <div className="jwt-secret-field">
                    <input className="inspector-input" id="jwt-secret" type={showSecret ? 'text' : 'password'} value={secret}
                      spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off" onChange={(event) => {
                        const value = event.target.value
                        setSecret(value.length > jwtSecretLimit ? '' : value)
                        resetVerification()
                        if (value.length > jwtSecretLimit) {
                          setVerification({ kind: 'error', text: 'The verification secret is limited to 4 KiB.' })
                        }
                      }} />
                    <button type="button" className="icon-button" aria-label={showSecret ? 'Hide secret' : 'Show secret'}
                      onClick={() => setShowSecret(!showSecret)}>
                      {showSecret ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </button>
                  </div>
                </div>
                <button type="button" className="button button-outline" disabled={verification.kind === 'pending'}
                  onClick={() => void verify()}>Verify signature</button>
              </div>
              <p role={verification.kind === 'error' || verification.kind === 'mismatch' ? 'alert' : 'status'}
                className={`json-feedback jwt-verification-${verification.kind}`}>{verification.text}</p>
            </div>
          </section>
          <div className="json-panels">
            {(['header', 'payload'] as const).map((section) => (
              <section key={section} className="workspace-panel min-w-0">
                <div className="panel-heading json-panel-heading">
                  <label htmlFor={`jwt-${section}`}>{section === 'header' ? 'Decoded header' : 'Decoded payload'}</label>
                  <button type="button" className="button button-outline" onClick={() => void copy(section)}>
                    <Copy size={15} aria-hidden="true" /> Copy {section}
                  </button>
                </div>
                <JsonEditor id={`jwt-${section}`} value={decoded[section]} placeholder="" />
              </section>
            ))}
          </div>
          {copyFeedback && <p role="status" className="json-feedback">{copyFeedback}</p>}
          <ClaimsPanel decoded={decoded} now={now} />
        </>
      )}
    </div>
  )
}
