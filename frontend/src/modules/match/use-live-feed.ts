/*
 * Follows a match over the WebSocket. Each connection asks for the balls
 * after the newest one the page holds (`since`), so a reconnect replays
 * exactly what was missed, in order, before the live ones. Balls go into the
 * same query cache entry `GET .../balls` filled, so the screen has one list.
 */
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ballsQuery, mergeBalls, type BallEvent } from './live-match'

/** `connecting` first time, `live` once open, `reconnecting` after a drop, `closed` when there is nothing more to follow. */
export type FeedStatus = 'connecting' | 'live' | 'reconnecting' | 'closed'

/** The socket closes with these when retrying cannot help: a bad request or no such match. */
const FINAL_CLOSE_CODES = new Set([4400, 4404])
const MAX_BACKOFF_MS = 15_000

/** Same origin in development (Vite proxies /ws); the backend's own host in production. */
function socketUrl(matchId: string, since: number): string {
  const base = import.meta.env.VITE_WS_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
  return `${base}?matchId=${encodeURIComponent(matchId)}&since=${since}`
}

/**
 * Wait before reconnect attempt `n` (0-based): doubling from 1 s up to 15 s,
 * with the upper half random so a crowd dropped at once does not return at once.
 */
export function backoffMs(attempt: number): number {
  const cap = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt)
  return cap / 2 + Math.random() * (cap / 2)
}

/**
 * Keeps the ball list of `matchId` live while `enabled`. Stops for good when
 * the last ball of the match arrives or the server says the match does not exist.
 */
export function useLiveFeed(matchId: string | undefined, enabled: boolean): FeedStatus {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<FeedStatus>('connecting')

  useEffect(() => {
    if (!matchId || !enabled) return
    const key = ballsQuery(matchId).queryKey
    let socket: WebSocket | null = null
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    let stopped = false
    let everOpened = false
    // A replay can bring hundreds of balls at once: add them in one render per frame.
    let pending: BallEvent[] = []
    let frame = 0

    const flush = () => {
      frame = 0
      const batch = pending
      pending = []
      queryClient.setQueryData<BallEvent[]>(key, (current) => mergeBalls(current, batch))
    }

    const stop = () => {
      stopped = true
      clearTimeout(retryTimer)
      socket?.close(1000)
      setStatus('closed')
    }

    const connect = () => {
      if (stopped) return
      // Only one socket at a time; the old one's close is ignored below.
      const old = socket
      socket = null
      old?.close(1000)
      const since = queryClient.getQueryData<BallEvent[]>(key)?.at(-1)?.seq ?? 0
      setStatus(everOpened ? 'reconnecting' : 'connecting')
      const ws = new WebSocket(socketUrl(matchId, since))
      socket = ws

      ws.onopen = () => {
        everOpened = true
        setStatus('live')
      }
      ws.onmessage = (message) => {
        let ball: BallEvent
        try {
          ball = JSON.parse(String(message.data)) as BallEvent
        } catch {
          return
        }
        if (ball.type !== 'ball') return
        attempt = 0 // the connection works
        pending.push(ball)
        frame ||= requestAnimationFrame(flush)
        if (ball.result) {
          cancelAnimationFrame(frame)
          flush()
          stop()
        }
      }
      ws.onclose = (event) => {
        if (socket !== ws || stopped) return
        if (FINAL_CLOSE_CODES.has(event.code)) {
          stop()
          return
        }
        setStatus('reconnecting')
        retryTimer = setTimeout(connect, backoffMs(attempt))
        attempt += 1
      }
    }

    // Back online: try now instead of waiting out the backoff.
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
      if (frame) cancelAnimationFrame(frame)
      if (pending.length) flush()
      socket?.close(1000)
    }
  }, [matchId, enabled, queryClient])

  return enabled ? status : 'closed'
}
