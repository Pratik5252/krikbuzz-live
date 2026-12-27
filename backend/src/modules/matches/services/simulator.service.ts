import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Format } from '../engine/formats.js';
import { playBall } from '../engine/play.js';
import { createRng, randomSeed, type Rng } from '../engine/rng.js';
import type { MatchState } from '../engine/types.js';
import { MatchesRepository } from '../matches.repository.js';
import type { BallEvent, MatchRow, MatchSummary, MatchView, SimulationInfo } from '../types/match.types.js';
import { toBallEvent } from '../utils/ball-event.js';
import { rebuildMatch } from '../utils/rebuild.js';
import { toSummary } from '../utils/summary.js';
import { MatchEventsService } from './match-events.service.js';
import { TeamsService } from './teams.service.js';

/** The slug of the always-live match. */
export const DEMO_SLUG = 'demo';
/** The demo's line-up and format. */
const DEMO_MATCH = { teamA: 'IND', teamB: 'AUS', format: 'T20' as Format };
/** The demo must show fans at least one ball every 3 s. */
const DEMO_MAX_GAP_MS = 3000;
/**
 * Room left for a save that runs slower than the one before it. The wait
 * subtracts the time the last save took, but the next save can still take
 * longer, which delays the ball fans see by the difference.
 */
const SAVE_MARGIN_MS = 200;
/** The demo's longest wait between balls. */
const DEMO_MAX_DELAY_MS = DEMO_MAX_GAP_MS - SAVE_MARGIN_MS;
/** A ball every 2-2.8 s, at random in that range. */
export const DEFAULT_DELAY = { minDelayMs: 2000, maxDelayMs: DEMO_MAX_DELAY_MS } as const;

/** A match this process is bowling. */
interface Runner {
  row: MatchRow;
  state: MatchState;
  events: BallEvent[];
  inningsIds: Map<number, string>;
  openOverId: string | null;
  rng: Rng;
  timer: NodeJS.Timeout | null;
  running: boolean;
  minDelayMs: number;
  maxDelayMs: number;
  failures: number;
}

export interface Delays {
  minDelayMs?: number | undefined;
  maxDelayMs?: number | undefined;
}

export interface CreateMatchInput extends Delays {
  slug: string;
  format: Format;
  teamA: string;
  teamB: string;
  start: boolean;
}

/**
 * Bowls every live match on a timer, one runner per match. Each tick
 * draws the next ball on a copy of the state, stores it, and only then makes
 * the copy the live state and publishes the ball. A failed insert leaves the
 * state as it was and the next tick draws again: the database wins.
 *
 * `SIMULATOR_ENABLED=false` turns it off, for a second instance and tests.
 */
