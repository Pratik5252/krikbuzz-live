import { ApiError } from '@google/genai';
import { describe, expect, it } from 'vitest';
import {
  ModelCallError,
  RateLimitedError,
  type TextRequest,
} from './ai.types.js';
import { GeminiTextModel } from './gemini.model.js';

type Reply = string | Error;

/** The real fallback logic, with the network call replaced by scripted replies per model. */
class ScriptedModel extends GeminiTextModel {
  readonly calls: string[] = [];
  clock = 0;

  constructor(
    models: string[],
    private readonly replies: Record<string, Reply[]>,
  ) {
    super('test-key', models, undefined, () => this.clock);
  }

  protected override send(model: string): Promise<string> {
    this.calls.push(model);
    const reply = this.replies[model]?.shift() ?? 'ok';
    return reply instanceof Error
      ? Promise.reject(reply)
      : Promise.resolve(reply);
  }
}

const request: TextRequest = {
  system: 's',
  prompt: 'p',
  maxOutputTokens: 10,
  timeoutMs: 3000,
};
const status = (code: number) =>
  new ApiError({ message: `status ${code}`, status: code });

describe('GeminiTextModel fallback', () => {
  it('answers from the first model when it works', async () => {
    const ai = new ScriptedModel(['a', 'b'], { a: ['line a'] });
    await expect(ai.generate(request)).resolves.toEqual({
      text: 'line a',
      model: 'a',
    });
    expect(ai.calls).toEqual(['a']);
  });

  it('moves to the next model on a 429 or a 503, and skips the paused one next time', async () => {
    const ai = new ScriptedModel(['a', 'b', 'c'], {
      a: [status(429)],
      b: [status(503)],
      c: ['line c', 'again c'],
    });
    await expect(ai.generate(request)).resolves.toEqual({
      text: 'line c',
      model: 'c',
    });
    await expect(ai.generate(request)).resolves.toMatchObject({
      text: 'again c',
    });
    expect(ai.calls).toEqual(['a', 'b', 'c', 'c']);
  });

  it('tries a paused model again once its pause is over', async () => {
    const ai = new ScriptedModel(['a', 'b'], { a: [status(503), 'back'] });
    await ai.generate(request);
    ai.clock += 30_000;
    await expect(ai.generate(request)).resolves.toMatchObject({
      text: 'back',
      model: 'a',
    });
  });

  it('rejects with RateLimitedError, carrying the shortest wait, when every model is paused', async () => {
    const ai = new ScriptedModel(['a', 'b'], {
      a: [status(429)],
      b: [status(503)],
    });
    const error = await ai.generate(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).retryAfterMs).toBe(30_000);
    // Both are paused now: no request goes out at all.
    await expect(ai.generate(request)).rejects.toBeInstanceOf(RateLimitedError);
    expect(ai.calls).toEqual(['a', 'b']);
  });

  it('does not fall back on other errors, such as a timeout or a bad request', async () => {
    const ai = new ScriptedModel(['a', 'b'], {
      a: [new Error('This operation was aborted')],
    });
    const error = await ai.generate(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelCallError);
    expect(error).toMatchObject({ model: 'a', timedOut: true });
    expect(ai.calls).toEqual(['a']);
  });

  it('uses the models the request names, in that order', async () => {
    const ai = new ScriptedModel(['a', 'b'], {});
    await ai.generate({ ...request, models: ['b'] });
    expect(ai.calls).toEqual(['b']);
  });
});
