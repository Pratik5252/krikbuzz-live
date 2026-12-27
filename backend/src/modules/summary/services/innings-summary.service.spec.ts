import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import {
  RateLimitedError,
  type GeneratedText,
  type TextModel,
  type TextRequest,
} from '../../../core/ai/ai.types.js';
import { MatchEventsService } from '../../matches/services/match-events.service.js';
import type { MatchesService } from '../../matches/services/matches.service.js';
import type { LiveEvent, MatchView } from '../../matches/types/match.types.js';
import { scorecardOf } from '../../matches/utils/scorecard.js';
import { testView } from '../../matches/utils/test-view.js';
import type { InningsSummaryRepository } from '../innings-summary.repository.js';
import type { InningsSummaryView } from '../types/summary.types.js';
import { factsOf } from '../utils/facts.js';
import {
  DEFAULT_SUMMARY_MODELS,
  InningsSummaryService,
  RETRY_COOLDOWN_MS,
  SummaryUnavailableError,
} from './innings-summary.service.js';

const finished = testView();
const facts = factsOf(scorecardOf(finished).innings[0]!, null);
const GOOD = [
  `SUMMARY: ${facts.batting} made ${facts.score}.`,
  `1. ${facts.topBatters[0]!.name} made ${facts.topBatters[0]!.runs}.`,
  `2. ${facts.bestBowling!.name} took ${facts.bestBowling!.wickets}.`,
  `3. Over ${facts.biggestOver!.over} cost ${facts.biggestOver!.runs}.`,
].join('\n');

class FakeModel implements TextModel {
  readonly provider = 'fake';
  readonly models = ['shared'];
  supports: (model: string) => boolean = () => true;
  readonly requests: TextRequest[] = [];
  reply: () => Promise<string> = async () => GOOD;
  async generate(req: TextRequest): Promise<GeneratedText> {
    this.requests.push(req);
    return { text: await this.reply(), model: req.models![0]! };
  }
  async warm(): Promise<void> {}
}

class FakeRepository {
  readonly rows = new Map<string, InningsSummaryView>();
  async find(matchId: string, n: number): Promise<InningsSummaryView | null> {
    return this.rows.get(`${matchId}:${n}`) ?? null;
  }
  async insertOnce(input: { matchId: string; inningsNumber: number; summary: string; highlights: string[] }) {
    const key = `${input.matchId}:${input.inningsNumber}`;
    if (!this.rows.has(key))
      this.rows.set(key, {
        matchId: input.matchId,
        innings: input.inningsNumber,
        summary: input.summary,
        highlights: input.highlights,
        createdAt: '2026-12-27T12:00:00.000Z',
      });
    return this.rows.get(key)!;
  }
}

function setup(view: MatchView = finished, ai: FakeModel | null = new FakeModel()) {
  const bus = new MatchEventsService();
  const published: LiveEvent[] = [];
  bus.events.subscribe((e) => published.push(e));
  const matches = { view: async () => view, liveView: () => view } as unknown as MatchesService;
  const repo = new FakeRepository();
  const service = new InningsSummaryService(bus, matches, repo as unknown as InningsSummaryRepository, ai);
  let clock = 1_000_000;
  service.now = () => clock;
  service.onModuleInit();
  return { service, repo, ai, bus, published, tick: (ms: number) => (clock += ms) };
}

describe('InningsSummaryService', () => {
  beforeEach(() => {
    process.env['SUMMARY_ENABLED'] = 'true';
    delete process.env['SUMMARY_MODELS'];
  });
  afterEach(() => {
    delete process.env['SUMMARY_ENABLED'];
    delete process.env['SUMMARY_MODELS'];
  });

  it('writes, stores and pushes the summary of a finished innings once', async () => {
    const { service, repo, ai, published } = setup();
    const made = await service.attempt('m1', 1);
    expect(made).toMatchObject({ innings: 1, summary: `${facts.batting} made ${facts.score}.` });
    expect(made!.highlights).toHaveLength(3);
    expect(ai!.requests[0]!.models).toEqual(DEFAULT_SUMMARY_MODELS);
    expect(ai!.requests[0]!.prompt).toContain('<facts>');
    expect(repo.rows.size).toBe(1);
    expect(published).toContainEqual(
      expect.objectContaining({ kind: 'frame', frame: expect.objectContaining({ type: 'innings-summary', innings: 1 }) }),
    );

    await service.attempt('m1', 1);
    expect(ai!.requests).toHaveLength(1);
  });

  it('starts when the ball that ends an innings is published', async () => {
    const { bus, repo } = setup();
    const last = finished.events.findLast((e) => e.innings === 1)!;
    bus.publish({ kind: 'ball', matchId: 'm1', slug: 'demo', event: last });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(await repo.find('m1', 1)).not.toBeNull();
  });

  it('runs one attempt at a time per innings, however many fans ask', async () => {
    const { service, ai } = setup();
    let release!: (text: string) => void;
    ai!.reply = () => new Promise((r) => (release = r));
    const asks = [service.get('demo', 1), service.get('demo', 1), service.get('demo', 1)];
    await new Promise((r) => setTimeout(r, 0));
    release(GOOD);
    const results = await Promise.all(asks);
    expect(ai!.requests).toHaveLength(1);
    expect(results.every((r) => r.innings === 1)).toBe(true);
  });

  it('after a failure, waits out the cooldown before trying again', async () => {
    const { service, ai, tick } = setup();
    ai!.reply = () => Promise.reject(new RateLimitedError(30_000));
    const error = await service.get('demo', 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SummaryUnavailableError);
    expect((error as SummaryUnavailableError).retryAfterS).toBe(RETRY_COOLDOWN_MS / 1000);

    tick(10_000);
    await expect(service.get('demo', 1)).rejects.toMatchObject({ retryAfterS: 50 });
    expect(ai!.requests).toHaveLength(1);

    tick(RETRY_COOLDOWN_MS);
    ai!.reply = async () => GOOD;
    await expect(service.get('demo', 1)).resolves.toMatchObject({ innings: 1 });
    expect(ai!.requests).toHaveLength(2);
  });

  it('throws away a reply with a number not in the facts', async () => {
    const { service, ai, repo } = setup();
    ai!.reply = async () => GOOD.replace(`made ${facts.score}`, 'made 999/9');
    expect(await service.attempt('m1', 1)).toBeNull();
    expect(repo.rows.size).toBe(0);
  });

  it('serves a stored summary without a model call', async () => {
    const { service, repo, ai } = setup();
    await repo.insertOnce({ matchId: 'm1', inningsNumber: 2, summary: 'Stored.', highlights: ['a', 'b', 'c'] });
    await expect(service.get('demo', 2)).resolves.toMatchObject({ summary: 'Stored.' });
    expect(ai!.requests).toHaveLength(0);
  });

  it('is 404 for an innings still in play', async () => {
    const { service } = setup(testView(30));
    await expect(service.get('demo', 1)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.get('demo', 2)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('says it is unavailable, with no retry time, when switched off', async () => {
    delete process.env['SUMMARY_ENABLED'];
    const { service, ai } = setup();
    await expect(service.get('demo', 1)).rejects.toMatchObject({ retryAfterS: null });
    expect(ai!.requests).toHaveLength(0);
  });
});
