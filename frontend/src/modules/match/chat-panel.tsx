import { useId, useState, type FormEvent } from 'react'
import { SendHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import type { ChatMessage } from './sample-match'

/** Fan chat: dense messages, input pinned under them. Sending needs an account. */
export function ChatPanel({ messages }: { messages: ChatMessage[] }) {
  const id = useId()
  const requireAuth = useRequireAuth()
  const [sent, setSent] = useState<ChatMessage[]>([])

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const form = event.currentTarget
    const text = String(new FormData(form).get('text') ?? '').trim()
    if (!text) return
    requireAuth({ action: 'chat', detail: 'Your message stays in the box until you’re in.' }, () => {
      // SAMPLE: kept locally until POST /api/matches/:id/chat is wired.
      setSent((prev) => [...prev, { id: Date.now(), name: 'You', text, at: '16.2' }])
      form.reset()
    })
  }

  const all = [...messages, ...sent]

  return (
    <section aria-labelledby={`${id}-heading`} className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <h2 id={`${id}-heading`} className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">
          Fan chat
        </h2>
        <p className="text-xs text-ink-3">Moderated by AI</p>
      </div>

      {all.length === 0 ? (
        <p className="flex-1 px-4 py-10 text-center text-ink-3">No messages yet. Say something about the match.</p>
      ) : (
        <ol aria-label="Messages" className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-4 pb-3">
          {all.map((m) => (
            <li key={m.id} className="flex flex-col gap-0.5">
              <p className="flex items-baseline gap-2 text-xs">
                <span className={m.name === 'You' ? 'font-semibold text-sightscreen' : 'font-medium text-ink-2'}>{m.name}</span>
                <span className="text-ink-3 tabular-nums">{m.at}</span>
              </p>
              <p className="text-sightscreen">{m.text}</p>
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-1.5 border-t border-border px-4 py-3">
        <label htmlFor={`${id}-text`} className="sr-only">
          Message
        </label>
        <div className="flex gap-2">
          <Input id={`${id}-text`} name="text" maxLength={280} placeholder="Say something about the match" autoComplete="off" />
          <Button type="submit" variant="secondary" size="icon-lg" aria-label="Send message">
            <SendHorizontal />
          </Button>
        </div>
        <p className="text-caption text-ink-3">Up to 5 messages every 10 seconds.</p>
      </form>
    </section>
  )
}
