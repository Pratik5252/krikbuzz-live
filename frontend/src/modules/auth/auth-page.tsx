import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import groundAtDusk from '@/assets/ground-at-dusk.jpg'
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
    <main className="theme-scene relative isolate flex min-h-dvh flex-col bg-background text-foreground">
      {/* A floodlit ground at dusk behind the top of the page, fading into the night surface
          so the heading stays readable. On wide screens it fills the page behind the card.
          The page stays dark in both themes (theme-scene), because the photo is a night scene. */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-[68dvh] overflow-hidden sm:h-full">
        <img src={groundAtDusk} alt="" className="size-full animate-trace-in object-cover object-[35%_40%]" />
        <div className="absolute inset-0 bg-linear-to-b from-night/25 via-night/55 via-55% to-night to-95% sm:from-night/55 sm:via-night/75" />
      </div>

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

      {/* A small, confident heading over the photo's fade; the form sits on the light sheet below. */}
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
          <p className="mt-5 text-center text-caption text-ink-3">
            Photo:{' '}
            <a
              href="https://www.flickr.com/photos/50453329@N00/125562747"
              target="_blank"
              rel="noreferrer"
              className="rounded-sm underline underline-offset-2 outline-none hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              Elliot and Emma
            </a>
            , CC BY 2.0
          </p>
        </section>
      </div>
    </main>
  )
}
