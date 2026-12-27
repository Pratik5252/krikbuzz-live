import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  ModelCallError,
  RateLimitedError,
  type AiLogger,
  type GeneratedText,
  type TextModel,
  type TextRequest,
} from './ai.types.js';

/** How long a model is skipped after a 429 (its quota is per minute). */
const RATE_LIMIT_PAUSE_MS = 60_000;
/** How long a model is skipped after a 503 ("high demand"); these spikes pass quickly. */
const UNAVAILABLE_PAUSE_MS = 30_000;
/** A warm-up call may take longer than a real one: a cold start is what it absorbs. */
const WARM_TIMEOUT_MS = 10_000;

const SILENT: AiLogger = { log: () => undefined, warn: () => undefined };

/** How long to skip a model after this error, or null when the error is not about capacity. */
function pauseFor(error: unknown): number | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 429) return RATE_LIMIT_PAUSE_MS;
  if (error.status === 503) return UNAVAILABLE_PAUSE_MS;
  return null;
}

/** True for the error `AbortSignal.timeout()` raises when the call runs out of time. */
function isTimeout(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'TimeoutError' ||
      error.name === 'AbortError' ||
      /aborted/i.test(error.message))
  );
}

/**
 * Gemini 3 models think before answering unless told not to, which adds
 * latency and spends output tokens. Short lines need no thinking. Other
 * models (Gemma) take no thinking setting.
 */
function thinkingFor(model: string) {
  return model.startsWith('gemini-3')
    ? { thinkingLevel: ThinkingLevel.MINIMAL }
    : undefined;
}

/**
 * Google's models through `@google/genai`, tried in order. Each model has its
 * own free-tier quota, so a 429 or 503 pauses only that model and the next one
 * answers. The SDK's own retries are off: a retried answer can arrive too
 * late to use, and a paused model must stop receiving requests.
 */
export class GeminiTextModel implements TextModel {
  readonly provider = 'gemini';
  private readonly client: GoogleGenAI;
  private readonly pausedUntil = new Map<string, number>();

  constructor(
    apiKey: string,
    readonly models: readonly string[],
    private readonly logger: AiLogger = SILENT,
    private readonly now: () => number = Date.now,
  ) {
    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: { retryOptions: { attempts: 1 } },
    });
  }

  async generate(request: TextRequest): Promise<GeneratedText> {
    const chain = request.models?.length ? request.models : this.models;
    const deadline = this.now() + request.timeoutMs;
    let freeAt = Infinity;
    for (const model of chain) {
      const until = this.pausedUntil.get(model) ?? 0;
      if (until > this.now()) {
        freeAt = Math.min(freeAt, until);
        continue;
      }
      const left = deadline - this.now();
      if (left <= 0) break;
      const startedAt = this.now();
      try {
        return { text: await this.send(model, request, left), model };
      } catch (error) {
        const pause = pauseFor(error);
        if (pause === null) {
          throw new ModelCallError(
            model,
            this.now() - startedAt,
            isTimeout(error),
            error,
          );
        }
        this.pause(model, pause, error);
        freeAt = Math.min(freeAt, this.now() + pause);
      }
    }
    if (freeAt === Infinity) throw new Error('No model answered in time');
    throw new RateLimitedError(Math.max(1000, freeAt - this.now()));
  }

  async warm(models: readonly string[] = this.models): Promise<void> {
    await Promise.all(
      models.map(async (model) => {
        const startedAt = this.now();
        try {
          await this.send(
            model,
            {
              system: 'Reply with the word OK.',
              prompt: 'OK',
              maxOutputTokens: 8,
              timeoutMs: WARM_TIMEOUT_MS,
            },
            WARM_TIMEOUT_MS,
          );
          this.logger.log(`Warmed ${model} in ${this.now() - startedAt} ms`);
        } catch (error) {
          const pause = pauseFor(error);
          if (pause !== null) this.pause(model, pause, error);
          else
            this.logger.warn(
              `Warming ${model} failed after ${this.now() - startedAt} ms: ${(error as Error).message}`,
            );
        }
      }),
    );
  }

  /** Skips `model` for `ms`, and says so: a switch to the next model is otherwise invisible. */
  private pause(model: string, ms: number, error: unknown): void {
    this.pausedUntil.set(model, this.now() + ms);
    const status = error instanceof ApiError ? error.status : '?';
    this.logger.warn(
      `${model} answered ${status}; skipping it for ${ms / 1000} s`,
    );
  }

  /** One call to one model; rejects on any error, an abort after `timeoutMs` included. */
  protected async send(
    model: string,
    request: TextRequest,
    timeoutMs: number,
  ): Promise<string> {
    const response = await this.client.models.generateContent({
      model,
      contents: request.prompt,
      config: {
        systemInstruction: request.system,
        maxOutputTokens: request.maxOutputTokens,
        thinkingConfig: thinkingFor(model),
        abortSignal: AbortSignal.timeout(timeoutMs),
      },
    });
    return response.text ?? '';
  }
}
