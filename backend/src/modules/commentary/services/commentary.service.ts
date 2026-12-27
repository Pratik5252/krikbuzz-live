import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { LiveHubService } from '../../matches/services/live-hub.service.js';
import { MatchEventsService } from '../../matches/services/match-events.service.js';
import { MatchesService } from '../../matches/services/matches.service.js';
import {
  AI,
  RateLimitedError,
  parseModels,
  type AiClient,
} from '../../../core/ai/ai.types.js';
import { factsOf } from '../utils/facts.js';
import { isNotable } from '../utils/notable.js';
import { SYSTEM_PROMPT, userMessage } from '../utils/prompt.js';
import { checkLine } from '../utils/validate.js';

/** Longest wait for one line. A slower answer is dropped; the ball keeps its data-built line. */
export const TIMEOUT_MS = 3000;
/** Room for one sentence, plus whatever the model spends thinking first. */
const MAX_OUTPUT_TOKENS = 256;
/**
 * Requests for one match that may wait at once. With one, a slow answer
 * also cost the next ball (it was skipped); with two, that ball gets its own
 * request. Still at most one request per ball.
 */
const MAX_IN_FLIGHT = 2;
/** How much of a rejected answer the log shows. */
const LOGGED_ANSWER_CHARS = 120;

/** Commentary runs only when switched on and a model is configured; tests and extra instances leave it off. */
export function commentaryEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env['COMMENTARY_ENABLED'] === 'true';
}

/**
 * AI lines for the balls that matter, never in the live feed's path. A ball
 * is stored and sent before this runs. For each new ball it:
 *
 * 1. skips unless a signed-in fan is watching the match;
 * 2. reads the stored ball (memory first, the database on a miss) and skips
 *    it unless it is notable (`isNotable`: a boundary, a wicket, the end of
 *    an over, an innings or the match): free quotas cannot cover every ball;
 * 3. skips when two requests for the match are already waiting, or every
 *    model is paused after a 429 or 503;
 * 4. asks the model, checks the answer against the ball's facts;
 * 5. writes the line once on the ball's row, then publishes it on the bus for
 *    the hub to send to opted-in sockets.
 *
 * Any failure leaves the ball with the line built from its own data.
 * `COMMENTARY_ENABLED=true` switches it on; `COMMENTARY_MODELS` may list
 * models other than the shared ones (`AI_MODELS`), tried in order.
 */
@Injectable()
export class CommentaryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommentaryService.name);
  /** The balls each match is waiting on lines for; at most `MAX_IN_FLIGHT`. */
  private readonly running = new Map<string, Set<number>>();
  private pausedUntil = 0;
  private subscription: Subscription | null = null;
  /** The models tried in order, or null when commentary is off. */
  private readonly models: readonly string[] | null;

  constructor(
    private readonly bus: MatchEventsService,
    private readonly matches: MatchesService,
    private readonly hub: LiveHubService,
    @Inject(AI) private readonly ai: AiClient,
  ) {
    const own = parseModels(process.env['COMMENTARY_MODELS']);
    const usable = (own.length ? own : (ai?.models ?? [])).filter(
      (m) => ai?.supports(m) ?? false,
    );
    this.models = ai && commentaryEnabled() && usable.length ? usable : null;
  }

  onModuleInit(): void {
    if (!this.models) {
      this.logger.log(
        'AI commentary off (set COMMENTARY_ENABLED=true and GEMINI_API_KEY to turn it on)',
      );
      return;
    }
    this.logger.log(`AI commentary on, models ${this.models.join(' > ')}`);
    void this.ai?.warm(this.models);
    this.subscription = this.bus.events.subscribe((event) => {
      if (event.kind === 'ball')
        void this.comment(event.matchId, event.slug, event.event.seq);
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /**
   * Writes the line for one ball if the gates allow it, and logs one line
   * saying what happened to it (stored, rejected, timed out, skipped), so a
   * run shows where balls lose their AI line. Never rejects.
   */
  async comment(matchId: string, slug: string, seq: number): Promise<void> {
    if (!this.ai || !this.models) return;
    if (!this.hub.hasWatcher(matchId, slug)) return;
    const ball = await this.matches.ballAt(matchId, seq).catch(() => null);
    if (!ball || ball.commentary !== null || !isNotable(ball)) return;
    const waiting = this.running.get(matchId) ?? new Set<number>();
    if (waiting.size >= MAX_IN_FLIGHT) {
      this.logger.log(
        `Ball ${seq}: skipped, balls ${[...waiting].join(' and ')} are still waiting for their lines`,
      );
      return;
    }
    const pausedFor = this.pausedUntil - Date.now();
    if (pausedFor > 0) {
      this.logger.log(
        `Ball ${seq}: skipped, every model paused for ${Math.ceil(pausedFor / 1000)} s`,
      );
      return;
    }
    waiting.add(seq);
    this.running.set(matchId, waiting);
    const startedAt = Date.now();
    try {
      const view = await this.matches.view(matchId);
      const facts = factsOf(ball);
      const squad = view.state.teams.flatMap((t) =>
        t.players.map((p) => p.name),
      );
      const { text: raw, model } = await this.ai.generate({
        system: SYSTEM_PROMPT,
        prompt: userMessage(facts),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeoutMs: TIMEOUT_MS,
        models: this.models,
      });
      const took = `${model}, ${Date.now() - startedAt} ms`;
      const checked = checkLine(raw, facts, squad);
      if (!checked.ok) {
        this.logger.warn(
          `Ball ${seq}: line rejected, ${checked.reason} (${took}): ${JSON.stringify(raw.slice(0, LOGGED_ANSWER_CHARS))}`,
        );
        return;
      }
      if (!(await this.matches.setCommentary(matchId, seq, checked.line))) {
        this.logger.log(`Ball ${seq}: already had a line (${took})`);
        return;
      }
      this.logger.log(`Ball ${seq}: line stored (${took})`);
      this.bus.publish({
        kind: 'commentary',
        slug,
        frame: {
          type: 'commentary',
          matchId,
          ballSeq: seq,
          text: checked.line,
        },
      });
    } catch (error) {
      if (error instanceof RateLimitedError) {
        this.pausedUntil = Date.now() + error.retryAfterMs;
        this.logger.warn(
          `Ball ${seq}: no line, every model is rate limited or overloaded; pausing ${Math.ceil(error.retryAfterMs / 1000)} s`,
        );
      } else {
        // One line per ball at most, so failures are logged in full.
        this.logger.warn(`Ball ${seq}: no line, ${(error as Error).message}`);
      }
    } finally {
      waiting.delete(seq);
      if (waiting.size === 0) this.running.delete(matchId);
    }
  }
}
