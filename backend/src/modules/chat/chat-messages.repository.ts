import { Inject, Injectable } from '@nestjs/common';
import { DB, type Db } from '../../prisma/prisma.module.js';
import type { ChatMessage } from './types/chat.types.js';

/** Stored chat messages. The only file in the module that talks to the database. */
@Injectable()
export class ChatMessagesRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Stores a message under its own id and time. Storing the same message
   * again does nothing, so a retry after an insert that timed out but did
   * land can never make a copy. Resolves to true when a row was added.
   */
  async insert(message: ChatMessage): Promise<boolean> {
    const plan = this.db.raw.sql`
      INSERT INTO chat_messages (id, match_id, user_id, text, created_at)
      VALUES (${message.id}::uuid, ${message.matchId}::uuid, ${message.userId}::uuid,
        ${message.text}, ${message.createdAt}::timestamptz)
      ON CONFLICT (id) DO NOTHING
    `
      .affectedCount()
      .build();
    const { affectedRows } = await this.db.execute(plan);
    return affectedRows > 0;
  }

  /** The texts stored for a match, in send order: by time, then by id within a millisecond. */
  async textsOf(matchId: string): Promise<string[]> {
    const rows = await this.db.orm.public.ChatMessage.where({ matchId })
      .orderBy((m) => m.createdAt.asc())
      .orderBy((m) => m.id.asc())
      .all();
    return rows.map((row) => row.text);
  }
}
