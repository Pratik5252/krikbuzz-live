import {
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  WebSocketGateway,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import { CLOSE_CODES } from '../../core/ws/close-codes.js';
import { Heartbeat } from '../../core/ws/heartbeat.js';
import { matchIdParam, socketQuery } from '../../core/ws/socket-query.js';
import { LiveHubService, roomFor } from './services/live-hub.service.js';
import { MatchesService, isUuid } from './services/matches.service.js';

/**
 * `WS /ws?matchId=<id>&since=<seq>`. Plain WebSocket, no
 * sign-in: anyone may watch. Every message is a ball, `type: "ball"`,
 * in increasing `seq`; missed balls after `since` come first.
 */
@WebSocketGateway({ path: '/ws' })
export class LiveGateway
  implements
    OnGatewayConnection<WebSocket>,
    OnGatewayDisconnect<WebSocket>,
    OnModuleInit,
    OnModuleDestroy
{
  private readonly logger = new Logger(LiveGateway.name);
  private readonly heartbeat = new Heartbeat();

  constructor(
    private readonly hub: LiveHubService,
    private readonly matches: MatchesService,
  ) {}

  onModuleInit(): void {
    this.heartbeat.start();
  }

  onModuleDestroy(): void {
    this.heartbeat.stop();
  }

  handleConnection(socket: WebSocket, request: IncomingMessage): void {
    const query = socketQuery(request);
    const matchId = matchIdParam(query);
    const since = Number(query.get('since') ?? 0);
    if (!matchId || !Number.isSafeInteger(since) || since < 0) {
      socket.close(
        CLOSE_CODES.badRequest,
        'matchId is required; since must be a whole number',
      );
      return;
    }

    // Join before reading the history, so no ball can fall between the two.
    this.hub.join(socket, roomFor(matchId, isUuid(matchId)), since);
    this.heartbeat.track(socket);

    this.matches.ballsSince(matchId, since).then(
      (balls) => this.hub.completeReplay(socket, balls),
      (error: unknown) => {
        this.hub.leave(socket);
        this.heartbeat.untrack(socket);
        if (error instanceof NotFoundException) {
          socket.close(CLOSE_CODES.notFound, 'Match not found');
        } else {
          this.logger.error(
            `Replay failed for ${matchId}: ${(error as Error).message}`,
          );
          socket.close(CLOSE_CODES.serverError, 'Replay failed');
        }
      },
    );
  }

  handleDisconnect(socket: WebSocket): void {
    this.hub.leave(socket);
    this.heartbeat.untrack(socket);
  }
}
