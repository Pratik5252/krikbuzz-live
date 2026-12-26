import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testTeams } from '../engine/test-teams.js';
import type { MatchesRepository, NewBall, NewMatch } from '../matches.repository.js';
import type { LiveEvent, MatchRow } from '../types/match.types.js';
import { MatchEventsService } from './match-events.service.js';
import { MatchesService, after } from './matches.service.js';
import { SimulatorService, resolveDelays } from './simulator.service.js';
import type { TeamsService } from './teams.service.js';

/** An in-memory stand-in for the repository: seq from a counter, failures on demand. */
class FakeRepository {
  seq = 0;
  fail = false;
  matches: MatchRow[] = [];
  saved: NewBall[] = [];
  loadHistoryCalls = 0;

  listRecentCalls = 0;
  failList = false;

  async listRecent(): Promise<MatchRow[]> {
    this.listRecentCalls += 1;
    if (this.failList) throw new Error('database down');
    return [...this.matches];
  }

  async findByStatus(): Promise<MatchRow[]> {
    return [];
  }
  async createMatch(input: NewMatch): Promise<MatchRow> {
    const row: MatchRow = {
      id: `00000000-0000-7000-8000-${String(this.matches.length + 1).padStart(12, '0')}`,
      slug: input.slug,
      status: input.status,
      format: input.format,
      teamAId: input.teamAId,
      teamBId: input.teamBId,
      tossWonId: input.tossWonId,
      resultTeamId: null,
      createdAt: new Date(),
    };
    this.matches.push(row);
    this.innings.set(row.id, input.battingFirstId);
    return row;
  }
  innings = new Map<string, string>();
  async loadHistory(matchId: string) {
    this.loadHistoryCalls += 1;
    const batting = this.innings.get(matchId) ?? 'IND';
    return { innings: [{ id: `${matchId}-1`, inningPhase: 1, battingTeamId: batting, bowlingTeamId: batting === 'IND' ? 'AUS' : 'IND' }], overs: [], balls: [] };
  }
  /** How long each save takes, in fake time. */
  saveDelayMs = 0;
  async saveBall(ball: NewBall) {
    if (this.saveDelayMs) await new Promise((r) => setTimeout(r, this.saveDelayMs));
    if (this.fail) throw new Error('connection lost');
    this.saved.push(ball);
    return { seq: ++this.seq, createdAt: new Date(), inningsId: ball.inningsId ?? `inn-${ball.inningsNumber}`, overId: ball.overId ?? `over-${this.seq}` };
  }
  async setStatus(): Promise<void> {}
  async findById(id: string) {
    return this.matches.find((m) => m.id === id) ?? null;
  }
  async findBySlug(slug: string) {
    return this.matches.filter((m) => m.slug === slug).at(-1) ?? null;
  }
}

const fakeTeams = {
  async byCodes() {
    return testTeams();
  },
  async pair() {
    return testTeams();
  },
} as unknown as TeamsService;

function setup() {
  const repository = new FakeRepository();
  const bus = new MatchEventsService();
  const events: LiveEvent[] = [];
  bus.events.subscribe((e) => events.push(e));
  const simulator = new SimulatorService(repository as unknown as MatchesRepository, fakeTeams, bus);
  return { repository, bus, events, simulator, balls: () => events.filter((e) => e.kind === 'ball') };
}

