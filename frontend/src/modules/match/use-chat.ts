/*
 * Follows a match's chat on `/ws/chat`. The socket opens with the latest
 * messages, then sends each new one. A reconnect gets the latest messages
 * again; they are merged by id, so nothing shows twice.
 */
import { useCallback, useEffect, useState } from 'react'
import type { ChatMessage } from './fan-api'
import { backoffMs, type FeedStatus } from './use-live-feed'

/** The server keeps about this many; more than that only grows the page. */
const MAX_SHOWN = 150
const FINAL_CLOSE_CODES = new Set([4400, 4404])

type Frame = { type: 'chat-history'; messages: ChatMessage[] } | { type: 'chat'; message: ChatMessage }

/** Same origin in development (Vite proxies /ws); next to the ball socket in production. */
function chatUrl(matchId: string): string {
  const base = import.meta.env.VITE_WS_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
  return `${base}/chat?matchId=${encodeURIComponent(matchId)}`
}

/** Adds messages by id, oldest first, keeping the newest `MAX_SHOWN`. */
function merge(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(current.map((m) => [m.id, m]))
  for (const m of incoming) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-MAX_SHOWN)
}

export interface Chat {
  messages: ChatMessage[]
  /** `connecting` until the history arrives. */
  status: FeedStatus
  /** Adds a message this fan sent, before its copy comes back on the socket. */
  add: (message: ChatMessage) => void
}

/** Keeps the chat of `matchId` live while `enabled` (while the chat is on screen). */
export function useChat(matchId: string | undefined, enabled: boolean): Chat {
  // Kept with the match they belong to, so moving to the next match starts empty.
  const [held, setHeld] = useState<{ matchId: string | undefined; list: ChatMessage[] }>({ matchId, list: [] })
  const [status, setStatus] = useState<FeedStatus>('connecting')
  const messages = held.matchId === matchId ? held.list : []
  const setMessages = useCallback(
    (update: (current: ChatMessage[]) => ChatMessage[]) =>
      setHeld((h) => ({ matchId, list: update(h.matchId === matchId ? h.list : []) })),
    [matchId],
  )

  useEffect(() => {
    if (!matchId || !enabled) return
    let socket: WebSocket | null = null
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    let stopped = false
    let everOpened = false

    const connect = () => {
      if (stopped) return
      setStatus(everOpened ? 'reconnecting' : 'connecting')
      const ws = new WebSocket(chatUrl(matchId))
      socket = ws
      ws.onmessage = (event) => {
        let frame: Frame
        try {
          frame = JSON.parse(String(event.data)) as Frame
        } catch {
          return
        }
        if (frame.type === 'chat-history') {
          everOpened = true
          attempt = 0
          setStatus('live')
          setMessages((current) => merge(current, frame.messages))
        } else if (frame.type === 'chat') {
          setMessages((current) => merge(current, [frame.message]))
        }
      }
      ws.onclose = (event) => {
        if (socket !== ws || stopped) return
        if (FINAL_CLOSE_CODES.has(event.code)) {
          stopped = true
          setStatus('closed')
          return
        }
        setStatus('reconnecting')
        retryTimer = setTimeout(connect, backoffMs(attempt))
        attempt += 1
      }
    }

    const onOnline = () => {
      if (stopped || socket?.readyState === WebSocket.OPEN) return
      clearTimeout(retryTimer)
      connect()
    }

    connect()
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('online', onOnline)
      stopped = true
      clearTimeout(retryTimer)
      socket?.close(1000)
    }
  }, [matchId, enabled, setMessages])

  const add = useCallback((message: ChatMessage) => setMessages((current) => merge(current, [message])), [setMessages])
  return { messages, status: enabled ? status : 'closed', add }
}
