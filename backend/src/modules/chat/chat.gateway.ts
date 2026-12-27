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
import { ChatHubService } from './services/chat-hub.service.js';
import { ChatService } from './services/chat.service.js';

/**
 * `WS /ws/chat?matchId=<id>`. Receive-only and open to anyone, like the
 * match page: first one `chat-history` frame with the latest messages, then
 * a `chat` frame per new message. Sending goes through `POST .../chat`.
 * `matchId=demo` joins the chat of the demo match live at connect time.
 */
@WebSocketGateway({ path: '/ws/chat' })
export class ChatGateway
  implements
    OnGatewayConnection<WebSocket>,
    OnGatewayDisconnect<WebSocket>,
    OnModuleInit,
    OnModuleDestroy
{
  private readonly logger = new Logger(ChatGateway.name);
  private readonly heartbeat = new Heartbeat();

  constructor(
    private readonly hub: ChatHubService,
    private readonly chat: ChatService,
  ) {}

  onModuleInit(): void {
    this.heartbeat.start();
  }

  onModuleDestroy(): void {
    this.heartbeat.stop();
  }

  handleConnection(socket: WebSocket, request: IncomingMessage): void {
    const idOrSlug = matchIdParam(socketQuery(request));
    if (!idOrSlug) {
      socket.close(CLOSE_CODES.badRequest, 'matchId is required');
      return;
    }
    this.heartbeat.track(socket);
    void this.open(socket, idOrSlug);
  }

  handleDisconnect(socket: WebSocket): void {
    this.hub.leave(socket);
    this.heartbeat.untrack(socket);
  }

  private async open(socket: WebSocket, idOrSlug: string): Promise<void> {
    try {
      const { id } = await this.chat.matchIdOf(idOrSlug);
      if (socket.readyState !== socket.OPEN) return;
      // Join before reading the history, so no message falls between the two.
      this.hub.join(socket, id);
      this.hub.completeHistory(socket, await this.chat.recent(id));
    } catch (error) {
      this.hub.leave(socket);
      this.heartbeat.untrack(socket);
      if (error instanceof NotFoundException) {
        socket.close(CLOSE_CODES.notFound, 'Match not found');
      } else {
        this.logger.error(
          `Chat socket failed for ${idOrSlug}: ${(error as Error).message}`,
        );
        socket.close(CLOSE_CODES.serverError, 'Chat failed');
      }
    }
  }
}
