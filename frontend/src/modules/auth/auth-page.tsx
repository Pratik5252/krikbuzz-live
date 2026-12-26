import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { AuthForm, type AuthMode } from './auth-form'
import { useAuth } from './auth-store'
import { safeNext } from './safe-next'

/** `/login` and `/signup`, for direct links. Both return to `?next=` (D34). */
export function AuthPage({ mode }: { mode: AuthMode }) {
  const auth = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const defaultEmail = (location.state as { email?: string } | null)?.email
  const next = safeNext(params.get('next'))

  if (auth.status === 'signed-in') return <Navigate to={next} replace />

  const query = params.get('next') ? `?next=${encodeURIComponent(next)}` : ''

  return (
    <main className="flex min-h-dvh flex-col">
      <header className="px-5 pt-5">
        <Link
          to={next}
          className="rounded-sm font-heading text-xl font-bold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Krikbuzz Live
        </Link>
      </header>

      {/* The heading owns the dark space as a scoreboard line; the form sits on the light sheet below. */}
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-end sm:justify-center sm:py-10">
        <div className="px-6 pb-6">
          <h1 id="auth-heading" className="text-7xl leading-[0.85] font-extrabold tracking-tight">
            {mode === 'login' ? 'Sign in' : 'Join the match'}
          </h1>
          <p className="mt-3 max-w-xs text-muted-foreground">
            {mode === 'login'
              ? 'Your predictions and chat are where you left them.'
              : 'Call each over, climb the leaderboard and chat with other fans.'}
          </p>
        </div>
        <section
          aria-labelledby="auth-heading"
          className="theme-sheet rounded-t-3xl px-6 pt-7 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-[inset_0_2px_0_var(--pitch)] sm:rounded-3xl"
        >
          <AuthForm
            mode={mode}
            defaultEmail={defaultEmail}
            onModeChange={(nextMode, email) => navigate(`/${nextMode}${query}`, { replace: true, state: { email } })}
            onSuccess={() => navigate(next, { replace: true })}
          />
        </section>
      </div>
    </main>
  )
}
