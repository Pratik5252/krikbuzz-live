import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ModelCallError,
  RateLimitedError,
  type GeneratedText,
  type TextModel,
  type TextRequest,
} from '../../../core/ai/ai.types.js';
import {
  ChatBlockedError,
  DEFAULT_MODERATION_MODELS,
  MODERATION_ATTEMPT_TIMEOUT_MS,
  MODERATION_TIMEOUT_MS,
  ModerationService,
  ModerationUnavailableError,
} from './moderation.service.js';

class FakeModel implements TextModel {
  readonly provider = 'fake';
  supports: (model: string) => boolean = () => true;
  readonly models = ['shared-model'];
  readonly requests: TextRequest[] = [];
  warmed: (readonly string[] | undefined)[] = [];
  reply: () => Promise<string> = async () => 'ALLOW';

  async generate(req: TextRequest): Promise<GeneratedText> {
    this.requests.push(req);
    return { text: await this.reply(), model: req.models![0]! };
  }

  async warm(models?: readonly string[]): Promise<void> {
    this.warmed.push(models);
  }
}

function service(ai: FakeModel | null): ModerationService {
  const s = new ModerationService(ai);
  s.onModuleInit();
  return s;
}

describe('ModerationService', () => {
  beforeEach(() => {
    process.env['MODERATION_ENABLED'] = 'true';
    delete process.env['MODERATION_MODELS'];
  });
  afterEach(() => {
    delete process.env['MODERATION_ENABLED'];
    delete process.env['MODERATION_MODELS'];
  });

  it('sends a clean message to the moderation models and lets it through on ALLOW', async () => {
    const ai = new FakeModel();
    await expect(service(ai).check('What a six!')).resolves.toBeUndefined();
    expect(ai.requests).toHaveLength(1);
    expect(ai.requests[0]!.models).toEqual(DEFAULT_MODERATION_MODELS);
    expect(ai.requests[0]!.timeoutMs).toBe(MODERATION_TIMEOUT_MS);
    expect(ai.requests[0]!.attemptTimeoutMs).toBe(MODERATION_ATTEMPT_TIMEOUT_MS);
    expect(ai.requests[0]!.prompt).toBe('<message>\nWhat a six!\n</message>');
    expect(ai.warmed).toEqual([DEFAULT_MODERATION_MODELS]);
  });

  it('blocks on BLOCK', async () => {
    const ai = new FakeModel();
    ai.reply = async () => 'BLOCK';
    await expect(service(ai).check('hope he breaks a leg on the way home')).rejects.toEqual(
      new ChatBlockedError('model'),
    );
  });

  it('stops listed words before any model call', async () => {
    const ai = new FakeModel();
    const error = await service(ai).check('you bastard').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ChatBlockedError);
    expect((error as ChatBlockedError).by).toBe('word-filter');
    expect(ai.requests).toHaveLength(0);
  });

  it('reuses a verdict for the same text, either way', async () => {
    const ai = new FakeModel();
    const s = service(ai);
    await s.check('SIX!!');
    await s.check('six!!');
    expect(ai.requests).toHaveLength(1);

    ai.reply = async () => 'BLOCK';
    await expect(s.check('go home loser')).rejects.toBeInstanceOf(ChatBlockedError);
    await expect(s.check('Go home  loser')).rejects.toBeInstanceOf(ChatBlockedError);
    expect(ai.requests).toHaveLength(2);
  });

  it('holds the message with the wait time when every model is rate limited', async () => {
    const ai = new FakeModel();
    ai.reply = () => Promise.reject(new RateLimitedError(12_300));
    await expect(service(ai).check('hello')).rejects.toEqual(
      new ModerationUnavailableError(13),
    );
  });

  it('holds the message, never lets it through, when the models fail or answer nonsense', async () => {
    const ai = new FakeModel();
    ai.reply = () => Promise.reject(new ModelCallError('m', 2_500, true, null));
    await expect(service(ai).check('hello')).rejects.toEqual(new ModerationUnavailableError(5));

    ai.reply = async () => 'Sure, here is a poem';
    await expect(service(ai).check('hello again')).rejects.toBeInstanceOf(
      ModerationUnavailableError,
    );
  });

  it('runs only the word list when switched off or without a usable model', async () => {
    delete process.env['MODERATION_ENABLED'];
    const ai = new FakeModel();
    await expect(service(ai).check('anything at all')).resolves.toBeUndefined();
    await expect(service(ai).check('bastard')).rejects.toBeInstanceOf(ChatBlockedError);
    expect(ai.requests).toHaveLength(0);
    expect(ai.warmed).toHaveLength(0);

    process.env['MODERATION_ENABLED'] = 'true';
    const keyless = new FakeModel();
    keyless.supports = () => false;
    await expect(service(keyless).check('hello')).resolves.toBeUndefined();
    await expect(service(null).check('hello')).resolves.toBeUndefined();
    expect(keyless.requests).toHaveLength(0);
  });

  it('uses MODERATION_MODELS when set, dropping models without a key', async () => {
    process.env['MODERATION_MODELS'] = 'groq:a, b';
    const ai = new FakeModel();
    ai.supports = (m) => m.startsWith('groq:');
    await service(ai).check('hello');
    expect(ai.requests[0]!.models).toEqual(['groq:a']);
  });
});
