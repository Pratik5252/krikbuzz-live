import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { AppHeader } from '@/components/app-header'

export function NotFoundPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <AppHeader />
      <main className="flex flex-1 flex-col items-start justify-center gap-4 px-4 pb-24">
        <h1 className="text-5xl leading-none font-bold tracking-tight">No match here</h1>
        <p className="text-muted-foreground">This page doesn’t exist. The live match is one tap away.</p>
        <Button asChild size="lg" className="h-11 px-4">
          <Link to="/matches/demo">Go to the live match</Link>
        </Button>
      </main>
    </div>
  )
}
