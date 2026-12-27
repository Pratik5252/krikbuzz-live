import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../users/types/user.types.js';
import { CreateChatMessageDto } from '../dto/create-chat-message.dto.js';
import { UserThrottlerGuard } from '../guards/user-throttler.guard.js';
import { ChatService } from '../services/chat.service.js';
import type { ChatMessage } from '../types/chat.types.js';

/** Fan chat of a match. `:id` is a match id or a slug such as `demo`. */
@Controller('matches/:id/chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /**
   * Sends a message to every fan of the match. 201 with the message; 400 for
   * empty or over 280 characters; 401 signed out; 409 after the match;
   * 429 with `Retry-After` past 5 messages in 10 seconds.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(UserThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 10_000 } })
  async create(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: CreateChatMessageDto,
  ): Promise<{ message: ChatMessage }> {
    return { message: await this.chat.send(id, user, body.text) };
  }

  /** The latest messages, oldest first: the same list a chat socket opens with. */
  @Public()
  @Get()
  async list(@Param('id') id: string): Promise<{ messages: ChatMessage[] }> {
    const match = await this.chat.matchIdOf(id);
    return { messages: await this.chat.recent(match.id) };
  }
}
