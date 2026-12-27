import { Logger } from '@nestjs/common';

/** The part of a `ws` socket a room uses, so tests can pass a fake. */
export interface RoomSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  terminate(): void;
}

const OPEN = 1;
const EMPTY: ReadonlySet<never> = new Set();
/** A socket this far behind is dropped rather than buffered without limit. */
export const MAX_BUFFERED_BYTES = 1024 * 1024;

/**
 * Sends `data` unless the socket is closed or too far behind. A socket over the
 * limit is terminated; returns false when it was not sent.
 */
export function sendOrDrop(
  socket: RoomSocket,
  data: string,
  logger: Logger,
): boolean {
  if (socket.readyState !== OPEN) return false;
  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    logger.warn(`Dropping a socket ${socket.bufferedAmount} bytes behind`);
    socket.terminate();
    return false;
  }
  socket.send(data);
  return true;
}

/**
 * Sockets grouped by room, for plain fan-out: each message is serialised once
 * by the caller and the same string goes to every socket in the room.
 */
export class SocketRooms<S extends RoomSocket = RoomSocket> {
  private readonly rooms = new Map<string, Set<S>>();
  private readonly roomOf = new Map<S, string>();

  constructor(private readonly logger: Logger) {}

  join(socket: S, room: string): void {
    this.leave(socket);
    let members = this.rooms.get(room);
    if (!members) this.rooms.set(room, (members = new Set()));
    members.add(socket);
    this.roomOf.set(socket, room);
  }

  leave(socket: S): void {
    const room = this.roomOf.get(socket);
    if (room === undefined) return;
    this.roomOf.delete(socket);
    const members = this.rooms.get(room);
    members?.delete(socket);
    if (members?.size === 0) this.rooms.delete(room);
  }

  /** Sends one already-serialised message to every socket in the room. */
  broadcast(room: string, data: string): void {
    for (const socket of this.rooms.get(room) ?? []) {
      if (!sendOrDrop(socket, data, this.logger)) this.leave(socket);
    }
  }

  /** The sockets in a room, for a caller that sends to each one itself. */
  members(room: string): ReadonlySet<S> {
    return this.rooms.get(room) ?? EMPTY;
  }

  /** Open sockets, for logs and tests. */
  get size(): number {
    return this.roomOf.size;
  }
}
