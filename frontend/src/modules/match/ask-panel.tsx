import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Mic } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { ASK_REFUSAL, askMatch } from './fan-api'
import { speak, useSpeechInput } from './use-speech-input'

/** Questions the empty panel offers, each one the scorecard can answer. */
const STARTERS = ['Who is the top scorer?', 'Who has the best economy?', 'How many runs in the powerplay?']

/** One question and what came back for it; `voice` when it was asked aloud, so the answer is read out. */
type Exchange =
  | { id: number; question: string; voice: boolean; state: 'waiting' }
  | { id: number; question: string; voice: boolean; state: 'answered' | 'refused'; answer: string }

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

/** The answer's place while the server reads the match data: lines in the shape of a short answer. */
function AnswerSkeleton() {
  return (
    <div className="flex flex-col gap-2 py-0.5">
      <span role="status" className="sr-only">
        Reading the match data…
      </span>
      <Skeleton className="h-3.5 w-11/12" />
      <Skeleton className="h-3.5 w-3/5" />
    </div>
  )
}

/**
 * "Ask the match": questions and answers about this match, in a view of its
 * own (a tab in the main column on wide screens, a bottom-bar tab on mobile).
 * The questions stay while the fan switches views, because the view stays
 * mounted. Asking needs an account. A fan can also ask aloud: the words fill
 * the box as they are heard, the question goes when they stop speaking, and
 * the answer is read out.
 */
export function AskPanel({ matchId }: { matchId: string }) {
  const id = useId()
  const requireAuth = useRequireAuth()
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [error, setError] = useState<string | null>(null)
  const nextId = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const waiting = exchanges.some((e) => e.state === 'waiting')

  // Keep the newest exchange in view.
  useEffect(() => {
    const box = scrollRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [exchanges])

  const speech = useSpeechInput({
    onText: (text, final) => {
      if (inputRef.current) inputRef.current.value = text
      if (final) ask(text, true)
    },
  })

  function ask(question: string, voice = false): void {
    if (!question || waiting) return
    requireAuth({ action: 'ask the match', detail: 'Answers come only from this match’s stored data.' }, () => {
      const exchangeId = nextId.current++
      setError(null)
      setExchanges((list) => [...list, { id: exchangeId, question, voice, state: 'waiting' }])
      askMatch(matchId, question)
        .then((answer) => {
          const state = answer === ASK_REFUSAL ? 'refused' : 'answered'
          setExchanges((list) => list.map((e) => (e.id === exchangeId ? { ...e, state, answer } : e)))
          formRef.current?.reset()
          if (voice) speak(answer)
        })
        .catch((err: unknown) => {
          // The question stays in the box, so the fan can send it again.
          setExchanges((list) => list.filter((e) => e.id !== exchangeId))
          setError(askError(err))
        })
    })
  }

  function toggleVoice(): void {
    if (speech.listening) return speech.stop()
    setError(null)
    requireAuth({ action: 'ask the match', detail: 'Answers come only from this match’s stored data.' }, speech.start)
  }

  const hint = error ?? speech.error ?? (speech.listening ? 'Listening… ask your question.' : 'Up to 5 questions a minute.')

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    ask(String(new FormData(event.currentTarget).get('question') ?? '').trim())
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pt-4 pb-4">
          <div className="flex flex-col gap-1">
            <h2 id={`${id}-heading`} className="text-lg font-semibold tracking-tight">
              Ask the match
            </h2>
            <p className="text-ink-3">Answers use only this match’s ball data. No guessing.</p>
          </div>

          {exchanges.length === 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-ink-2">Ask about scores, batters, bowlers, overs or the chase.</p>
              <ul aria-label="Try a question" className="flex flex-wrap gap-2">
                {STARTERS.map((question) => (
                  <li key={question}>
                    <Button type="button" variant="outline" size="sm" onClick={() => ask(question)}>
                      {question}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ol aria-label="Answers" aria-live="polite" className="flex flex-col gap-4">
              {exchanges.map((item) => (
                <li key={item.id} className="flex animate-rise-in flex-col gap-1.5">
                  <p className="max-w-[85%] self-end rounded-md bg-stand-raised px-3 py-2 text-ink-2">{item.question}</p>
                  <div
                    className={`max-w-[85%] self-start rounded-md border border-border bg-stand px-3 py-2 ${item.state === 'waiting' ? 'w-72' : ''}`}
                  >
                    {item.state === 'waiting' ? (
                      <AnswerSkeleton />
                    ) : (
                      <p className={`animate-view-in ${item.state === 'refused' ? 'text-ink-2' : 'text-sightscreen'}`}>{item.answer}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <form ref={formRef} onSubmit={handleSubmit} className="shrink-0 border-t border-border">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-4 py-3">
          <div className="flex gap-2">
            <label htmlFor={`${id}-q`} className="sr-only">
              Question
            </label>
            <Input
              ref={inputRef}
              id={`${id}-q`}
              name="question"
              placeholder="Who has the best strike rate?"
              autoComplete="off"
              maxLength={300}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-hint`}
              onChange={() => {
                if (error) setError(null)
                if (speech.error) speech.clearError()
              }}
            />
            {speech.supported && (
              <Button
                type="button"
                variant="outline"
                size="icon-lg"
                aria-label={speech.listening ? 'Stop listening' : 'Ask by voice'}
                aria-pressed={speech.listening}
                disabled={waiting}
                onClick={toggleVoice}
                className={speech.listening ? 'border-live text-live' : ''}
              >
                <Mic aria-hidden="true" className={speech.listening ? 'animate-live-pulse' : ''} />
              </Button>
            )}
            <Button type="submit" size="lg" disabled={waiting}>
              Ask
            </Button>
          </div>
          <p
            id={`${id}-hint`}
            aria-live="polite"
            className={`text-caption ${error || speech.error ? 'text-destructive' : 'text-ink-3'}`}
          >
            {hint}
          </p>
        </div>
      </form>
    </section>
  )
}
