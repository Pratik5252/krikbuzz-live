import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RateLimitedError,
  type GeneratedText,
  type TextModel,
  type TextRequest,
} from '../../../core/ai/ai.types.js';
import type { LiveHubService } from '../../matches/services/live-hub.service.js';
import { MatchEventsService } from '../../matches/services/match-events.service.js';
import type { MatchesService } from '../../matches/services/matches.service.js';
import type {
  BallEvent,
  LiveEvent,
  MatchView,
} from '../../matches/types/match.types.js';
import { CommentaryService } from './commentary.service.js';

const player = (id: string, name: string) => ({ id, name });

function ball(seq: number): BallEvent {
  return {
    type: 'ball',
    seq,
    matchId: 'm1',
    innings: 1,
    over: 17,
    ball: 5,
    overBall: '16.5',
    bowler: player('b1', 'Nathan Ellis'),
    batter: player('p1', 'Sanju Samson'),
    nonStriker: player('p2', 'Arshdeep Singh'),
    batterRuns: 4,
    extras: 0,
    extraType: null,
    isValidDelivery: true,
    wicketType: null,
    dismissed: null,
    freeHit: false,
    label: '4',
    text: '16.5 Nathan Ellis to Sanju Samson, FOUR',
    commentary: null,
    score: { runs: 160, wickets: 7, overs: '16.5' },
    scorebug: {
      striker: {
        playerId: 'p1',
        name: 'Sanju Samson',
        runs: 21,
        balls: 17,
        fours: 2,
        sixes: 1,
        strikeRate: 123.5,
      },
      nonStriker: {
        playerId: 'p2',
        name: 'Arshdeep Singh',
        runs: 5,
        balls: 5,
        fours: 0,
        sixes: 0,
        strikeRate: 100,
      },
      bowler: {
        playerId: 'b1',
        name: 'Nathan Ellis',
        overs: '3.5',
        runs: 25,
        wickets: 2,
        economy: 6.5,
      },
      partnership: { runs: 9, balls: 6 },
      runRate: 9.5,
      projected: 190,
      target: null,
      required: null,
      freeHit: false,
    },
    overComplete: false,
    inningsComplete: false,
    result: null,
    createdAt: '2026-12-27T10:00:00.000Z',
  };
}

class FakeModel implements TextModel {
  readonly provider = 'fake';
  supports = () => true;
  readonly models = ['fake-model'];
  requests: TextRequest[] = [];
  constructor(private readonly answer: () => Promise<string>) {}
  warmed: (readonly string[] | undefined)[] = [];
  warm(models?: readonly string[]): Promise<void> {
    this.warmed.push(models);
    return Promise.resolve();
  }
  async generate(request: TextRequest): Promise<GeneratedText> {
    this.requests.push(request);
    return { text: await this.answer(), model: 'fake-model' };
  }
}

function setup(
  answer: () => Promise<string>,
  { watching = true, enabled = true } = {},
) {
  vi.stubEnv('COMMENTARY_ENABLED', enabled ? 'true' : 'false');
  const stored = ball(42);
  // One ball object per seq, so a line written on one ball does not stop the next.
  const balls = new Map<number, BallEvent>([[42, stored]]);
  const ballFor = (seq: number) => {
    if (!balls.has(seq)) balls.set(seq, ball(seq));
    return balls.get(seq)!;
  };
  const bus = new MatchEventsService();
  const published: LiveEvent[] = [];
  bus.events.subscribe((e) => published.push(e));
  const view = {
    state: {
      teams: [
        {
          players: [
            { name: 'Sanju Samson' },
            { name: 'Arshdeep Singh' },
            { name: 'Travis Head' },
          ],
        },
        { players: [{ name: 'Nathan Ellis' }] },
      ],
    },
  } as unknown as MatchView;
  const matches = {
    view: vi.fn(async () => view),
    ballAt: vi.fn(async (_m: string, seq: number) => ballFor(seq)),
    setCommentary: vi.fn(async (_m: string, seq: number, line: string) => {
      const target = ballFor(seq);
      if (target.commentary !== null) return false;
      target.commentary = line;
      return true;
    }),
  };
  const hub = { hasWatcher: vi.fn(() => watching) };
  const model = new FakeModel(answer);
  const service = new CommentaryService(
    bus,
    matches as unknown as MatchesService,
    hub as unknown as LiveHubService,
    model,
  );
  return { service, model, matches, published, stored };
}

