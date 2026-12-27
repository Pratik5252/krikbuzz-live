import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import {
  AI,
  RateLimitedError,
  parseModels,
  type AiClient,
} from '../../../core/ai/ai.types.js';
import { MatchEventsService } from '../../matches/services/match-events.service.js';
import { MatchesService } from '../../matches/services/matches.service.js';
import { scorecardOf } from '../../matches/utils/scorecard.js';
import { InningsSummaryRepository } from '../innings-summary.repository.js';
import type { InningsSummaryFrame, InningsSummaryView } from '../types/summary.types.js';
import { factsOf } from '../utils/facts.js';
import { SYSTEM_PROMPT, parseSummary, userMessage } from '../utils/prompt.js';

/** One call per innings, so the strongest models first; Gemma on Google as the last resort. */
export const DEFAULT_SUMMARY_MODELS = [
  'groq:openai/gpt-oss-120b',
  'groq:openai/gpt-oss-20b',
  'gemma-4-31b-it',
];
/** The longest one attempt takes, every fallback included. */
export const SUMMARY_TIMEOUT_MS = 15_000;
/** The most one model gets before the next is tried. */
export const SUMMARY_ATTEMPT_TIMEOUT_MS = 6_000;
/** After a failed attempt, the next one waits at least this long, however many fans ask. */
export const RETRY_COOLDOWN_MS = 60_000;
/** A summary line and three highlights, plus the short reasoning gpt-oss does first. */
const MAX_OUTPUT_TOKENS = 1024;

/** Summaries run only when switched on; tests and extra instances leave them off. */
export function summaryEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env['SUMMARY_ENABLED'] === 'true';
}

/** No summary to show yet. `retryAfterS` is when to ask again, or null when asking again will not help. */
export class SummaryUnavailableError extends Error {
  constructor(readonly retryAfterS: number | null) {
    super(
      retryAfterS === null
        ? 'Innings summaries are not available'
        : 'The innings summary is not ready yet',
    );
  }
}

/**
 * The AI summary of each finished innings: one sentence and three highlights.
 *
 * The ball that ends an innings starts it, after the ball is stored and sent,
 * so it never touches the live feed. Code picks the facts from the scorecard
 * (`factsOf`); the model only words them, and a reply with any number not in
 * the facts is thrown away. A summary is written once and stored; it is then
 * pushed to every socket of the match.
 *
 * A failed attempt stores nothing. The next read of that innings tries again,
 * but only one attempt per innings runs at a time and the next waits
 * `RETRY_COOLDOWN_MS`, so many fans opening a missing summary cost one call.
 * `SUMMARY_ENABLED=true` switches it on; `SUMMARY_MODELS` lists the models.
 */
