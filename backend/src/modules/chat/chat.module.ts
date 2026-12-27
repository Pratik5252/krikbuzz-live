import { Module } from '@nestjs/common';
import { REDIS, type RedisClient } from '../../core/redis/redis.constants.js';
import { MatchesModule } from '../matches/matches.module.js';
import { ChatGateway } from './chat.gateway.js';
import { ChatMessagesRepository } from './chat-messages.repository.js';
import { ChatController } from './controllers/chat.controller.js';
import { ChatArchiveService } from './services/chat-archive.service.js';
import { ChatHubService } from './services/chat-hub.service.js';
import { ChatService } from './services/chat.service.js';
import { ModerationService } from './services/moderation.service.js';
import { MemoryChatStore } from './services/memory-chat.store.js';
import { RedisChatStore } from './services/redis-chat.store.js';
import { CHAT_STORE, type ChatStore } from './types/chat.types.js';

/** Messages kept per match, from `CHAT_HISTORY_SIZE` (default 100). */
function historySize(): number {
  const value = Number(process.env['CHAT_HISTORY_SIZE'] ?? 100);
  return Number.isInteger(value) && value > 0 ? value : 100;
}

/** Fan chat: the send route with moderation, the chat socket and the bounded history. */
@Module({
  imports: [MatchesModule],
  controllers: [ChatController],
  providers: [
    {
      provide: CHAT_STORE,
      inject: [REDIS],
      // Redis when configured, with memory as its fallback; memory alone otherwise.
      useFactory: (redis: RedisClient): ChatStore => {
        const memory = new MemoryChatStore(historySize());
        return redis
          ? new RedisChatStore(redis, memory, historySize())
          : memory;
      },
    },
    ChatHubService,
    ModerationService,
    ChatMessagesRepository,
    ChatArchiveService,
    ChatService,
    ChatGateway,
  ],
})
export class ChatModule {}
