import {
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { snapshotOf } from '../engine/snapshot.js';
import { MatchesRepository } from '../matches.repository.js';
import type {
  BallEvent,
  MatchDetailResponse,
  MatchRow,
  MatchSummary,
  MatchView,
} from '../types/match.types.js';
import { LruCache } from '../../../core/cache/lru-cache.js';
import { rebuildMatch } from '../utils/rebuild.js';
import { scorecardOf, type Scorecard } from '../utils/scorecard.js';
import { toSummary } from '../utils/summary.js';
import { MatchEventsService } from './match-events.service.js';
import { SimulatorService } from './simulator.service.js';
import { TeamsService } from './teams.service.js';

/** Finished matches kept in memory. One T20 is about 250 balls, roughly 100 KB. */
const FINISHED_CACHE_SIZE = 50;
/** Finished matches in `GET /api/matches`. */
const RECENT_COMPLETED = 20;
/** Scorecards kept, one per match and latest ball. */
const SCORECARD_CACHE_SIZE = 50;
/** How long the match list query is reused before it runs again. */
const LIST_TTL_MS = 5000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a match id; anything else is read as a slug such as `demo`. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/**
 * The read side of matches. A match the simulator is bowling is read
 * from its memory, a finished one from an LRU cache, and only a miss touches
 * the database. Concurrent misses on one match share a single load, so a
 * crowd opening a finished match costs one query, not one each.
 */
@Injectable()
export class MatchesService implements OnModuleInit, OnModuleDestroy {
  private readonly finished = new LruCache<string, MatchView>(
    FINISHED_CACHE_SIZE,
  );
  private readonly loading = new Map<string, Promise<MatchView>>();
  /** Scorecards by `matchId:lastSeq`; a new ball makes a new key. */
  private readonly scorecards = new LruCache<string, Scorecard>(SCORECARD_CACHE_SIZE);
  /** The previous match under the same slug, by match id: the demo's last loop. */
  private readonly previousIds = new Map<string, string | null>();
  /** The last match list query and when it ran; shared by every caller until it expires. */
  private listRows: { rows: Promise<MatchRow[]>; at: number } | null = null;
  private subscription: Subscription | null = null;

  constructor(
    private readonly repository: MatchesRepository,
    private readonly simulator: SimulatorService,
    private readonly teams: TeamsService,
    private readonly bus: MatchEventsService,
  ) {}

  onModuleInit(): void {
    // A match that just ended goes straight into the cache, so its crowd never misses.
    this.subscription = this.bus.events.subscribe((event) => {
      if (event.kind !== 'completed') return;
      this.finished.set(event.view.row.id, event.view);
      this.invalidateList();
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /**
   * The live view of a match this process is bowling, by id or slug, or
   * null when it is not bowling it here.
   */
  liveView(idOrSlug: string): MatchView | null {
    return isUuid(idOrSlug)
      ? this.simulator.liveView(idOrSlug.toLowerCase())
      : this.simulator.liveViewBySlug(idOrSlug.toLowerCase());
  }

  /** A match by id or slug. 404 when there is none. */
  async view(idOrSlug: string): Promise<MatchView> {
    if (isUuid(idOrSlug)) {
      const id = idOrSlug.toLowerCase();
      return (
        this.simulator.liveView(id) ??
        this.finished.get(id) ??
        this.load(id, () => this.repository.findById(id))
      );
    }
    const slug = idOrSlug.toLowerCase();
    const live = this.simulator.liveViewBySlug(slug);
    if (live) return live;
    const row = await this.repository.findBySlug(slug);
    if (!row) throw new NotFoundException('Match not found');
    return this.finished.get(row.id) ?? this.load(row.id, async () => row);
  }

  /**
   * Live and upcoming matches, then the latest finished ones. The query runs
   * at most once every few seconds, however many fans open the list; a match
   * being bowled still shows its current state, which comes from memory.
   */
  async list(): Promise<MatchSummary[]> {
    const rows = await this.recentRows();
    return Promise.all(
      rows.map((row) =>
        this.summaryOf(this.simulator.liveView(row.id)?.row ?? row),
      ),
    );
  }

  /** Drops the cached match list, so the next read sees a match just created, started or ended. */
  invalidateList(): void {
    this.listRows = null;
  }

  /**
   * The full scorecard of a match. Built once per ball however many fans
   * have it open: the cache key is the match and its latest `seq`.
   */
  async scorecard(idOrSlug: string): Promise<{ matchId: string; lastSeq: number; scorecard: Scorecard }> {
    const view = await this.view(idOrSlug);
    const lastSeq = view.events.at(-1)?.seq ?? 0;
    const key = `${view.row.id}:${lastSeq}`;
    let scorecard = this.scorecards.get(key);
    if (!scorecard) {
      scorecard = scorecardOf(view);
      this.scorecards.set(key, scorecard);
    }
    return { matchId: view.row.id, lastSeq, scorecard };
  }

  async detail(idOrSlug: string): Promise<MatchDetailResponse> {
    const view = await this.view(idOrSlug);
    return {
      match: toSummary(view.row, view.state.teams, view.simulation),
      scoreboard: snapshotOf(view.state),
      lastSeq: view.events.at(-1)?.seq ?? 0,
    };
  }

  /**
   * Every ball after `since`, in order. Through the `demo` alias (or any
   * slug), a `since` inside the previous loop also returns that loop's
   * remaining balls, so a fan who reconnects across a loop misses nothing.
   */
  async ballsSince(idOrSlug: string, since: number): Promise<BallEvent[]> {
    const view = await this.view(idOrSlug);
    const balls = after(view.events, since);
    const first = view.events[0];
    if (isUuid(idOrSlug) || !first || since >= first.seq) return balls;

    const previous = await this.previousOf(view.row);
    if (!previous) return balls;
    const earlier = (await this.view(previous)).events;
    if (!earlier[0] || since < earlier[0].seq) return balls;
    return [...after(earlier, since), ...balls];
  }

  /**
   * One stored ball by seq, read the way replay reads: the match's memory
   * first, the database on a miss. Null when the match has no such ball.
   */
  async ballAt(idOrSlug: string, seq: number): Promise<BallEvent | null> {
    return findBall((await this.view(idOrSlug)).events, seq);
  }

  /**
   * Stores a ball's AI line in the database, then on the cached copy of the
   * ball, so replay from memory carries it too. False when the ball already
   * had a line and nothing was written.
   */
  async setCommentary(
    matchId: string,
    seq: number,
    line: string,
  ): Promise<boolean> {
    if (!(await this.repository.setCommentary(matchId, seq, line)))
      return false;
    const view = this.simulator.liveView(matchId) ?? this.finished.get(matchId);
    const ball = view ? findBall(view.events, seq) : null;
    if (ball) ball.commentary = line;
    return true;
  }

  /** Loads a match from the database once, however many callers ask at the same moment. */
  private load(
    id: string,
    findRow: () => Promise<MatchRow | null>,
  ): Promise<MatchView> {
    const pending = this.loading.get(id);
    if (pending) return pending;
    const promise = (async () => {
      const row = await findRow();
      if (!row) throw new NotFoundException('Match not found');
      const live = this.simulator.liveView(row.id); // it may have gone live meanwhile
      if (live) return live;
      const teams = await this.teams.pair(row.teamAId, row.teamBId);
      const rebuilt = rebuildMatch(
        row,
        teams,
        await this.repository.loadHistory(row.id),
      );
      const view: MatchView = {
        row,
        state: rebuilt.state,
        events: rebuilt.events,
        simulation: null,
      };
      // Only finished matches are immutable; an upcoming one can change any time.
      if (row.status === 'COMPLETED') this.finished.set(row.id, view);
      return view;
    })().finally(() => this.loading.delete(id));
    this.loading.set(id, promise);
    return promise;
  }

  private recentRows(): Promise<MatchRow[]> {
    const now = Date.now();
    if (this.listRows && now - this.listRows.at < LIST_TTL_MS)
      return this.listRows.rows;
    const entry = {
      rows: this.repository.listRecent(RECENT_COMPLETED),
      at: now,
    };
    // A failed query is not kept: the next caller tries again.
    entry.rows.catch(() => {
      if (this.listRows === entry) this.listRows = null;
    });
    this.listRows = entry;
    return entry.rows;
  }

  private async previousOf(row: MatchRow): Promise<string | null> {
    if (this.previousIds.has(row.id)) return this.previousIds.get(row.id)!;
    const previous = await this.repository.findPreviousBySlug(
      row.slug,
      row.createdAt,
    );
    this.previousIds.set(row.id, previous?.id ?? null);
    return previous?.id ?? null;
  }

  private async summaryOf(row: MatchRow): Promise<MatchSummary> {
    const live = this.simulator.liveView(row.id);
    return toSummary(
      row,
      await this.teams.pair(row.teamAId, row.teamBId),
      live?.simulation ?? null,
    );
  }
}

/** The events with `seq > since`; events are sorted, so a binary search finds the start. */
export function after(
  events: readonly BallEvent[],
  since: number,
): BallEvent[] {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (events[mid]!.seq <= since) lo = mid + 1;
    else hi = mid;
  }
  return events.slice(lo);
}

/** The ball with this seq, searched from the newest end, where lines are written. */
function findBall(events: readonly BallEvent[], seq: number): BallEvent | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const ball = events[i]!;
    if (ball.seq === seq) return ball;
    if (ball.seq < seq) return null;
  }
  return null;
}