describe('SimulatorService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('SIMULATOR_ENABLED', 'true');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('starts the demo on boot and bowls a ball every 2-3 s, stored before it is published', async () => {
    const { repository, simulator, balls } = setup();
    await simulator.onApplicationBootstrap();
    expect(repository.matches).toHaveLength(1);
    expect(repository.matches[0]!.slug).toBe('demo');

    await vi.advanceTimersByTimeAsync(1999);
    expect(balls()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1001);
    expect(balls()).toHaveLength(1);
    expect(repository.saved).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(30_000);
    const seqs = balls().map((e) => (e.kind === 'ball' ? e.event.seq : 0));
    expect(seqs.length).toBeGreaterThanOrEqual(10);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    simulator.onApplicationShutdown();
  });

  it('keeps the gap fans see within 2-2.8 s when every save is slow', async () => {
    const { repository, bus, simulator } = setup();
    repository.saveDelayMs = 600;
    const seenAt: number[] = [];
    bus.events.subscribe((e) => {
      if (e.kind === 'ball') seenAt.push(Date.now());
    });
    await simulator.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(60_000);
    const gaps = seenAt.slice(1).map((t, i) => t - seenAt[i]!);
    expect(gaps.length).toBeGreaterThanOrEqual(15);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2000);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(2800);
    simulator.onApplicationShutdown();
  });

  it('publishes nothing and keeps its state when the insert fails, then carries on (DB wins)', async () => {
    const { repository, simulator, balls } = setup();
    await simulator.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(3000);
    const before = simulator.liveViewBySlug('demo')!.state.innings[0]!.legalBalls + simulator.liveViewBySlug('demo')!.events.length;

    repository.fail = true;
    await vi.advanceTimersByTimeAsync(9000);
    expect(balls()).toHaveLength(1);
    const view = simulator.liveViewBySlug('demo')!;
    expect(view.state.innings[0]!.legalBalls + view.events.length).toBe(before);

    repository.fail = false;
    await vi.advanceTimersByTimeAsync(3000);
    const seqs = balls().map((e) => (e.kind === 'ball' ? e.event.seq : 0));
    expect(seqs.slice(0, 2)).toEqual([1, 2]); // the failed draws never became balls
    expect(repository.saved).toHaveLength(seqs.length);
    simulator.onApplicationShutdown();
  });

  it('loops the demo: a finished match is handed over and the next one starts', async () => {
    const { repository, simulator, events } = setup();
    await simulator.onApplicationBootstrap();
    for (let i = 0; i < 400 && repository.matches.length < 2; i++) await vi.advanceTimersByTimeAsync(3000);
    expect(events.some((e) => e.kind === 'completed')).toBe(true);
    expect(repository.matches).toHaveLength(2);
    expect(repository.matches[1]!.slug).toBe('demo');
    simulator.onApplicationShutdown();
  });

  it('keeps the gap across a demo loop within 2.8 s', async () => {
    const { repository, bus, simulator } = setup();
    const seen: { matchId: string; at: number }[] = [];
    bus.events.subscribe((e) => {
      if (e.kind === 'ball') seen.push({ matchId: e.matchId, at: Date.now() });
    });
    await simulator.onApplicationBootstrap();
    for (let i = 0; i < 400 && !seen.some((b) => b.matchId !== seen[0]!.matchId); i++) await vi.advanceTimersByTimeAsync(3000);
    const first = seen.findIndex((b) => b.matchId !== seen[0]!.matchId);
    expect(first).toBeGreaterThan(0);
    expect(repository.matches).toHaveLength(2);
    expect(seen[first]!.at - seen[first - 1]!.at).toBeLessThanOrEqual(2800);
    simulator.onApplicationShutdown();
  });

  it('stops and resumes a match', async () => {
    const { simulator, balls } = setup();
    await simulator.onApplicationBootstrap();
    const id = simulator.liveViewBySlug('demo')!.row.id;
    await simulator.stop(id);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(balls()).toHaveLength(0);
    const summary = await simulator.start(id, { minDelayMs: 500, maxDelayMs: 500 });
    expect(summary.simulation).toEqual({ running: true, minDelayMs: 500, maxDelayMs: 500 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(balls()).toHaveLength(2);
    simulator.onApplicationShutdown();
  });

  it('keeps the demo at one ball every 3 s or faster', () => {
    expect(() => resolveDelays('demo', { maxDelayMs: 5000 })).toThrow(/3 s/);
    expect(resolveDelays('ind-v-aus', { minDelayMs: 4000, maxDelayMs: 8000 })).toEqual({ minDelayMs: 4000, maxDelayMs: 8000 });
    expect(resolveDelays('demo', {})).toEqual({ minDelayMs: 2000, maxDelayMs: 2800 });
    expect(() => resolveDelays('demo', { maxDelayMs: 3000 })).toThrow();
    expect(() => resolveDelays('x', { minDelayMs: 3000, maxDelayMs: 2000 })).toThrow();
  });
});

