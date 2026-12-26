import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { logOut, useAuth } from '@/modules/auth/auth-store'

/** Top bar: brand on the left, the fan's account on the right. */
export function AppHeader() {
  const auth = useAuth()
  const location = useLocation()
  const [signingOut, setSigningOut] = useState(false)
  const next = encodeURIComponent(location.pathname + location.search)

  async function handleSignOut(): Promise<void> {
    setSigningOut(true)
    try {
      await logOut()
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <header className="flex h-14 items-center justify-between gap-3 px-4">
      <Link
        to="/matches/demo"
        className="rounded-sm font-heading text-xl font-bold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        Krikbuzz Live
      </Link>

      {/* aria-live so screen readers hear "Signed in as …" once the session is restored */}
      <div aria-live="polite" className="flex min-w-0 items-center gap-2 text-sm">
        {auth.status === 'loading' && <span className="h-8 w-20 animate-pulse rounded-lg bg-muted" aria-hidden="true" />}
        {auth.status === 'signed-out' && (
          <Button asChild variant="outline" className="h-10 px-4">
            <Link to={`/login?next=${next}`}>Sign in</Link>
          </Button>
        )}
        {auth.status === 'signed-in' && (
          <>
            <span className="truncate text-muted-foreground">
              <span className="sr-only">Signed in as </span>
              {auth.user.name}
            </span>
            <Button variant="ghost" className="h-10 px-3" disabled={signingOut} onClick={handleSignOut}>
              Sign out
            </Button>
          </>
        )}
      </div>
    </header>
  )
}
