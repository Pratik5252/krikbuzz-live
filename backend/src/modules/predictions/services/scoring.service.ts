import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Subject, type Observable, type Subscription } from 'rxjs';
import { MatchEventsService } from '../../matches/services/match-events.service.js';
import { MatchesService } from '../../matches/services/matches.service.js';
import { PredictionsRepository } from '../predictions.repository.js';
import { bucketOf } from '../utils/buckets.js';
import { overRuns } from '../utils/open-over.js';

/** A scored over, so the table can be rebuilt. */
export interface ScoredOver {
  matchId: string;
  innings: number;
  over: number;
}

const ATTEMPTS = 3;
const RETRY_MS = 1000;

/**
 * Scores each over as its last ball lands (or the innings ends mid-over).
 * The runs come from the balls in memory, read at once while the over is
 * still the latest; the database write runs after, one over at a time per
 * match, so two overs of a match never race.
 */
@Injectable()
export class ScoringService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScoringService.name);
  private readonly pending = new Map<string, Promise<void>>();
  private readonly scored = new Subject<ScoredOver>();
  private subscription: Subscription | null = null;

  constructor(
    private readonly bus: MatchEventsService,
    private readonly matches: MatchesService,
    private readonly repository: PredictionsRepository,
  ) {}

  onModuleInit(): void {
    this.subscription = this.bus.events.subscribe((event) => {
      if (event.kind !== 'ball') return;
      const ball = event.event;
      if (!ball.overComplete && !ball.inningsComplete) return;
      const events = this.matches.liveView(event.matchId)?.events ?? [ball];
      const runs = overRuns(events, ball.innings, ball.over);
      this.enqueue(
        { matchId: event.matchId, innings: ball.innings, over: ball.over },
        runs,
      );
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
    this.scored.complete();
  }

  /** Fires after each over is scored. */
  get overs(): Observable<ScoredOver> {
    return this.scored.asObservable();
  }

  /** Resolves once every over already queued for the match is scored. */
  settled(matchId: string): Promise<void> {
    return this.pending.get(matchId) ?? Promise.resolve();
  }

  private enqueue(over: ScoredOver, runs: number): void {
    const task = (this.pending.get(over.matchId) ?? Promise.resolve()).then(
      () => this.score(over, runs),
    );
    this.pending.set(over.matchId, task);
    void task.finally(() => {
      if (this.pending.get(over.matchId) === task)
        this.pending.delete(over.matchId);
    });
  }

  /** Never rejects: a failure is logged after the retries, and the queue goes on. */
  private async score(over: ScoredOver, runs: number): Promise<void> {
    const actual = bucketOf(runs);
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        const calls = await this.repository.scoreOver(
          over.matchId,
          over.innings,
          over.over,
          actual,
        );
        if (calls > 0)
          this.logger.log(
            `Scored ${calls} calls for innings ${over.innings} over ${over.over} of ${over.matchId} (${runs} runs)`,
          );
        this.scored.next(over);
        return;
      } catch (error) {
        this.logger.warn(
          `Scoring over ${over.innings}.${over.over} of ${over.matchId} failed (attempt ${attempt}): ${(error as Error).message}`,
        );
        if (attempt < ATTEMPTS)
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_MS * attempt),
          );
      }
    }
    this.logger.error(
      `Over ${over.innings}.${over.over} of ${over.matchId} left unscored`,
    );
  }
}