afterEach(() => vi.unstubAllEnvs());

describe('CommentaryService', () => {
  it('stores a checked line once and publishes it as a commentary frame', async () => {
    const { service, model, published, stored } = setup(
      async () => 'Samson drives Ellis away for FOUR.',
    );
    await service.comment('m1', 'demo', 42);
    expect(stored.commentary).toBe('Samson drives Ellis away for FOUR.');
    expect(published).toEqual([
      {
        kind: 'commentary',
        slug: 'demo',
        frame: {
          type: 'commentary',
          matchId: 'm1',
          ballSeq: 42,
          text: 'Samson drives Ellis away for FOUR.',
        },
      },
    ]);
    expect(JSON.parse(model.requests[0]!.prompt)).toMatchObject({
      ball: '16.5',
      batter: 'Sanju Samson',
      outcome: 'FOUR',
    });
  });

  it('asks nothing when no signed-in fan is watching', async () => {
    const { service, model } = setup(async () => 'x', { watching: false });
    await service.comment('m1', 'demo', 42);
    expect(model.requests).toHaveLength(0);
  });

  it('asks nothing when switched off', async () => {
    const { service, model } = setup(async () => 'x', { enabled: false });
    await service.comment('m1', 'demo', 42);
    expect(model.requests).toHaveLength(0);
  });

  it('drops a line that names someone not in the facts, leaving the ball without one', async () => {
    const { service, published, stored } = setup(
      async () => 'Head misfields and Samson gets FOUR.',
    );
    await service.comment('m1', 'demo', 42);
    expect(stored.commentary).toBeNull();
    expect(published).toHaveLength(0);
  });

  it('runs at most two requests per match at a time, skipping balls beyond that', async () => {
    const releases: ((line: string) => void)[] = [];
    const { service, model } = setup(
      () => new Promise<string>((r) => releases.push(r)),
    );
    const first = service.comment('m1', 'demo', 42);
    const second = service.comment('m1', 'demo', 43);
    await vi.waitFor(() => expect(model.requests).toHaveLength(2));
    await service.comment('m1', 'demo', 44);
    expect(model.requests).toHaveLength(2);
    for (const release of releases)
      release('Samson drives Ellis away for FOUR.');
    await Promise.all([first, second]);
    // Both finished: the next ball gets a request again.
    const third = service.comment('m1', 'demo', 45);
    await vi.waitFor(() => expect(model.requests).toHaveLength(3));
    releases[2]?.('Samson drives Ellis away for FOUR.');
    await third;
  });

  it('asks only for notable balls; a single mid-over keeps its data-built line', async () => {
    const { service, model, matches } = setup(async () => 'x');
    const single = { ...ball(50), batterRuns: 1, label: '1' };
    matches.ballAt.mockResolvedValueOnce(single);
    await service.comment('m1', 'demo', 50);
    expect(model.requests).toHaveLength(0);
    expect(single.commentary).toBeNull();
  });

  it('warms its models once when commentary is on, and not when it is off', () => {
    const on = setup(async () => 'x');
    on.service.onModuleInit();
    expect(on.model.warmed).toEqual([['fake-model']]);
    on.service.onModuleDestroy();

    const off = setup(async () => 'x', { enabled: false });
    off.service.onModuleInit();
    expect(off.model.warmed).toEqual([]);
  });

  it('stops asking for a while after a 429', async () => {
    const { service, model } = setup(() =>
      Promise.reject(new RateLimitedError(60_000)),
    );
    await service.comment('m1', 'demo', 42);
    await service.comment('m1', 'demo', 43);
    expect(model.requests).toHaveLength(1);
  });

  it('never rejects when the model fails', async () => {
    const { service, stored } = setup(() =>
      Promise.reject(new Error('timeout')),
    );
    await expect(service.comment('m1', 'demo', 42)).resolves.toBeUndefined();
    expect(stored.commentary).toBeNull();
  });
});