@Injectable()
export class InningsSummaryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InningsSummaryService.name);
  /** The attempt running for each innings, keyed `matchId:innings`. */
  private readonly running = new Map<string, Promise<InningsSummaryView | null>>();
  /** When each innings last failed, for the cooldown. */
  private readonly failedAt = new Map<string, number>();
  private subscription: Subscription | null = null;
  /** The models tried in order, or null when summaries are off. */
  private readonly models: readonly string[] | null;
  /** The clock, replaced in tests. */
  now: () => number = Date.now;

  constructor(
    private readonly bus: MatchEventsService,
    private readonly matches: MatchesService,
    private readonly repository: InningsSummaryRepository,
    @Inject(AI) private readonly ai: AiClient,
  ) {
    const own = parseModels(process.env['SUMMARY_MODELS']);
    const usable = (own.length ? own : DEFAULT_SUMMARY_MODELS).filter(
      (m) => ai?.supports(m) ?? false,
    );
    this.models = ai && summaryEnabled() && usable.length ? usable : null;
  }

  onModuleInit(): void {
    if (!this.models) {
      this.logger.log(
        'Innings summaries off (set SUMMARY_ENABLED=true, and GROQ_API_KEY or GEMINI_API_KEY for its models)',
      );
      return;
    }
    this.logger.log(`Innings summaries on, models ${this.models.join(' > ')}`);
    this.subscription = this.bus.events.subscribe((event) => {
      if (event.kind !== 'ball') return;
      const view = this.matches.liveView(event.matchId);
      const innings = view?.state.innings.find((i) => i.number === event.event.innings);
      if (innings?.complete) void this.attempt(event.matchId, innings.number);
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /**
   * The summary of innings `n` of a match. Reading a finished innings that
   * has none starts an attempt (within the cooldown) and waits for it.
   *
   * @throws NotFoundException when there is no such match or the innings is not finished.
   * @throws SummaryUnavailableError when there is no summary to show yet.
   */
  async get(idOrSlug: string, n: number): Promise<InningsSummaryView> {
    const view = await this.matches.view(idOrSlug);
    const innings = view.state.innings.find((i) => i.number === n);
    if (!innings?.complete)
      throw new NotFoundException(`Innings ${n} of this match is not finished`);
    const stored = await this.repository.find(view.row.id, n);
    if (stored) return stored;
    if (!this.ai || !this.models) throw new SummaryUnavailableError(null);
    const made = await this.attempt(view.row.id, n);
    if (made) return made;
    throw new SummaryUnavailableError(this.retryAfterS(view.row.id, n));
  }

  /**
   * One attempt at innings `n`'s summary, unless one is running (then its
   * result) or the last failed under `RETRY_COOLDOWN_MS` ago (then null).
   * Never rejects.
   */
  attempt(matchId: string, n: number): Promise<InningsSummaryView | null> {
    const key = `${matchId}:${n}`;
    const running = this.running.get(key);
    if (running) return running;
    const failed = this.failedAt.get(key);
    if (failed !== undefined && this.now() - failed < RETRY_COOLDOWN_MS)
      return Promise.resolve(null);
    const work = this.write(matchId, n)
      .then((made) => {
        if (made) this.failedAt.delete(key);
        else this.failedAt.set(key, this.now());
        return made;
      })
      .finally(() => this.running.delete(key));
    this.running.set(key, work);
    return work;
  }

  /** Seconds until the next attempt may run. */
  private retryAfterS(matchId: string, n: number): number {
    const failed = this.failedAt.get(`${matchId}:${n}`) ?? this.now();
    return Math.max(1, Math.ceil((failed + RETRY_COOLDOWN_MS - this.now()) / 1000));
  }

  /** Writes, stores and pushes the summary; null after logging why it could not. */
  private async write(matchId: string, n: number): Promise<InningsSummaryView | null> {
    if (!this.ai || !this.models) return null;
    try {
      const existing = await this.repository.find(matchId, n);
      if (existing) return existing;
      const view = await this.matches.view(matchId);
      const scorecard = scorecardOf(view);
      const card = scorecard.innings.find((i) => i.number === n);
      if (!card?.complete) return null;
      const lastInnings = n === view.state.innings.length && view.state.status === 'COMPLETED';
      const facts = factsOf(card, lastInnings ? scorecard.result : null);

      const startedAt = this.now();
      const { text, model } = await this.ai.generate({
        system: SYSTEM_PROMPT,
        prompt: userMessage(facts),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeoutMs: SUMMARY_TIMEOUT_MS,
        attemptTimeoutMs: SUMMARY_ATTEMPT_TIMEOUT_MS,
        models: this.models,
      });
      const took = `${model}, ${this.now() - startedAt} ms`;
      const parsed = parseSummary(text, facts);
      if (!parsed.ok) {
        this.logger.warn(
          `Innings ${n} of ${view.row.slug}: summary rejected, ${parsed.reason} (${took})`,
        );
        return null;
      }
      const stored = await this.repository.insertOnce({
        matchId,
        inningsNumber: n,
        summary: parsed.summary,
        highlights: parsed.highlights,
        model,
      });
      this.logger.log(`Innings ${n} of ${view.row.slug}: summary stored (${took})`);
      const frame: InningsSummaryFrame = { type: 'innings-summary', ...stored };
      this.bus.publish({ kind: 'frame', matchId, slug: view.row.slug, frame });
      return stored;
    } catch (error) {
      const why =
        error instanceof RateLimitedError
          ? 'every model is rate limited or overloaded'
          : (error as Error).message;
      this.logger.warn(`Innings ${n} of ${matchId}: no summary, ${why}`);
      return null;
    }
  }
}
