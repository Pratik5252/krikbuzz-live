import { useId, type FormEvent } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'

/* SAMPLE exchange until POST /api/matches/:id/ask is wired. */
const SAMPLE = [
  {
    question: 'How many boundaries has Mehta hit?',
    answer: 'Mehta has hit 6 fours and 2 sixes in 38 balls.',
    source: 'Innings 2, balls 1–98',
  },
  {
    question: 'What is his record at this ground?',
    answer: 'The match data doesn’t cover past matches, so I can’t answer that.',
    refused: true,
  },
]

/**
 * "Ask the match": a labelled button that opens a bottom sheet. Floats
 * bottom right on mobile; `inline` places it in a column header on desktop.
 */
export function AskSheet({ inline = false }: { inline?: boolean }) {
  const id = useId()
  const requireAuth = useRequireAuth()

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    requireAuth({ action: 'ask the match', detail: 'Answers come only from this match’s stored data.' }, () => {})
  }

  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button
          variant="secondary"
          size={inline ? 'sm' : 'lg'}
          className={
            inline
              ? ''
              : 'fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 border-input bg-stand-high hover:bg-stand-raised'
          }
        >
          <MessageCircleQuestion aria-hidden="true" />
          {inline ? 'Ask the match' : 'Ask'}
        </Button>
      </DrawerTrigger>
      <DrawerContent className="mx-auto max-w-lg">
        <DrawerHeader className="px-4 pt-3 text-left group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <DrawerTitle>Ask the match</DrawerTitle>
          <DrawerDescription className="text-ink-3">
            Answers use only this match’s ball data. No guessing.
          </DrawerDescription>
        </DrawerHeader>

        <ol aria-label="Answers" className="flex flex-col gap-3 overflow-y-auto px-4">
          {SAMPLE.map((item) => (
            <li key={item.question} className="flex flex-col gap-1.5">
              <p className="self-end rounded-md bg-stand-raised px-3 py-2 text-ink-2">{item.question}</p>
              <div className="rounded-md border border-border bg-stand px-3 py-2.5">
                <p className={item.refused ? 'text-ink-2' : 'text-sightscreen'}>{item.answer}</p>
                {item.source && (
                  <p className="mt-1.5 flex items-center gap-1.5 border-t border-border pt-1.5 text-caption text-ink-3">
                    <span className="font-medium tracking-[0.06em] uppercase">From match data</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.source}</span>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>

        <form onSubmit={handleSubmit} className="flex gap-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <label htmlFor={`${id}-q`} className="sr-only">
            Question
          </label>
          <Input id={`${id}-q`} name="question" placeholder="Who has the best strike rate?" autoComplete="off" />
          <Button type="submit" size="lg">
            Ask
          </Button>
        </form>
      </DrawerContent>
    </Drawer>
  )
}