@Injectable()
export class SimulatorService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SimulatorService.name);
  private readonly runners = new Map<string, Runner>();
  private shuttingDown = false;
  /** When the last demo loop bowled its final ball, until the next loop takes it over. */
  private demoLastBallAt: number | null = null;

  constructor(
    private readonly repository: MatchesRepository,
    private readonly teams: TeamsService,
    private readonly bus: MatchEventsService,
  ) {}

  get enabled(): boolean {
    return process.env['SIMULATOR_ENABLED'] !== 'false';
  }

  /** Picks up every live match where it stopped, then makes sure the demo is live. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled) {
      this.logger.log('Simulator disabled (SIMULATOR_ENABLED=false)');
      return;
    }
    for (const row of await this.repository.findByStatus('LIVE')) {
      try {
        await this.resume(row, {});
      } catch (error) {
        this.logger.error(`Could not resume match ${row.id}: ${(error as Error).message}`);
      }
    }
    await this.ensureDemo();
  }

  onApplicationShutdown(): void {
    this.shuttingDown = true;
    for (const runner of this.runners.values()) this.halt(runner);
  }

  /** The live view of a match this process is bowling, or null. */
  liveView(matchId: string): MatchView | null {
    const runner = this.runners.get(matchId);
    return runner ? viewOf(runner) : null;
  }

  /** The live view of the match this process bowls under a slug, or null. */
  liveViewBySlug(slug: string): MatchView | null {
    for (const runner of this.runners.values()) if (runner.row.slug === slug) return viewOf(runner);
    return null;
  }

  /** Creates a match, live at once when `start` is set. */
  async create(input: CreateMatchInput): Promise<MatchSummary> {
    if (input.teamA === input.teamB) throw new BadRequestException('A match needs two different teams');
    const delays = resolveDelays(input.slug, input);
    if (input.start) this.requireEnabled();
    const [teamA, teamB] = await this.teams.byCodes(input.teamA, input.teamB);
    // Toss: a coin, then the winner bats or bowls (captains chase a little more often in T20s).
    const tossWinner = Math.random() < 0.5 ? teamA : teamB;
    const other = tossWinner === teamA ? teamB : teamA;
    const battingFirst = Math.random() < 0.45 ? tossWinner : other;
    const row = await this.repository.createMatch({
      slug: input.slug,
      format: input.format,
      teamAId: teamA.id,
      teamBId: teamB.id,
      tossWonId: tossWinner.id,
      battingFirstId: battingFirst.id,
      status: input.start ? 'LIVE' : 'UPCOMING',
    });
    if (input.start) await this.resume(row, delays);
    return this.summaryOf(row);
  }

  /** Starts an upcoming match, resumes a stopped one, or changes the pace of a running one. */
  async start(matchId: string, delays: Delays): Promise<MatchSummary> {
    this.requireEnabled();
    const existing = this.runners.get(matchId);
    if (existing) {
      Object.assign(existing, resolveDelays(existing.row.slug, delays));
      if (!existing.running) {
        existing.running = true;
        this.schedule(existing);
      }
      return this.summaryOf(existing.row);
    }
    const row = await this.findRow(matchId);
    if (row.status === 'COMPLETED') throw new ConflictException('This match is over; restart it to play a new one');
    const resolved = resolveDelays(row.slug, delays);
    if (row.status === 'UPCOMING') {
      await this.repository.setStatus(row.id, 'LIVE');
      row.status = 'LIVE';
    }
    await this.resume(row, resolved);
    return this.summaryOf(row);
  }

  /** Pauses a running match. It stays live; a restart of the app resumes it. */
  async stop(matchId: string): Promise<MatchSummary> {
    const runner = this.runners.get(matchId);
    if (!runner) return this.summaryOf(await this.findRow(matchId));
    runner.running = false;
    this.halt(runner);
    return this.summaryOf(runner.row);
  }

  /**
   * Abandons the match and starts a new one with the same teams and slug,
   * in the format given or the same one. Balls of the old match stay stored.
   */
  async restart(matchId: string, options: Delays & { format?: Format | undefined }): Promise<MatchSummary> {
    this.requireEnabled();
    const runner = this.runners.get(matchId);
    const row = runner?.row ?? (await this.findRow(matchId));
    const [teamA, teamB] = await this.teams.pair(row.teamAId, row.teamBId);
    const delays = resolveDelays(row.slug, {
      minDelayMs: options.minDelayMs ?? runner?.minDelayMs,
      maxDelayMs: options.maxDelayMs ?? runner?.maxDelayMs,
    });
    if (runner) {
      runner.running = false;
      this.halt(runner);
      this.runners.delete(matchId);
    }
    if (row.status !== 'COMPLETED') {
      await this.repository.setStatus(row.id, 'COMPLETED');
      if (runner) {
        runner.state.status = 'COMPLETED';
        runner.state.result ??= { winnerTeamId: null, text: 'Match abandoned' };
        this.bus.publish({ kind: 'completed', view: { ...viewOf(runner), row: { ...row, status: 'COMPLETED' }, simulation: null } });
      }
    }
    return this.create({
      slug: row.slug,
      format: options.format ?? row.format,
      teamA: teamA.code,
      teamB: teamB.code,
      start: true,
      ...delays,
    });
  }

  /** Starts a runner for a live match, rebuilding its state from the stored balls. */
  private async resume(row: MatchRow, delays: Delays): Promise<void> {
    if (this.runners.has(row.id)) return;
    const teams = await this.teams.pair(row.teamAId, row.teamBId);
    const rebuilt = rebuildMatch(row, teams, await this.repository.loadHistory(row.id));
    const runner: Runner = {
      row,
      state: rebuilt.state,
      events: rebuilt.events,
      inningsIds: rebuilt.inningsIds,
      openOverId: rebuilt.openOverId,
      rng: createRng(randomSeed()),
      timer: null,
      running: true,
      failures: 0,
      ...resolveDelays(row.slug, delays),
    };
    this.runners.set(row.id, runner);
    this.logger.log(`Bowling match ${row.id} (${row.slug}) from ball ${rebuilt.events.length + 1}`);
    // The next demo loop counts its first gap from the last ball of the one before.
    const sinceLastBall = row.slug === DEMO_SLUG && this.demoLastBallAt !== null ? Date.now() - this.demoLastBallAt : 0;
    this.demoLastBallAt = null;
    this.schedule(runner, sinceLastBall);
  }

  /**
   * Sets the timer for the next ball. `elapsedMs` is how long the last tick
   * took (mostly its save); it comes off the wait, so the time between balls
   * is the random gap, not the gap plus the save.
   */
  private schedule(runner: Runner, elapsedMs = 0): void {
    if (this.shuttingDown || !runner.running) return;
    const gap = runner.minDelayMs + Math.random() * (runner.maxDelayMs - runner.minDelayMs);
    runner.timer = setTimeout(() => void this.tick(runner), Math.max(0, gap - elapsedMs));
  }

  /** One ball: draw on a copy, store, then commit and publish. */
  private async tick(runner: Runner): Promise<void> {
    runner.timer = null;
    if (!runner.running || this.runners.get(runner.row.id) !== runner) return;
    const startedAt = Date.now();

    const draft = structuredClone(runner.state);
    const step = playBall(draft, runner.rng);
    const { ball, events } = step;
    const innings = draft.innings[ball.inningsNumber - 1]!;
    try {
      const saved = await this.repository.saveBall({
        matchId: runner.row.id,
        inningsId: runner.inningsIds.get(ball.inningsNumber) ?? null,
        inningsNumber: ball.inningsNumber,
        battingTeamId: innings.battingTeamId,
        bowlingTeamId: innings.bowlingTeamId,
        overId: events.overStarted ? null : runner.openOverId,
        overNumber: ball.overNumber,
        bowlerId: ball.bowlerId,
        batterId: ball.batterId,
        nonStrikerId: ball.nonStrikerId,
        batterRuns: ball.delivery.batterRuns,
        extras: ball.delivery.extras,
        extraType: ball.delivery.extraType,
        isValidDelivery: ball.isValidDelivery,
        wicketType: ball.delivery.wicketType,
        dismissedPlayerId: ball.dismissedPlayerId,
        overCompleted: Boolean(events.overCompleted),
        matchCompleted: events.matchCompleted ? { resultTeamId: events.matchCompleted.winnerTeamId } : null,
      });

      // Stored: now it happened.
      runner.state = draft;
      runner.inningsIds.set(ball.inningsNumber, saved.inningsId);
      runner.openOverId = events.overCompleted ? null : saved.overId;
      runner.failures = 0;
      const event = toBallEvent(draft, ball, { seq: saved.seq, matchId: runner.row.id, createdAt: saved.createdAt, commentary: null }, {
        overComplete: Boolean(events.overCompleted),
        inningsComplete: Boolean(events.inningsCompleted),
      });
      runner.events.push(event);
      this.bus.publish({ kind: 'ball', matchId: runner.row.id, slug: runner.row.slug, event });

      if (events.matchCompleted) {
        this.finish(runner, events.matchCompleted.winnerTeamId);
        return;
      }
    } catch (error) {
      runner.failures += 1;
      this.logger.warn(`Ball not stored for match ${runner.row.id} (attempt ${runner.failures}): ${(error as Error).message}`);
    }
    this.schedule(runner, Date.now() - startedAt);
  }

  /** Hands the finished match to the read cache and, for the demo, starts the next loop. */
  private finish(runner: Runner, resultTeamId: string | null): void {
    runner.running = false;
    this.runners.delete(runner.row.id);
    const row: MatchRow = { ...runner.row, status: 'COMPLETED', resultTeamId };
    this.bus.publish({ kind: 'completed', view: { ...viewOf(runner), row, simulation: null } });
    this.logger.log(`Match ${row.id} (${row.slug}) completed: ${runner.state.result?.text}`);
    if (row.slug === DEMO_SLUG) {
      this.demoLastBallAt = Date.now();
      this.nextDemo(runner, 0);
    }
  }

  /** Starts the next demo loop after `delayMs`, retrying until it is live. */
  private nextDemo(previous: Runner, delayMs: number): void {
    if (this.shuttingDown) return;
    setTimeout(() => {
      const [teamA, teamB] = previous.state.teams;
      this.create({
        slug: DEMO_SLUG,
        format: previous.state.format,
        teamA: teamA.code,
        teamB: teamB.code,
        start: true,
        minDelayMs: previous.minDelayMs,
        maxDelayMs: previous.maxDelayMs,
      }).catch((error: unknown) => {
        if (error instanceof ConflictException) return; // an admin already started one
        this.logger.warn(`Next demo match not started, retrying: ${(error as Error).message}`);
        this.nextDemo(previous, DEMO_MAX_DELAY_MS);
      });
    }, delayMs);
  }

  /** Creates the demo match when no live one exists. */
  private async ensureDemo(): Promise<void> {
    if (this.liveViewBySlug(DEMO_SLUG)) return;
    try {
      await this.create({ slug: DEMO_SLUG, ...DEMO_MATCH, start: true });
    } catch (error) {
      if (error instanceof ConflictException) return;
      this.logger.error(`Demo match not started: ${(error as Error).message}. Has seed/seed.sql been run?`);
    }
  }

  private halt(runner: Runner): void {
    if (runner.timer) clearTimeout(runner.timer);
    runner.timer = null;
  }

  private requireEnabled(): void {
    if (!this.enabled) throw new ServiceUnavailableException('The simulator is disabled on this instance');
  }

  private async findRow(matchId: string): Promise<MatchRow> {
    const row = await this.repository.findById(matchId);
    if (!row) throw new NotFoundException('Match not found');
    return row;
  }

  private async summaryOf(row: MatchRow): Promise<MatchSummary> {
    const runner = this.runners.get(row.id);
    return toSummary(runner?.row ?? row, await this.teams.pair(row.teamAId, row.teamBId), runner ? simulationOf(runner) : null);
  }
}

