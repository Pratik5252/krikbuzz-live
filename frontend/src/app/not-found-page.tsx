import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { AppHeader } from '@/components/app-header'

export function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-start justify-center gap-3 px-4 pb-24">
        <p className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">404</p>
        <h1 className="text-h1 font-semibold">No match here</h1>
        <p className="text-ink-2">This page doesn’t exist. The live match is one tap away.</p>
        <Button asChild size="lg" className="mt-2">
          <Link to="/matches/demo">Go to the live match</Link>
        </Button>
      </main>
    </div>
  )
}
