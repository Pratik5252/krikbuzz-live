import { Injectable, Logger } from '@nestjs/common';
import {
  SocketRooms,
  sendOrDrop,
  type RoomSocket,
} from '../../../core/ws/socket-rooms.js';
import type {
  ChatHistoryFrame,
  ChatMessage,
  ChatMessageFrame,
} from '../types/chat.types.js';

/** `id:<uuid>`: chat rooms are always one match, never a slug. */
export function chatRoomFor(matchId: string): string {
  return `id:${matchId}`;
}

/**
 * Chat fan-out. A socket joins before its history is read; a message sent
 * meanwhile waits in its queue and goes out after the history, unless the
 * history already held it. Each message is serialised once per send.
 */
@Injectable()
export class ChatHubService {
  private readonly logger = new Logger(ChatHubService.name);
  private readonly rooms = new SocketRooms<RoomSocket>(this.logger);
  /** Sockets still waiting for their history, with what arrived meanwhile. */
  private readonly loading = new Map<RoomSocket, ChatMessage[]>();

  join(socket: RoomSocket, matchId: string): void {
    this.rooms.join(socket, chatRoomFor(matchId));
    this.loading.set(socket, []);
  }

  /** Sends the history, then whatever arrived while it was read. */
  completeHistory(socket: RoomSocket, history: readonly ChatMessage[]): void {
    const queued = this.loading.get(socket);
    if (!queued) return; // closed meanwhile
    this.loading.delete(socket);
    const frame: ChatHistoryFrame = {
      type: 'chat-history',
      messages: [...history],
    };
    if (!sendOrDrop(socket, JSON.stringify(frame), this.logger))
      return this.leave(socket);
    const seen = new Set(history.map((message) => message.id));
    for (const message of queued) {
      if (
        !seen.has(message.id) &&
        !sendOrDrop(socket, frameOf(message), this.logger)
      )
        return this.leave(socket);
    }
  }

  leave(socket: RoomSocket): void {
    this.rooms.leave(socket);
    this.loading.delete(socket);
  }

  publish(message: ChatMessage): void {
    const data = frameOf(message);
    for (const socket of this.rooms.members(chatRoomFor(message.matchId))) {
      const queued = this.loading.get(socket);
      if (queued) queued.push(message);
      else if (!sendOrDrop(socket, data, this.logger)) this.leave(socket);
    }
  }

  get connections(): number {
    return this.rooms.size;
  }
}

function frameOf(message: ChatMessage): string {
  const frame: ChatMessageFrame = { type: 'chat', message };
  return JSON.stringify(frame);
}
