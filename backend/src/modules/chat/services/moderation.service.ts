import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { LruCache } from '../../../core/cache/lru-cache.js';
import {
  AI,
  RateLimitedError,
  parseModels,
  type AiClient,
} from '../../../core/ai/ai.types.js';
import {
  MODERATION_PROMPT,
  moderationMessage,
  parseVerdict,
} from '../utils/moderation-prompt.js';
import { blockedWord } from '../utils/word-filter.js';

/**
 * Groq's safety model first: it is built to apply a written policy. Gemini
 * next, a separate quota; the general gpt-oss model last, since Ask the
 * match uses it too.
 */
export const DEFAULT_MODERATION_MODELS = [
  'groq:openai/gpt-oss-safeguard-20b',
  'gemini-3.1-flash-lite',
  'groq:openai/gpt-oss-20b',
];
/** The longest a fan's message waits for a verdict, every fallback included. */
export const MODERATION_TIMEOUT_MS = 5_000;
/** The most one model gets before the next is tried. */
export const MODERATION_ATTEMPT_TIMEOUT_MS = 2_500;
/** One word back, plus the short reasoning gpt-oss models do first. */
const MAX_OUTPUT_TOKENS = 512;
/** Verdicts remembered by message text, across all matches. */
const CACHE_SIZE = 1_000;
/** How long a fan is told to wait after a model failed for a reason other than its quota. */
const RETRY_AFTER_FAILURE_S = 5;

/** The model check runs only when switched on; tests and extra instances leave it off. */
export function moderationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env['MODERATION_ENABLED'] === 'true';
}

/** The message breaks the chat rules: never stored, never sent. */
export class ChatBlockedError extends Error {
  constructor(readonly by: 'word-filter' | 'model') {
    super('That message breaks the chat rules');
  }
}

/** No verdict right now: every model is busy or failed. Try again after `retryAfterS`. */
export class ModerationUnavailableError extends Error {
  constructor(readonly retryAfterS: number) {
    super('Chat moderation is busy, try again shortly');
  }
}

/**
 * Checks a chat message before anyone sees it, in two layers:
 *
 * 1. a word list in code refuses obvious abuse at once, with no model call;
 * 2. every message that passes goes to the moderation models, whose verdict
 *    is final. The fan waits for it: a message is never shown and then
 *    taken back.
 *
 * When no model can answer, the message is refused with a retry time rather
 * than let through unchecked. Verdicts are cached by message text, so
 * repeated messages ("SIX!!") cost one call. `MODERATION_ENABLED=true`
 * switches the model layer on; without it only the word list runs.
 */
@Injectable()
export class ModerationService implements OnModuleInit {
  private readonly logger = new Logger(ModerationService.name);
  private readonly verdicts = new LruCache<string, boolean>(CACHE_SIZE);
  /** The models tried in order, or null when the model layer is off. */
  private readonly models: readonly string[] | null;

  constructor(@Inject(AI) private readonly ai: AiClient) {
    const own = parseModels(process.env['MODERATION_MODELS']);
    const usable = (own.length ? own : DEFAULT_MODERATION_MODELS).filter(
      (m) => ai?.supports(m) ?? false,
    );
    this.models = ai && moderationEnabled() && usable.length ? usable : null;
  }

  onModuleInit(): void {
    if (!this.models) {
      this.logger.log(
        'Chat moderation: word list only (set MODERATION_ENABLED=true, and GROQ_API_KEY or GEMINI_API_KEY for its models)',
      );
      return;
    }
    this.logger.log(`Chat moderation on, models ${this.models.join(' > ')}`);
    void this.ai?.warm(this.models);
  }

  /**
   * Resolves when `text` may be posted.
   *
   * @throws ChatBlockedError when the word list or a model blocks it.
   * @throws ModerationUnavailableError when no model can give a verdict now.
   */
  async check(text: string): Promise<void> {
    const word = blockedWord(text);
    if (word !== null) {
      this.logger.log(`Chat message blocked by the word list ("${word}")`);
      throw new ChatBlockedError('word-filter');
    }
    if (!this.ai || !this.models) return;

    const key = normalise(text);
    const cached = this.verdicts.get(key);
    if (cached !== undefined) {
      if (cached) throw new ChatBlockedError('model');
      return;
    }

    const startedAt = Date.now();
    let reply: string;
    let model: string;
    try {
      ({ text: reply, model } = await this.ai.generate({
        system: MODERATION_PROMPT,
        prompt: moderationMessage(text),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeoutMs: MODERATION_TIMEOUT_MS,
        attemptTimeoutMs: MODERATION_ATTEMPT_TIMEOUT_MS,
        models: this.models,
      }));
    } catch (error) {
      if (error instanceof RateLimitedError) {
        const retryAfterS = Math.ceil(error.retryAfterMs / 1000);
        this.logger.warn(
          `Chat message held: every moderation model is rate limited or overloaded; retry in ${retryAfterS} s`,
        );
        throw new ModerationUnavailableError(retryAfterS);
      }
      this.logger.warn(
        `Chat message held: no verdict, ${(error as Error).message}`,
      );
      throw new ModerationUnavailableError(RETRY_AFTER_FAILURE_S);
    }

    const ms = Date.now() - startedAt;
    const blocked = parseVerdict(reply);
    if (blocked === null) {
      this.logger.warn(
        `Chat message held: unreadable verdict (${model}, ${ms} ms): ${reply.slice(0, 80)}`,
      );
      throw new ModerationUnavailableError(RETRY_AFTER_FAILURE_S);
    }
    this.verdicts.set(key, blocked);
    if (blocked) {
      this.logger.log(`Chat message blocked by ${model} (${ms} ms)`);
      throw new ChatBlockedError('model');
    }
    this.logger.debug(`Chat message allowed by ${model} (${ms} ms)`);
  }
}

/** Lower case and single spaces: "SIX!!" and "six!!" share a verdict. */
function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}
