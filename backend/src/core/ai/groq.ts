/**
 * Groq's chat API (OpenAI-compatible) over plain `fetch`, for models listed
 * as `groq:<model>`, e.g. `groq:openai/gpt-oss-120b`.
 */
import type { TextRequest } from './ai.types.js';

/** The prefix that sends a model to Groq instead of Google. */
export const GROQ_PREFIX = 'groq:';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

/** True for a model name that goes to Groq. */
export function isGroqModel(model: string): boolean {
  return model.startsWith(GROQ_PREFIX);
}

/** A non-2xx answer from Groq, with its status and any `Retry-After` wait. */
export class GroqHttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs: number | null,
    message: string,
  ) {
    super(`Groq answered ${status}: ${message}`);
  }
}

interface ChatResponse {
  choices?: { message?: { content?: string | null } }[];
  error?: { message?: string };
}

/**
 * One chat completion. gpt-oss models reason before answering; `low` keeps
 * that short, and the reasoning comes back apart from the answer.
 */
export async function sendGroq(
  apiKey: string,
  model: string,
  request: TextRequest,
  timeoutMs: number,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const name = model.slice(GROQ_PREFIX.length);
  const response = await fetchFn(GROQ_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: name,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.prompt },
      ],
      max_completion_tokens: request.maxOutputTokens,
      ...(name.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await response.json().catch(() => ({}))) as ChatResponse;
  if (!response.ok) {
    const seconds = Number(response.headers.get('retry-after'));
    throw new GroqHttpError(
      response.status,
      Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
      body.error?.message ?? response.statusText,
    );
  }
  return body.choices?.[0]?.message?.content ?? '';
}
