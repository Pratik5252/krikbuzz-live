import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { sendOrDrop, type RoomSocket } from '../../../core/ws/socket-rooms.js';
import type { BallEvent } from '../types/match.types.js';
import { MatchEventsService } from './match-events.service.js';

/** The part of a `ws` socket the hub uses, so tests can pass a fake. */
export type LiveSocket = RoomSocket;

/** A frame held back while its socket replays. */
type Queued =
  | { kind: 'ball'; seq: number; data: string }
  | { kind: 'frame'; data: string };

/** One connected fan. */
interface Subscriber {
  socket: LiveSocket;
  room: string;
  /** Replaying: live frames wait in `buffer` until the history is sent. */
  mode: 'replaying' | 'live';
  buffer: Queued[];
  /** The highest seq sent, so nothing is sent twice. */
  lastSeq: number;
  /** The `since` the socket connected with. */
  since: number;
  /** Set once the socket asks for commentary frames; it keeps them after its token expires. */
  commentary: boolean;
  /** Until when (epoch ms) a signed-in fan counts as watching on this socket; 0 for none. */
  watcherUntil: number;
}

/** What `optIn` reports, so the caller can send the line of the ball the socket reconnected at. */
export interface OptIn {
  /** True the first time this socket opts in, false when it renews with a fresh token. */
  first: boolean;
  room: string;
  since: number;
}

/** `id:<uuid>` for a match, `slug:<slug>` for an alias such as `demo` that follows the loop. */
export function roomFor(matchIdOrSlug: string, isId: boolean): string {
  return `${isId ? 'id' : 'slug'}:${matchIdOrSlug.toLowerCase()}`;
}

/**
 * Fan-out: match rooms of open sockets, reconnect replay, and the AI lines
 * sent to sockets that asked for them. A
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
      if (event.kind === 'ball') {
        this.publish(
          [roomFor(event.matchId, true), roomFor(event.slug, false)],
          event.event.seq,
          JSON.stringify(event.event),
        );
      } else if (event.kind === 'commentary') {
        this.publishCommentary(
          [roomFor(event.frame.matchId, true), roomFor(event.slug, false)],
          JSON.stringify(event.frame),
        );
      } else if (event.kind === 'frame') {
        this.publishFrame(
          [roomFor(event.matchId, true), roomFor(event.slug, false)],
          JSON.stringify(event.frame),
        );
      }
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** Replay step 1: join the room in replay mode, before reading any history. */
  join(socket: LiveSocket, room: string, since: number): void {
    const subscriber: Subscriber = {
      socket,
      room,
      mode: 'replaying',
      buffer: [],
      lastSeq: since,
      since,
      commentary: false,
      watcherUntil: 0,
    };
    let members = this.rooms.get(room);
    if (!members) this.rooms.set(room, (members = new Set()));
    members.add(subscriber);
    this.bySocket.set(socket, subscriber);
  }

  /** Replay steps 2-4: send the history, flush what arrived meanwhile, go live. */
  completeReplay(socket: LiveSocket, history: readonly BallEvent[]): void {
    const subscriber = this.bySocket.get(socket);
    if (!subscriber) return; // closed while the history was read
    for (const ball of history)
      this.deliver(subscriber, ball.seq, JSON.stringify(ball));
    for (const queued of subscriber.buffer) {
      if (queued.kind === 'ball')
        this.deliver(subscriber, queued.seq, queued.data);
      else this.sendFrame(subscriber, queued.data);
    }
    subscriber.buffer = [];
    subscriber.mode = 'live';
  }

  /**
   * Marks the socket as a signed-in fan watching until `expiresAt` (epoch ms)
   * and starts sending it commentary frames. Null for a socket that has left.
   */
  optIn(socket: LiveSocket, expiresAt: number): OptIn | null {
    const subscriber = this.bySocket.get(socket);
    if (!subscriber) return null;
    const first = !subscriber.commentary;
    subscriber.commentary = true;
    subscriber.watcherUntil = Math.max(subscriber.watcherUntil, expiresAt);
    return { first, room: subscriber.room, since: subscriber.since };
  }

  /** True while at least one signed-in fan watches the match, by its id room or its slug room. */
  hasWatcher(matchId: string, slug: string): boolean {
    const now = Date.now();
    for (const room of [roomFor(matchId, true), roomFor(slug, false)]) {
      for (const subscriber of this.rooms.get(room) ?? [])
        if (subscriber.watcherUntil > now) return true;
    }
    return false;
  }

  /** Sends one commentary frame to one opted-in socket; held while it replays. */
  sendCommentary(socket: LiveSocket, data: string): void {
    const subscriber = this.bySocket.get(socket);
    if (subscriber?.commentary) this.queueOrSend(subscriber, data);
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
        if (subscriber.mode === 'replaying')
          subscriber.buffer.push({ kind: 'ball', seq, data });
        else this.deliver(subscriber, seq, data);
      }
    }
  }

  /**
   * Sends a commentary frame to every opted-in socket in the given rooms. Not
   * deduplicated by seq: it is not part of the ball stream.
   */
  publishCommentary(rooms: readonly string[], data: string): void {
    for (const room of rooms) {
      for (const subscriber of this.rooms.get(room) ?? [])
        if (subscriber.commentary) this.queueOrSend(subscriber, data);
    }
  }

  /**
   * Sends a frame to every socket in the given rooms, opted in or not. Not
   * deduplicated by seq: it is not part of the ball stream.
   */
  publishFrame(rooms: readonly string[], data: string): void {
    for (const room of rooms) {
      for (const subscriber of this.rooms.get(room) ?? [])
        this.queueOrSend(subscriber, data);
    }
  }

  /** Open sockets, for logs and tests. */
  get connections(): number {
    return this.bySocket.size;
  }

  private deliver(subscriber: Subscriber, seq: number, data: string): void {
    if (seq <= subscriber.lastSeq) return;
    // A closed socket or one dropped for being too far behind leaves its room.
    if (sendOrDrop(subscriber.socket, data, this.logger))
      subscriber.lastSeq = seq;
    else this.leave(subscriber.socket);
  }

  private queueOrSend(subscriber: Subscriber, data: string): void {
    if (subscriber.mode === 'replaying')
      subscriber.buffer.push({ kind: 'frame', data });
    else this.sendFrame(subscriber, data);
  }

  private sendFrame(subscriber: Subscriber, data: string): void {
    if (!sendOrDrop(subscriber.socket, data, this.logger))
      this.leave(subscriber.socket);
  }
}
