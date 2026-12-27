import { useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ThemeToggle } from '@/components/theme-toggle'
import { Button } from '@/components/ui/button'
import { logOut, useAuth } from '@/modules/auth/auth-store'

/**
 * Top bar: brand on the left, the account on the right (plus the simulator link for admins). Quiet, so the scorebug leads.
 * `back` adds a link to all matches before the brand, for pages inside a match.
 */
export function AppHeader({ back = false }: { back?: boolean }) {
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const next = encodeURIComponent(location.pathname + location.search)

  async function handleSignOut(): Promise<void> {
    setSigningOut(true)
    try {
      await logOut()
      // Match pages and the simulator need an account: go back to the cards, not to the sign-in page.
      navigate('/', { replace: true })
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-2">
        {back && (
          <>
            <Button asChild variant="ghost" size="sm" className="-ml-2 h-9 gap-1 px-2 text-ink-2 hover:text-sightscreen">
              <Link to="/">
                <ChevronLeft aria-hidden="true" />
                <span className="hidden sm:inline">All matches</span>
                <span className="sr-only sm:hidden">All matches</span>
              </Link>
            </Button>
            <span aria-hidden="true" className="h-4 w-px bg-rule-strong" />
          </>
        )}
        <Link
          to="/"
          className="flex items-baseline gap-1.5 rounded-sm text-[15px] font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Krikbuzz
          <span className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">Live</span>
        </Link>
      </div>

      {/* aria-live so screen readers hear "Signed in as …" once the session is restored */}
      <div aria-live="polite" className="flex min-w-0 items-center gap-2 text-sm">
        {auth.status === 'loading' && <span className="h-8 w-16 animate-pulse rounded-md bg-muted" aria-hidden="true" />}
        {auth.status === 'signed-out' && (
          <Button asChild variant="secondary" size="sm" className="h-9 px-3">
            <Link to={`/login?next=${next}`}>Sign in</Link>
          </Button>
        )}
        {auth.status === 'signed-in' && (
          <>
            {auth.user.role === 'admin' && (
              <Button asChild variant="secondary" size="sm" className="h-9 px-3">
                {location.pathname.startsWith('/admin') ? <Link to="/matches/demo">Fan view</Link> : <Link to="/admin">Simulator</Link>}
              </Button>
            )}
            <span className="truncate text-xs text-ink-2">
              <span className="sr-only">Signed in as </span>
              {auth.user.name}
            </span>
            <Button variant="ghost" size="sm" className="h-9" disabled={signingOut} onClick={handleSignOut}>
              Sign out
            </Button>
          </>
        )}
        <ThemeToggle />
      </div>
    </header>
  )
}
