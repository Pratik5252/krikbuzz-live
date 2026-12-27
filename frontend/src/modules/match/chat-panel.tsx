import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { PanelRightClose, SendHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { useAuth } from '@/modules/auth/auth-store'
import { sendChat, type ChatMessage } from './fan-api'
import type { FeedStatus } from './use-live-feed'

interface ChatPanelProps {
  matchId: string
  messages: ChatMessage[]
  status: FeedStatus
  /** Adds the fan's own message at once, before the socket echoes it. */
  onSent: (message: ChatMessage) => void
  /** False once the match is over: reading stays, sending stops. */
  open: boolean
  /** Wide screens: folds the chat into a slim strip. Absent on mobile, where chat is a tab. */
  onCollapse?: () => void
}

/** Widths of the message lines in the loading rows. */
const SKELETON_MESSAGES = ['w-3/4', 'w-1/2', 'w-5/6', 'w-2/5', 'w-2/3']

/** The chat while its history loads: rows in the shape of messages. */
function ChatSkeleton() {
  return (
    <div className="flex-1">
      <span role="status" className="sr-only">
        Loading the chat…
      </span>
      <ul aria-hidden="true" className="flex flex-col gap-3.5 px-4 pt-3">
        {SKELETON_MESSAGES.map((width, i) => (
          <li key={i} className="flex flex-col gap-1.5">
            <div className="flex gap-2">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className={`h-3.5 ${width}`} />
          </li>
        ))}
      </ul>
    </div>
  )
}

const TIME = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

/** Words for a refused message, by status. */
function sendError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Your message didn’t send. Try again.'
  switch (error.status) {
    case 0:
      return 'You’re offline. Your message is still in the box.'
    case 400:
      return 'Messages are 1 to 280 characters.'
    case 409:
      return 'This match is over, so its chat is closed.'
    case 422:
      return 'That message breaks the chat rules, so it wasn’t sent.'
    case 429:
      return 'That’s 5 messages in 10 seconds. Wait a few seconds, then send again.'
    case 503:
      return error.retryAfterS
        ? `Messages can’t be checked right now. Your message is still in the box: send it again in ${error.retryAfterS} s.`
        : 'Messages can’t be checked right now. Your message is still in the box: send it again shortly.'
    default:
      return 'Your message didn’t send. Try again.'
  }
}

/** Fan chat: dense messages, newest at the bottom, input pinned under them. Sending needs an account. */
export function ChatPanel({ matchId, messages, status, onSent, open, onCollapse }: ChatPanelProps) {
  const id = useId()
  const requireAuth = useRequireAuth()
  const auth = useAuth()
  const myId = auth.status === 'signed-in' ? auth.user.id : null
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const stickToBottom = useRef(true)

  // Follow new messages only while the fan is at the bottom, so scrolling back is not undone.
  useEffect(() => {
    const list = listRef.current
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight
  }, [messages])

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const form = event.currentTarget
    const text = String(new FormData(form).get('text') ?? '').trim()
    if (!text || sending) return
    requireAuth({ action: 'chat', detail: 'Your message stays in the box until you’re in.' }, () => {
      setSending(true)
      setError(null)
      sendChat(matchId, text)
        .then((message) => {
          onSent(message)
          stickToBottom.current = true
          form.reset()
        })
        .catch((err: unknown) => setError(sendError(err)))
        .finally(() => setSending(false))
    })
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border pr-2 pl-4">
        <h2 id={`${id}-heading`} className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">
          Fan chat
        </h2>
        <div className="flex items-center gap-2">
          {status === 'reconnecting' && (
            <p role="status" className="text-xs text-ink-3">
              Reconnecting…
            </p>
          )}
          {onCollapse && (
            <Button variant="ghost" size="icon-sm" aria-label="Hide chat" aria-expanded="true" onClick={onCollapse}>
              <PanelRightClose />
            </Button>
          )}
        </div>
      </div>

      {status === 'connecting' && messages.length === 0 ? (
        <ChatSkeleton />
      ) : messages.length === 0 ? (
        <p className="flex-1 px-4 py-10 text-center text-ink-3">No messages yet. Say something about the match.</p>
      ) : (
        <ol
          ref={listRef}
          aria-label="Messages"
          aria-live="polite"
          aria-relevant="additions"
          onScroll={(e) => {
            const el = e.currentTarget
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
          }}
          className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-4 pt-3 pb-3"
        >
          {messages.map((m) => {
            const mine = m.userId === myId
            return (
              <li key={m.id} className="flex animate-rise-in flex-col gap-0.5">
                <p className="flex items-baseline gap-2 text-xs">
                  <span className={mine ? 'font-semibold text-sightscreen' : 'font-medium text-ink-2'}>{mine ? 'You' : m.name}</span>
                  <time dateTime={m.createdAt} className="text-ink-3 tabular-nums">
                    {TIME.format(new Date(m.createdAt))}
                  </time>
                </p>
                <p className="break-words text-sightscreen">{m.text}</p>
              </li>
            )
          })}
        </ol>
      )}

      {open ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-1.5 border-t border-border px-4 py-3">
          <label htmlFor={`${id}-text`} className="sr-only">
            Message
          </label>
          <div className="flex gap-2">
            <Input
              id={`${id}-text`}
              name="text"
              maxLength={280}
              placeholder="Say something about the match"
              autoComplete="off"
              aria-describedby={`${id}-hint`}
              aria-invalid={error ? true : undefined}
              onChange={() => error && setError(null)}
            />
            <Button type="submit" variant="secondary" size="icon-lg" aria-label="Send message" disabled={sending}>
              <SendHorizontal />
            </Button>
          </div>
          <p id={`${id}-hint`} aria-live="polite" className={`text-caption ${error ? 'text-destructive' : 'text-ink-3'}`}>
            {error ?? 'Up to 5 messages every 10 seconds.'}
          </p>
        </form>
      ) : (
        <p className="border-t border-border px-4 py-3 text-caption text-ink-3">This match is over, so its chat is closed.</p>
      )}
    </section>
  )
}
