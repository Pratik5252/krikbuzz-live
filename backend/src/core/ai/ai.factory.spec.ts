import { describe, expect, it } from 'vitest';
import { DEFAULT_AI_MODELS, createAi } from './ai.factory.js';
import { parseModels } from './ai.types.js';

const quiet = { log: () => undefined } as never;

describe('createAi', () => {
  it('returns null without a key, so the app runs without AI', () => {
    expect(createAi({}, quiet)).toBeNull();
    expect(createAi({ GEMINI_API_KEY: '' }, quiet)).toBeNull();
  });

  it('uses AI_MODELS in order when set, otherwise the default list', () => {
    expect(createAi({ GEMINI_API_KEY: 'k' }, quiet)?.models).toEqual(
      DEFAULT_AI_MODELS,
    );
    expect(
      createAi(
        {
          GEMINI_API_KEY: 'k',
          AI_MODELS: 'gemini-3.1-flash-lite, gemma-4-26b-a4b-it',
        },
        quiet,
      )?.models,
    ).toEqual(['gemini-3.1-flash-lite', 'gemma-4-26b-a4b-it']);
  });

  it('runs with only a Groq key, for features that list Groq models', () => {
    const ai = createAi({ GROQ_API_KEY: 'k' }, quiet);
    expect(ai?.provider).toBe('groq');
    expect(ai?.supports('groq:openai/gpt-oss-120b')).toBe(true);
    expect(ai?.supports('gemini-3.5-flash-lite')).toBe(false);
  });
});

describe('parseModels', () => {
  it('splits on commas and drops blanks', () => {
    expect(parseModels(' a, b ,,c ')).toEqual(['a', 'b', 'c']);
    expect(parseModels(undefined)).toEqual([]);
    expect(parseModels('')).toEqual([]);
  });
});
