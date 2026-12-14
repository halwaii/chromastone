import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, UserRound } from 'lucide-react'

type Account = { login: string; avatar: string }
type Session =
  | { kind: 'checking' | 'disabled' | 'loading' | 'anonymous' | 'unavailable' }
  | { kind: 'authenticated'; account: Account }

const AuthContext = createContext<{
  session: Session
  error: string
  busy: boolean
  logout: () => Promise<void>
} | null>(null)

function isAccount(value: unknown): value is Account {
  if (!value || typeof value !== 'object' || !('login' in value) || !('avatar' in value)) return false
  return typeof value.login === 'string' && typeof value.avatar === 'string' &&
    /^https:\/\/avatars\.githubusercontent\.com\/u\/[1-9]\d*\?s=64$/.test(value.avatar)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ kind: 'checking' })
  const [error, setError] = useState(() => new URLSearchParams(window.location.search).get('auth') === 'failed'
    ? 'GitHub sign-in did not complete. Please try again.' : '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const url = new URL(window.location.href)
    if (url.searchParams.get('auth') === 'failed') {
      url.searchParams.delete('auth')
      window.history.replaceState(null, '', url)
    }
    const options = { signal: controller.signal, credentials: 'same-origin' as const }
    async function load() {
      try {
        const status = await fetch('/api/auth/status', options)
        if (!status.ok) throw new Error('Account status unavailable')
        const value: unknown = await status.json()
        if (!value || typeof value !== 'object' || !('enabled' in value) || typeof value.enabled !== 'boolean') {
          throw new Error('Invalid account status')
        }
        if (controller.signal.aborted) return
        if (!value.enabled) {
          setSession({ kind: 'disabled' })
          return
        }
        setSession({ kind: 'loading' })
        const response = await fetch('/api/auth/me', options)
        if (controller.signal.aborted) return
        if (response.status === 401) {
          setSession({ kind: 'anonymous' })
          return
        }
        if (!response.ok) throw new Error('Account unavailable')
        const account: unknown = await response.json()
        if (!isAccount(account)) throw new Error('Invalid account')
        if (!controller.signal.aborted) setSession({ kind: 'authenticated', account })
      } catch {
        if (!controller.signal.aborted) setSession({ kind: 'unavailable' })
      }
    }
    void load()
    return () => controller.abort()
  }, [])

  async function logout() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
      if (response.status !== 204) throw new Error('Logout failed')
      setSession({ kind: 'anonymous' })
    } catch {
      setError('Could not sign out. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <AuthContext.Provider value={{ session, error, busy, logout }}>{children}</AuthContext.Provider>
}

export function useAccountSession() {
  return useContext(AuthContext)?.session
}

export function AccountControl() {
  const auth = useContext(AuthContext)
  const [brokenAvatar, setBrokenAvatar] = useState('')
  if (!auth || auth.session.kind === 'disabled' || auth.session.kind === 'checking') return null
  const { session, error, busy, logout } = auth

  return (
    <div className="account-control">
      {session.kind === 'anonymous' && (
        <a className="button button-outline account-button" href="/api/auth/github/login">Continue with GitHub</a>
      )}
      {session.kind === 'loading' && <span role="status">Checking account…</span>}
      {session.kind === 'unavailable' && <span role="status">Sign-in unavailable</span>}
      {session.kind === 'authenticated' && (
        <details className="account-details">
          <summary className="button button-outline account-button">
            {brokenAvatar === session.account.avatar ?
              <UserRound size={18} aria-hidden="true" /> :
              <img src={session.account.avatar} alt="" width="22" height="22" referrerPolicy="no-referrer"
                onError={() => setBrokenAvatar(session.account.avatar)} />}
            <span className="account-login">{session.account.login}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <div className="account-dropdown">
            <span role="status">Signed in as {session.account.login}</span>
            <button className="button button-outline" type="button" disabled={busy} onClick={() => void logout()}>
              {busy ? 'Signing out…' : 'Sign out'}
            </button>
            {error && <span role="alert">{error}</span>}
          </div>
        </details>
      )}
      {error && session.kind !== 'authenticated' && <span className="account-error" role="alert">{error}</span>}
    </div>
  )
}
