/** One chat message as fans receive it. */
export interface ChatMessage {
  id: string;
  matchId: string;
  /** The sender, so a client can mark its own messages. */
  userId: string;
  name: string;
  text: string;
  createdAt: string;
}

/** Sent once when a chat socket opens: the latest messages, oldest first. */
export interface ChatHistoryFrame {
  type: 'chat-history';
  messages: ChatMessage[];
}

/** Sent for every new message. */
export interface ChatMessageFrame {
  type: 'chat';
  message: ChatMessage;
}

/**
 * Where the latest messages of each match are kept: a bounded list per
 * match, newest kept, oldest dropped. In memory now; a Redis list later,
 * so the history survives a deploy and is shared between instances.
 */
export interface ChatStore {
  /** Adds a message and drops the oldest beyond the limit. */
  push(message: ChatMessage): Promise<void>;
  /** The kept messages of a match, oldest first. */
  recent(matchId: string): Promise<ChatMessage[]>;
  /** Forgets a match's messages after `ttlMs`, once the match is over. */
  expire(matchId: string, ttlMs: number): Promise<void>;
}

/** Injection token for the chat store. */
export const CHAT_STORE = Symbol('CHAT_STORE');
