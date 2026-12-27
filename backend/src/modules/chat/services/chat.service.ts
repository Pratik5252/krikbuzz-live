import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Subscription } from 'rxjs';
import { MatchEventsService } from '../../matches/services/match-events.service.js';
import { MatchesService } from '../../matches/services/matches.service.js';
import type { AuthUser } from '../../users/types/user.types.js';
import {
  CHAT_STORE,
  type ChatMessage,
  type ChatStore,
} from '../types/chat.types.js';
import { ChatHubService } from './chat-hub.service.js';
import { ModerationService } from './moderation.service.js';

/** How long a finished match's chat stays readable. */
export const CHAT_EXPIRY_MS = 60 * 60 * 1000;

/**
 * Fan chat per match. A message is checked by moderation first, then kept in
 * the bounded store and sent to every open chat socket of the match. A store failure costs only
 * history: the message is still delivered live.
 */
@Injectable()
export class ChatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatService.name);
  private subscription: Subscription | null = null;

  constructor(
    @Inject(CHAT_STORE) private readonly store: ChatStore,
    private readonly hub: ChatHubService,
    private readonly matches: MatchesService,
    private readonly bus: MatchEventsService,
    private readonly moderation: ModerationService,
  ) {}

  onModuleInit(): void {
    this.subscription = this.bus.events.subscribe((event) => {
      if (event.kind !== 'completed') return;
      this.store
        .expire(event.view.row.id, CHAT_EXPIRY_MS)
        .catch((error: unknown) => {
          this.logger.warn(
            `Chat of ${event.view.row.id} not set to expire: ${(error as Error).message}`,
          );
        });
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** The match id behind an id or slug. 404 for an unknown match. */
  async matchIdOf(idOrSlug: string): Promise<{ id: string; over: boolean }> {
    const view =
      this.matches.liveView(idOrSlug) ?? (await this.matches.view(idOrSlug));
    return { id: view.row.id, over: view.row.status === 'COMPLETED' };
  }

  /**
   * Sends a message. 404 for an unknown match, 409 once the match is over.
   * The match is checked before moderation, so a bad request costs no model call.
   *
   * @throws ChatBlockedError when moderation blocks the text.
   * @throws ModerationUnavailableError when moderation cannot give a verdict now.
   */
  async send(
    idOrSlug: string,
    user: AuthUser,
    text: string,
  ): Promise<ChatMessage> {
    const match = await this.matchIdOf(idOrSlug);
    if (match.over)
      throw new ConflictException('This match is over; its chat is closed');
    await this.moderation.check(text);
    const message: ChatMessage = {
      id: randomUUID(),
      matchId: match.id,
      userId: user.id,
      name: user.name,
      text,
      createdAt: new Date().toISOString(),
    };
    try {
      await this.store.push(message);
    } catch (error) {
      this.logger.warn(
        `Chat message not kept for ${match.id}: ${(error as Error).message}`,
      );
    }
    this.hub.publish(message);
    return message;
  }

  /** The kept messages of a match, oldest first; empty when the store cannot be read. */
  async recent(matchId: string): Promise<ChatMessage[]> {
    try {
      return await this.store.recent(matchId);
    } catch (error) {
      this.logger.warn(
        `Chat history not read for ${matchId}: ${(error as Error).message}`,
      );
      return [];
    }
  }
}
