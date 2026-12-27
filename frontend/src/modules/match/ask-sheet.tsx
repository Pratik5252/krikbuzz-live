import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { ASK_REFUSAL, askMatch } from './fan-api'

/** Questions the empty sheet offers, each one the scorecard can answer. */
const STARTERS = ['Who is the top scorer?', 'Who has the best economy?', 'How many runs in the powerplay?']

/** One question and what came back for it. */
type Exchange =
  | { id: number; question: string; state: 'waiting' }
  | { id: number; question: string; state: 'answered' | 'refused'; answer: string }

/** Words for a question the server did not answer, by status. */
function askError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'No answer came back. Ask again.'
  switch (error.status) {
    case 0:
      return 'You’re offline. Your question is still in the box.'
    case 400:
      return 'Questions are 1 to 300 characters.'
    case 404:
      return 'This match no longer exists.'
    case 429:
      return 'That’s 5 questions in a minute. Wait a moment, then ask again.'
    case 503:
      return error.retryAfterS === null
        ? 'Ask the match is switched off right now.'
        : `Answers are busy. Try again in ${error.retryAfterS} s.`
    default:
      return 'No answer came back. Ask again.'
  }
}

/**
 * "Ask the match": a labelled button that opens a bottom sheet of questions
 * and answers. Floats bottom right on mobile; `inline` places it in a column
 * header on desktop. Asking needs an account.
 */
export function AskSheet({ matchId, inline = false }: { matchId: string; inline?: boolean }) {
  const id = useId()
  const requireAuth = useRequireAuth()
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [error, setError] = useState<string | null>(null)
  const nextId = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const waiting = exchanges.some((e) => e.state === 'waiting')

  // Keep the newest exchange in view.
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [exchanges])

  function ask(question: string): void {
    if (!question || waiting) return
    requireAuth({ action: 'ask the match', detail: 'Answers come only from this match’s stored data.' }, () => {
      const exchangeId = nextId.current++
      setError(null)
      setExchanges((list) => [...list, { id: exchangeId, question, state: 'waiting' }])
      askMatch(matchId, question)
        .then((answer) => {
          const state = answer === ASK_REFUSAL ? 'refused' : 'answered'
          setExchanges((list) => list.map((e) => (e.id === exchangeId ? { ...e, state, answer } : e)))
          formRef.current?.reset()
        })
        .catch((err: unknown) => {
          // The question stays in the box, so the fan can send it again.
          setExchanges((list) => list.filter((e) => e.id !== exchangeId))
          setError(askError(err))
        })
    })
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    ask(String(new FormData(event.currentTarget).get('question') ?? '').trim())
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

        {exchanges.length === 0 ? (
          <div className="flex flex-col gap-2 px-4">
            <p className="text-ink-2">Ask about scores, batters, bowlers, overs or the chase.</p>
            <ul aria-label="Try a question" className="flex flex-wrap gap-2">
              {STARTERS.map((question) => (
                <li key={question}>
                  <Button type="button" variant="outline" size="sm" disabled={waiting} onClick={() => ask(question)}>
                    {question}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol ref={listRef} aria-label="Answers" aria-live="polite" className="flex max-h-[50dvh] flex-col gap-3 overflow-y-auto px-4">
            {exchanges.map((item) => (
              <li key={item.id} className="flex flex-col gap-1.5">
                <p className="self-end rounded-md bg-stand-raised px-3 py-2 text-ink-2">{item.question}</p>
                <div className="rounded-md border border-border bg-stand px-3 py-2.5">
                  {item.state === 'waiting' ? (
                    <p className="animate-pulse text-ink-3">Reading the match data…</p>
                  ) : (
                    <>
                      <p className={item.state === 'refused' ? 'text-ink-2' : 'text-sightscreen'}>{item.answer}</p>
                      {item.state === 'answered' && (
                        <p className="mt-1.5 border-t border-border pt-1.5 text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">
                          From match data
                        </p>
                      )}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}

        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-1.5 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex gap-2">
            <label htmlFor={`${id}-q`} className="sr-only">
              Question
            </label>
            <Input
              id={`${id}-q`}
              name="question"
              placeholder="Who has the best strike rate?"
              autoComplete="off"
              maxLength={300}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={() => error && setError(null)}
            />
            <Button type="submit" size="lg" disabled={waiting}>
              Ask
            </Button>
          </div>
          {error && (
            <p id={`${id}-error`} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
        </form>
      </DrawerContent>
    </Drawer>
  )
}
