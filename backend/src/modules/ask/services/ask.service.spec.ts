import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ModelCallError,
  RateLimitedError,
  type GeneratedText,
  type TextModel,
  type TextRequest,
} from '../../../core/ai/ai.types.js';
import type { MatchesService } from '../../matches/services/matches.service.js';
import { REFUSAL } from '../utils/prompt.js';
import { testView } from '../../matches/utils/test-view.js';
import {
  ASK_ATTEMPT_TIMEOUT_MS,
  ASK_TIMEOUT_MS,
  AskService,
  AskUnavailableError,
  DEFAULT_ASK_MODELS,
} from './ask.service.js';

const view = testView();
const first = view.state.innings[0]!;

class FakeModel implements TextModel {
  readonly provider = 'fake';
  supports: (model: string) => boolean = () => true;
  readonly models = ['shared-model'];
  readonly requests: TextRequest[] = [];
  warmed: (readonly string[] | undefined)[] = [];
  answer: () => Promise<string> = async () =>
    `They made ${first.runs} for ${first.wickets}.`;

  async generate(req: TextRequest): Promise<GeneratedText> {
    this.requests.push(req);
    return { text: await this.answer(), model: req.models![0]! };
  }

  async warm(models?: readonly string[]): Promise<void> {
    this.warmed.push(models);
  }
}

const matches = {
  view: vi.fn(async () => view),
} as unknown as MatchesService;

function service(ai: FakeModel | null): AskService {
  const s = new AskService(matches, ai);
  s.onModuleInit();
  return s;
}

describe('AskService', () => {
  beforeEach(() => {
    process.env['ASK_ENABLED'] = 'true';
    delete process.env['ASK_MODELS'];
  });
  afterEach(() => {
    delete process.env['ASK_ENABLED'];
    delete process.env['ASK_MODELS'];
  });

  it('answers from the scorecard with the ask models, never the shared ones', async () => {
    const ai = new FakeModel();
    const answer = await service(ai).ask(
      'demo',
      'What was the first innings score?',
    );
    expect(answer).toBe(`They made ${first.runs} for ${first.wickets}.`);
    expect(ai.requests[0]!.models).toEqual(DEFAULT_ASK_MODELS);
    expect(ai.requests[0]!.timeoutMs).toBe(ASK_TIMEOUT_MS);
    expect(ai.requests[0]!.attemptTimeoutMs).toBe(ASK_ATTEMPT_TIMEOUT_MS);
    expect(ai.requests[0]!.prompt).toContain('<scorecard>');
    expect(ai.requests[0]!.prompt).toContain(
      '<question>\nWhat was the first innings score?\n</question>',
    );
    expect(ai.warmed).toEqual([DEFAULT_ASK_MODELS]);
  });

  it('uses ASK_MODELS when set', async () => {
    process.env['ASK_MODELS'] = 'model-x, model-y';
    const ai = new FakeModel();
    await service(ai).ask('demo', 'Score?');
    expect(ai.requests[0]!.models).toEqual(['model-x', 'model-y']);
  });

  it('keeps only models whose provider has a key, and is off when none has', async () => {
    const ai = new FakeModel();
    ai.supports = (m: string) => !m.startsWith('groq:');
    await service(ai).ask('demo', 'Score?');
    expect(ai.requests[0]!.models).toEqual(['gemma-4-31b-it']);
    ai.supports = () => false;
    await expect(service(ai).ask('demo', 'Score?')).rejects.toMatchObject({
      retryAfterS: null,
    });
  });

  it('refuses an answer with an invented number', async () => {
    const ai = new FakeModel();
    ai.answer = async () => 'They made 987 runs.';
    expect(await service(ai).ask('demo', 'Score?')).toBe(REFUSAL);
  });

  it('asks once for the same question until the next ball', async () => {
    const ai = new FakeModel();
    const s = service(ai);
    await s.ask('demo', 'Who won?');
    await s.ask('demo', '  who WON  ');
    expect(ai.requests).toHaveLength(1);
  });

  it('is unavailable, with no wait, when switched off or without a model', async () => {
    process.env['ASK_ENABLED'] = 'false';
    await expect(
      service(new FakeModel()).ask('demo', 'Score?'),
    ).rejects.toEqual(new AskUnavailableError(null));
    process.env['ASK_ENABLED'] = 'true';
    await expect(service(null).ask('demo', 'Score?')).rejects.toMatchObject({
      retryAfterS: null,
    });
  });

  it('says when to retry after every model is rate limited', async () => {
    const ai = new FakeModel();
    ai.answer = () => Promise.reject(new RateLimitedError(29_200));
    await expect(service(ai).ask('demo', 'Score?')).rejects.toMatchObject({
      retryAfterS: 30,
    });
  });

  it('asks to retry shortly after a timeout or other failure', async () => {
    const ai = new FakeModel();
    ai.answer = () =>
      Promise.reject(
        new ModelCallError('gemma', 12_000, true, new Error('aborted')),
      );
    await expect(service(ai).ask('demo', 'Score?')).rejects.toMatchObject({
      retryAfterS: 5,
    });
  });
});
