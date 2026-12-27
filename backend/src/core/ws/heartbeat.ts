/** The part of a `ws` socket the heartbeat uses. */
export interface PingableSocket {
  ping(): void;
  terminate(): void;
  on(event: 'pong', listener: () => void): unknown;
}

/**
 * Pings every tracked socket on an interval and drops one that did not answer
 * the previous ping. A phone that lost its network never sends a close frame,
 * so without this its socket would stay in its room for ever.
 */
export class Heartbeat {
  private readonly alive = new Map<PingableSocket, boolean>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly intervalMs = 30_000) {}

  start(): void {
    this.timer = setInterval(() => {
      for (const [socket, alive] of this.alive) {
        if (!alive) {
          this.alive.delete(socket);
          socket.terminate();
          continue;
        }
        this.alive.set(socket, false);
        socket.ping();
      }
    }, this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  track(socket: PingableSocket): void {
    this.alive.set(socket, true);
    socket.on('pong', () => {
      if (this.alive.has(socket)) this.alive.set(socket, true);
    });
  }

  untrack(socket: PingableSocket): void {
    this.alive.delete(socket);
  }
}
