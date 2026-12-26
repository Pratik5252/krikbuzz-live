import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Subscription } from 'rxjs';
import type { BallEvent } from '../types/match.types.js';
import { MatchEventsService } from './match-events.service.js';

/** The part of a `ws` socket the hub uses, so tests can pass a fake. */
export interface LiveSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  terminate(): void;
}

const OPEN = 1;
/** A socket this far behind is dropped rather than buffered without limit. */
const MAX_BUFFERED_BYTES = 1024 * 1024;

/** One connected fan. */
interface Subscriber {
  socket: LiveSocket;
  room: string;
  /** Replaying: live balls wait in `buffer` until the history is sent. */
  mode: 'replaying' | 'live';
  buffer: { seq: number; data: string }[];
  /** The highest seq sent, so nothing is sent twice. */
  lastSeq: number;
}

/** `id:<uuid>` for a match, `slug:<slug>` for an alias such as `demo` that follows the loop. */
export function roomFor(matchIdOrSlug: string, isId: boolean): string {
  return `${isId ? 'id' : 'slug'}:${matchIdOrSlug.toLowerCase()}`;
}

/**
 * Fan-out: match rooms of open sockets, and reconnect replay. A
 * socket joins its room before the history is read, so a ball that arrives
 * during the read waits in its buffer; after the history the buffer is
 * flushed, skipping anything already sent. Every ball reaches the socket once,
 * in seq order. Each ball is serialised once, however many fans get it.
 */
@Injectable()
export class LiveHubService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveHubService.name);
  private readonly rooms = new Map<string, Set<Subscriber>>();
  private readonly bySocket = new Map<LiveSocket, Subscriber>();
  private subscription: Subscription | null = null;

  constructor(private readonly bus: MatchEventsService) {}

  onModuleInit(): void {
    this.subscription = this.bus.events.subscribe((event) => {
      if (event.kind !== 'ball') return;
      const data = JSON.stringify(event.event);
      this.publish([roomFor(event.matchId, true), roomFor(event.slug, false)], event.event.seq, data);
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** Replay step 1: join the room in replay mode, before reading any history. */
  join(socket: LiveSocket, room: string, since: number): void {
    const subscriber: Subscriber = { socket, room, mode: 'replaying', buffer: [], lastSeq: since };
    let members = this.rooms.get(room);
    if (!members) this.rooms.set(room, (members = new Set()));
    members.add(subscriber);
    this.bySocket.set(socket, subscriber);
  }

  /** Replay steps 2-4: send the history, flush what arrived meanwhile, go live. */
  completeReplay(socket: LiveSocket, history: readonly BallEvent[]): void {
    const subscriber = this.bySocket.get(socket);
    if (!subscriber) return; // closed while the history was read
    for (const ball of history) this.deliver(subscriber, ball.seq, JSON.stringify(ball));
    for (const queued of subscriber.buffer) this.deliver(subscriber, queued.seq, queued.data);
    subscriber.buffer = [];
    subscriber.mode = 'live';
  }

  leave(socket: LiveSocket): void {
    const subscriber = this.bySocket.get(socket);
    if (!subscriber) return;
    this.bySocket.delete(socket);
    const members = this.rooms.get(subscriber.room);
    members?.delete(subscriber);
    if (members?.size === 0) this.rooms.delete(subscriber.room);
  }

  /** Sends a stored ball to every socket in the given rooms. */
  publish(rooms: readonly string[], seq: number, data: string): void {
    for (const room of rooms) {
      const members = this.rooms.get(room);
      if (!members) continue;
      for (const subscriber of members) {
        if (subscriber.mode === 'replaying') subscriber.buffer.push({ seq, data });
        else this.deliver(subscriber, seq, data);
      }
    }
  }

  /** Open sockets, for logs and tests. */
  get connections(): number {
    return this.bySocket.size;
  }

  private deliver(subscriber: Subscriber, seq: number, data: string): void {
    if (seq <= subscriber.lastSeq) return;
    const { socket } = subscriber;
    if (socket.readyState !== OPEN) return;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.logger.warn(`Dropping a socket ${socket.bufferedAmount} bytes behind`);
      this.leave(socket);
      socket.terminate();
      return;
    }
    socket.send(data);
    subscriber.lastSeq = seq;
  }
}
