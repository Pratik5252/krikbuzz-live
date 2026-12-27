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
import { WsAuthenticator } from '@nestjs/authentication';
import type { IncomingMessage } from 'node:http';
import type { RawData, WebSocket } from 'ws';
import { CLOSE_CODES } from '../../core/ws/close-codes.js';
import { Heartbeat } from '../../core/ws/heartbeat.js';
import { matchIdParam, socketQuery } from '../../core/ws/socket-query.js';
import { LiveHubService, roomFor } from './services/live-hub.service.js';
import { MatchesService, isUuid } from './services/matches.service.js';

/** The largest client message read: the opt-in carries one access token. */
const MAX_CLIENT_MESSAGE_BYTES = 4096;

/**
 * `WS /ws?matchId=<id>&since=<seq>`. Plain WebSocket, no sign-in: anyone may
 * watch. Balls arrive as `type: "ball"` in increasing `seq`; missed balls
 * after `since` come first.
 *
 * A signed-in fan's client may then send `{ "type": "commentary", "token":
 * "<access token>" }`. The token is checked like a bearer token on HTTP; if
 * it is valid the socket also gets `type: "commentary"` frames, counts as a
 * watcher until the token expires, and first gets the line of the `since`
 * ball, which it may have missed while disconnected. The client sends the
 * message again after each token refresh. The token travels in a message,
 * not the URL, so it is never written to access logs.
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
    private readonly wsAuth: WsAuthenticator,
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
    socket.on('message', (data: RawData, isBinary: boolean) => {
      void this.onClientMessage(socket, matchId, data, isBinary);
    });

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

  /**
   * Handles the commentary opt-in. Anything else, or a bad token, is ignored:
   * the ball stream never depends on what the client sends.
   */
  private async onClientMessage(
    socket: WebSocket,
    matchId: string,
    data: RawData,
    isBinary: boolean,
  ): Promise<void> {
    try {
      const token = optInToken(data, isBinary);
      if (!token) return;
      const expiresAt = await this.verify(token);
      if (expiresAt === null) return;
      const optIn = this.hub.optIn(socket, expiresAt);
      if (!optIn?.first || optIn.since <= 0) return;
      const ball = await this.matches.ballAt(matchId, optIn.since);
      if (ball?.commentary) {
        this.hub.sendCommentary(
          socket,
          JSON.stringify({
            type: 'commentary',
            matchId: ball.matchId,
            ballSeq: ball.seq,
            text: ball.commentary,
          }),
        );
      }
    } catch (error) {
      if (!(error instanceof NotFoundException))
        this.logger.error(
          `Commentary opt-in failed: ${(error as Error).message}`,
        );
    }
  }

  /**
   * The token's expiry (epoch ms) when it is a valid access token for an
   * existing user, otherwise null. The same providers check it as on HTTP.
   */
  private async verify(token: string): Promise<number | null> {
    // A stand-in client: on a bad token the authenticator may try to close
    // it, and the real socket must stay open for its balls.
    const probe = {};
    const result = await this.wsAuth.authenticateConnection(
      probe,
      { headers: { authorization: `Bearer ${token}` } } as IncomingMessage,
      { required: false },
    );
    const exp = (result?.session as { exp?: unknown } | undefined)?.exp;
    return result?.user && typeof exp === 'number' ? exp * 1000 : null;
  }

  handleDisconnect(socket: WebSocket): void {
    this.hub.leave(socket);
    this.heartbeat.untrack(socket);
  }
}

/** The token of a `{ "type": "commentary", "token": "..." }` message, or null for anything else. */
export function optInToken(data: RawData, isBinary: boolean): string | null {
  if (isBinary) return null;
  const text = Array.isArray(data)
    ? Buffer.concat(data).toString('utf8')
    : Buffer.from(data as ArrayBuffer).toString('utf8');
  if (text.length > MAX_CLIENT_MESSAGE_BYTES) return null;
  try {
    const message = JSON.parse(text) as { type?: unknown; token?: unknown };
    return message?.type === 'commentary' &&
      typeof message.token === 'string' &&
      message.token.length > 0
      ? message.token
      : null;
  } catch {
    return null;
  }
}
