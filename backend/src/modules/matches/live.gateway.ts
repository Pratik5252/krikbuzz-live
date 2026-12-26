import { Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { WebSocketGateway, type OnGatewayConnection, type OnGatewayDisconnect } from '@nestjs/websockets';
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import { LiveHubService, roomFor } from './services/live-hub.service.js';
import { MatchesService, isUuid } from './services/matches.service.js';

/** Close codes the client can act on. 4xxx is the range left for applications. */
export const CLOSE_CODES = { badRequest: 4400, notFound: 4404, serverError: 1011 } as const;
/** A socket that misses one ping round is dead and is dropped. */
const HEARTBEAT_MS = 30_000;

/**
 * `WS /ws?matchId=<id>&since=<seq>`. Plain WebSocket, no
 * sign-in: anyone may watch. Every message is a ball, `type: "ball"`,
 * in increasing `seq`; missed balls after `since` come first.
 */
@WebSocketGateway({ path: '/ws' })
export class LiveGateway implements OnGatewayConnection<WebSocket>, OnGatewayDisconnect<WebSocket>, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveGateway.name);
  private readonly alive = new Map<WebSocket, boolean>();
  private heartbeat: NodeJS.Timeout | null = null;

  constructor(
    private readonly hub: LiveHubService,
    private readonly matches: MatchesService,
  ) {}

  onModuleInit(): void {
    this.heartbeat = setInterval(() => {
      for (const [socket, alive] of this.alive) {
        if (!alive) {
          socket.terminate();
          continue;
        }
        this.alive.set(socket, false);
        socket.ping();
      }
    }, HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  onModuleDestroy(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
  }

  handleConnection(socket: WebSocket, request: IncomingMessage): void {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const matchId = url.searchParams.get('matchId')?.trim() ?? '';
    const since = Number(url.searchParams.get('since') ?? 0);
    if (!matchId || matchId.length > 64 || !Number.isSafeInteger(since) || since < 0) {
      socket.close(CLOSE_CODES.badRequest, 'matchId is required; since must be a whole number');
      return;
    }

    // Join before reading the history, so no ball can fall between the two.
    this.hub.join(socket, roomFor(matchId, isUuid(matchId)), since);
    this.alive.set(socket, true);
    socket.on('pong', () => this.alive.set(socket, true));

    this.matches.ballsSince(matchId, since).then(
      (balls) => this.hub.completeReplay(socket, balls),
      (error: unknown) => {
        this.hub.leave(socket);
        this.alive.delete(socket);
        if (error instanceof NotFoundException) {
          socket.close(CLOSE_CODES.notFound, 'Match not found');
        } else {
          this.logger.error(`Replay failed for ${matchId}: ${(error as Error).message}`);
          socket.close(CLOSE_CODES.serverError, 'Replay failed');
        }
      },
    );
  }

  handleDisconnect(socket: WebSocket): void {
    this.hub.leave(socket);
    this.alive.delete(socket);
  }
}
