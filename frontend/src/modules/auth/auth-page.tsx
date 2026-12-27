import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ThemeToggle } from '@/components/theme-toggle'
import { AuthForm, type AuthMode } from './auth-form'
import { useAuth } from './auth-store'
import { landingFor, safeNext } from './safe-next'

/** `/login` and `/signup`, for direct links. Both return to `?next=`. */
export function AuthPage({ mode }: { mode: AuthMode }) {
  const auth = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const defaultEmail = (location.state as { email?: string } | null)?.email
  const next = safeNext(params.get('next'))

  if (auth.status === 'signed-in') return <Navigate to={landingFor(auth.user.role, params.get('next'))} replace />

  const query = params.get('next') ? `?next=${encodeURIComponent(next)}` : ''

  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center justify-between border-b border-border px-4">
        <Link
          to={next}
          className="flex items-baseline gap-1.5 rounded-sm text-[15px] font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Krikbuzz
          <span className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">Live</span>
        </Link>
        <ThemeToggle />
      </header>

      {/* A small, confident heading on the night surface; the form sits on the light sheet below. */}
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-end sm:justify-center sm:py-10">
        <div className="px-5 pb-5">
          <h1 id="auth-heading" className="text-h1 font-semibold">
            {mode === 'login' ? 'Sign in' : 'Join the match'}
          </h1>
          <p className="mt-1.5 max-w-xs text-ink-2">
            {mode === 'login'
              ? 'Your predictions and chat are where you left them.'
              : 'Call each over, climb the leaderboard and chat with other fans.'}
          </p>
        </div>
        <section
          aria-labelledby="auth-heading"
          className="theme-sheet rounded-t-xl px-5 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-xl"
        >
          <AuthForm
            mode={mode}
            defaultEmail={defaultEmail}
            onModeChange={(nextMode, email) => navigate(`/${nextMode}${query}`, { replace: true, state: { email } })}
            onSuccess={(user) => navigate(landingFor(user.role, params.get('next')), { replace: true })}
          />
        </section>
      </div>
    </main>
  )
}
