import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { LruCache } from '../../../core/cache/lru-cache.js';
import {
  AI,
  RateLimitedError,
  parseModels,
  type AiClient,
} from '../../../core/ai/ai.types.js';
import { MatchesService } from '../../matches/services/matches.service.js';
import { checkAnswer } from '../utils/check-answer.js';
import { SYSTEM_PROMPT, userMessage } from '../utils/prompt.js';
import { scorecardOf } from '../../matches/utils/scorecard.js';

/**
 * Groq first: fast, and a provider commentary does not use, so questions never
 * spend commentary's quota. Each Groq model has its own daily quota, so the
 * second one covers the first; Gemma, on Google, is the last resort.
 */
export const DEFAULT_ASK_MODELS = [
  'groq:openai/gpt-oss-120b',
  'groq:openai/gpt-oss-20b',
  'gemma-4-31b-it',
];
/** The longest a fan waits for an answer, every fallback included. */
export const ASK_TIMEOUT_MS = 15_000;
/** The most one model gets before the next is tried: an answer beats speed here. */
export const ASK_ATTEMPT_TIMEOUT_MS = 6_000;
/** Room for three short sentences, plus the short reasoning gpt-oss does first. */
const MAX_OUTPUT_TOKENS = 1024;
/** Questions remembered with their answers, across all matches. */
const CACHE_SIZE = 500;
/** How long a fan is told to wait after a model failed for a reason other than its quota. */
const RETRY_AFTER_FAILURE_S = 5;

/** Ask runs only when switched on; tests and extra instances leave it off. */
export function askEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env['ASK_ENABLED'] === 'true';
}

/**
 * No answer right now: Ask is off, or every model is busy or failed.
 * `retryAfterS` is when to try again, or null when retrying will not help.
 */
export class AskUnavailableError extends Error {
  constructor(readonly retryAfterS: number | null) {
    super(
      retryAfterS === null
        ? 'Ask the match is not available'
        : 'Ask the match is busy, try again shortly',
    );
  }
}

/**
 * Answers a fan's question about one match from its stored data:
 *
 * 1. builds a compact scorecard from the match state and every ball, with
 *    totals worked out in code so the model never adds up;
 * 2. sends the scorecard and the question to the ask models;
 * 3. checks every number in the answer against the scorecard and replaces
 *    an answer that has any other number with the refusal.
 *
 * Answers are cached by match, last ball and question, so the same question
 * between two balls costs one request. `ASK_ENABLED=true` switches it on;
 * `ASK_MODELS` lists the models, tried in order.
 */
@Injectable()
export class AskService implements OnModuleInit {
  private readonly logger = new Logger(AskService.name);
  private readonly cache = new LruCache<string, string>(CACHE_SIZE);
  /** The models tried in order, or null when Ask is off. */
  private readonly models: readonly string[] | null;

  constructor(
    private readonly matches: MatchesService,
    @Inject(AI) private readonly ai: AiClient,
  ) {
    const own = parseModels(process.env['ASK_MODELS']);
    const usable = (own.length ? own : DEFAULT_ASK_MODELS).filter(
      (m) => ai?.supports(m) ?? false,
    );
    this.models = ai && askEnabled() && usable.length ? usable : null;
  }

  onModuleInit(): void {
    if (!this.models) {
      this.logger.log(
        'Ask the match off (set ASK_ENABLED=true, and GROQ_API_KEY or GEMINI_API_KEY for its models)',
      );
      return;
    }
    this.logger.log(`Ask the match on, models ${this.models.join(' > ')}`);
    void this.ai?.warm(this.models);
  }

  /**
   * The answer to `question` about the match `idOrSlug`, or the refusal.
   *
   * @throws NotFoundException when there is no such match.
   * @throws AskUnavailableError when Ask is off or no model can answer now.
   */
  async ask(idOrSlug: string, question: string): Promise<string> {
    if (!this.ai || !this.models) throw new AskUnavailableError(null);
    const view = await this.matches.view(idOrSlug);
    const lastSeq = view.events.at(-1)?.seq ?? 0;
    const key = `${view.row.id}:${lastSeq}:${normalise(question)}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;

    const scorecard = scorecardOf(view);
    const startedAt = Date.now();
    let text: string;
    let model: string;
    try {
      ({ text, model } = await this.ai.generate({
        system: SYSTEM_PROMPT,
        prompt: userMessage(scorecard, question),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeoutMs: ASK_TIMEOUT_MS,
        attemptTimeoutMs: ASK_ATTEMPT_TIMEOUT_MS,
        models: this.models,
      }));
    } catch (error) {
      if (error instanceof RateLimitedError) {
        const retryAfterS = Math.ceil(error.retryAfterMs / 1000);
        this.logger.warn(
          `Question on ${view.row.slug}: every ask model is rate limited or overloaded; retry in ${retryAfterS} s`,
        );
        throw new AskUnavailableError(retryAfterS);
      }
      this.logger.warn(
        `Question on ${view.row.slug}: no answer, ${(error as Error).message}`,
      );
      throw new AskUnavailableError(RETRY_AFTER_FAILURE_S);
    }

    const { answer, rejected } = checkAnswer(text, scorecard);
    const ms = Date.now() - startedAt;
    if (rejected)
      this.logger.warn(
        `Question on ${view.row.slug}: answer refused (${rejected}; ${model}, ${ms} ms): ${text.slice(0, 160)}`,
      );
    else
      this.logger.log(
        `Question on ${view.row.slug}: answered (${model}, ${ms} ms)`,
      );
    this.cache.set(key, answer);
    return answer;
  }
}

/** Lower case, single spaces, no trailing punctuation: "Who's top?" and "who's top" share a cache entry. */
function normalise(question: string): string {
  return question
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[?!.\s]+$/, '')
    .trim();
}