describe('MatchesService', () => {
  it('loads a finished match once for many simultaneous readers, then serves it from memory', async () => {
    vi.stubEnv('SIMULATOR_ENABLED', 'false');
    const { repository, bus, simulator } = setup();
    const row = await repository.createMatch({
      slug: 'old',
      format: 'T20',
      teamAId: 'IND',
      teamBId: 'AUS',
      tossWonId: 'IND',
      battingFirstId: 'IND',
      status: 'COMPLETED',
    });
    const service = new MatchesService(repository as unknown as MatchesRepository, simulator, fakeTeams, bus);
    const views = await Promise.all(Array.from({ length: 100 }, () => service.view(row.id)));
    expect(repository.loadHistoryCalls).toBe(1);
    expect(new Set(views).size).toBe(1);
    await service.view(row.id);
    expect(repository.loadHistoryCalls).toBe(1);
    vi.unstubAllEnvs();
  });

  it('runs the match list query once for many readers and again after it expires', async () => {
    vi.stubEnv('SIMULATOR_ENABLED', 'false');
    const { repository, bus, simulator } = setup();
    await repository.createMatch({ slug: 'old', format: 'T20', teamAId: 'IND', teamBId: 'AUS', tossWonId: 'IND', battingFirstId: 'IND', status: 'COMPLETED' });
    const service = new MatchesService(repository as unknown as MatchesRepository, simulator, fakeTeams, bus);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

    const lists = await Promise.all(Array.from({ length: 100 }, () => service.list()));
    expect(repository.listRecentCalls).toBe(1);
    expect(lists[99]).toHaveLength(1);

    now.mockReturnValue(1_004_999);
    await service.list();
    expect(repository.listRecentCalls).toBe(1);

    now.mockReturnValue(1_005_000);
    await service.list();
    expect(repository.listRecentCalls).toBe(2);
    now.mockRestore();
    vi.unstubAllEnvs();
  });

  it('drops the cached match list when asked, when a match ends, and after a failed query', async () => {
    vi.stubEnv('SIMULATOR_ENABLED', 'false');
    const { repository, bus, simulator } = setup();
    const service = new MatchesService(repository as unknown as MatchesRepository, simulator, fakeTeams, bus);
    service.onModuleInit();

    await service.list();
    service.invalidateList();
    await service.list();
    expect(repository.listRecentCalls).toBe(2);

    const view = { row: { id: 'x' } } as never;
    bus.publish({ kind: 'completed', view });
    await service.list();
    expect(repository.listRecentCalls).toBe(3);

    repository.failList = true;
    service.invalidateList();
    await expect(service.list()).rejects.toThrow('database down');
    repository.failList = false;
    await service.list();
    expect(repository.listRecentCalls).toBe(5);
    service.onModuleDestroy();
    vi.unstubAllEnvs();
  });

  it('finds the balls after a seq with a binary search', () => {
    const events = [3, 5, 8, 13].map((seq) => ({ seq }) as never);
    expect(after(events, 0).map((e: { seq: number }) => e.seq)).toEqual([3, 5, 8, 13]);
    expect(after(events, 5).map((e: { seq: number }) => e.seq)).toEqual([8, 13]);
    expect(after(events, 6).map((e: { seq: number }) => e.seq)).toEqual([8, 13]);
    expect(after(events, 13)).toEqual([]);
  });
});
