import type { ChatMessage, ChatStore } from '../types/chat.types.js';

/** Matches whose chat is kept at once; the least recently used one goes first. */
const MAX_MATCHES = 200;

/**
 * The chat store when no Redis is configured: the same bounded list per
 * match, in this process. History is lost on restart and not shared
 * between instances; sending and live delivery are unaffected.
 */
export class MemoryChatStore implements ChatStore {
  private readonly lists = new Map<string, ChatMessage[]>();
  private readonly expiries = new Map<string, NodeJS.Timeout>();

  constructor(private readonly limit: number) {}

  async push(message: ChatMessage): Promise<void> {
    const list = this.lists.get(message.matchId) ?? [];
    list.push(message);
    if (list.length > this.limit) list.splice(0, list.length - this.limit);
    // Re-insert so the map keeps the most recently used match last.
    this.lists.delete(message.matchId);
    this.lists.set(message.matchId, list);
    if (this.lists.size > MAX_MATCHES)
      this.forget(this.lists.keys().next().value as string);
  }

  async recent(matchId: string): Promise<ChatMessage[]> {
    return [...(this.lists.get(matchId) ?? [])];
  }

  async expire(matchId: string, ttlMs: number): Promise<void> {
    clearTimeout(this.expiries.get(matchId));
    const timer = setTimeout(() => this.forget(matchId), ttlMs);
    timer.unref();
    this.expiries.set(matchId, timer);
  }

  private forget(matchId: string): void {
    this.lists.delete(matchId);
    clearTimeout(this.expiries.get(matchId));
    this.expiries.delete(matchId);
  }
}
