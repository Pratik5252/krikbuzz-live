import { describe, expect, it } from 'vitest';
import { GroqHttpError, isGroqModel, sendGroq } from './groq.js';

const request = {
  system: 'rules',
  prompt: 'question',
  maxOutputTokens: 100,
  timeoutMs: 1000,
};

describe('sendGroq', () => {
  it('sends a chat completion without the prefix, low reasoning for gpt-oss', async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'answer' } }] }),
      );
    }) as unknown as typeof fetch;
    await expect(
      sendGroq('key', 'groq:openai/gpt-oss-120b', request, 1000, fetchFn),
    ).resolves.toBe('answer');
    const { url, init } = sent!;
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer key',
    );
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: 'rules' },
        { role: 'user', content: 'question' },
      ],
      max_completion_tokens: 100,
      reasoning_effort: 'low',
    });
  });

  it('throws GroqHttpError with the Retry-After wait on a 429', async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ error: { message: 'rate limit' } }), {
        status: 429,
        headers: { 'retry-after': '12' },
      })) as unknown as typeof fetch;
    const error = await sendGroq('k', 'groq:m', request, 1000, fetchFn).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(GroqHttpError);
    expect(error).toMatchObject({ status: 429, retryAfterMs: 12_000 });
  });

  it('recognises Groq model names by their prefix', () => {
    expect(isGroqModel('groq:openai/gpt-oss-20b')).toBe(true);
    expect(isGroqModel('gemma-4-31b-it')).toBe(false);
  });
});