function viewOf(runner: Runner): MatchView {
  return { row: runner.row, state: runner.state, events: runner.events, simulation: simulationOf(runner) };
}

function simulationOf(runner: Runner): SimulationInfo {
  return { running: runner.running, minDelayMs: runner.minDelayMs, maxDelayMs: runner.maxDelayMs };
}

/**
 * Fills in default delays and checks them. The demo keeps its 3 s
 * ceiling; other matches may run slower.
 */
export function resolveDelays(slug: string, delays: Delays): { minDelayMs: number; maxDelayMs: number } {
  const minDelayMs = delays.minDelayMs ?? DEFAULT_DELAY.minDelayMs;
  const maxDelayMs = delays.maxDelayMs ?? Math.max(minDelayMs, DEFAULT_DELAY.maxDelayMs);
  if (minDelayMs > maxDelayMs) throw new BadRequestException('minDelayMs must not be more than maxDelayMs');
  if (slug === DEMO_SLUG && maxDelayMs > DEMO_MAX_DELAY_MS) {
    throw new BadRequestException(
      `The demo match must show a ball at least every ${DEMO_MAX_GAP_MS / 1000} s, so maxDelayMs must be at most ${DEMO_MAX_DELAY_MS}`,
    );
  }
  return { minDelayMs, maxDelayMs };
}
