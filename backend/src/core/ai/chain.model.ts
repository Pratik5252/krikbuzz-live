import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  ModelCallError,
  RateLimitedError,
  type AiLogger,
  type GeneratedText,
  type TextModel,
  type TextRequest,
} from './ai.types.js';
import { GroqHttpError, isGroqModel, sendGroq } from './groq.js';

/** How long a model is skipped after a 429 (its quota is per minute). */
const RATE_LIMIT_PAUSE_MS = 60_000;
/** How long a model is skipped after a 503 ("high demand"); these spikes pass quickly. */
const UNAVAILABLE_PAUSE_MS = 30_000;
/** A warm-up call may take longer than a real one: a cold start is what it absorbs. */
const WARM_TIMEOUT_MS = 10_000;

const SILENT: AiLogger = { log: () => undefined, warn: () => undefined };

/** Provider keys; a model whose provider has no key is never called. */
export interface ProviderKeys {
  gemini?: string;
  groq?: string;
}

/** The HTTP status of a provider error, or null for any other error. */
function statusOf(error: unknown): number | null {
  if (error instanceof ApiError || error instanceof GroqHttpError)
    return error.status;
  return null;
}

/** How long to skip a model after this error, or null when the error is not about capacity. */
function pauseFor(error: unknown): number | null {
  const status = statusOf(error);
  if (status === 429) {
    // Groq says how long its window has left; Google does not.
    const told = error instanceof GroqHttpError ? error.retryAfterMs : null;
    return told !== null
      ? Math.min(RATE_LIMIT_PAUSE_MS, Math.max(1000, told))
      : RATE_LIMIT_PAUSE_MS;
  }
  if (status === 503) return UNAVAILABLE_PAUSE_MS;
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
 * A list of models tried in order, across providers: Google's through
 * `@google/genai`, and Groq's for names starting `groq:`. Each model has its
 * own quota, so a 429 or 503 pauses only that model and the next one
 * answers. The SDK's own retries are off: a retried answer can arrive too
 * late to use, and a paused model must stop receiving requests.
 */
export class ChainTextModel implements TextModel {
  readonly provider: string;
  private readonly gemini: GoogleGenAI | null;
  private readonly groqKey: string | null;
  private readonly pausedUntil = new Map<string, number>();

  constructor(
    keys: ProviderKeys,
    readonly models: readonly string[],
    private readonly logger: AiLogger = SILENT,
    private readonly now: () => number = Date.now,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.gemini = keys.gemini
      ? new GoogleGenAI({
          apiKey: keys.gemini,
          httpOptions: { retryOptions: { attempts: 1 } },
        })
      : null;
    this.groqKey = keys.groq ?? null;
    this.provider =
      [this.gemini && 'gemini', this.groqKey && 'groq']
        .filter(Boolean)
        .join(', ') || 'none';
  }

  supports(model: string): boolean {
    return isGroqModel(model) ? this.groqKey !== null : this.gemini !== null;
  }

  async generate(request: TextRequest): Promise<GeneratedText> {
    const chain = (
      request.models?.length ? request.models : this.models
    ).filter((m) => this.supports(m));
    const deadline = this.now() + request.timeoutMs;
    const moveOn = request.attemptTimeoutMs !== undefined;
    let freeAt = Infinity;
    let failure: ModelCallError | null = null;
    for (const model of chain) {
      const until = this.pausedUntil.get(model) ?? 0;
      if (until > this.now()) {
        freeAt = Math.min(freeAt, until);
        continue;
      }
      const left = deadline - this.now();
      if (left <= 0) break;
      const budget = moveOn ? Math.min(left, request.attemptTimeoutMs!) : left;
      const startedAt = this.now();
      try {
        return { text: await this.send(model, request, budget), model };
      } catch (error) {
        const pause = pauseFor(error);
        if (pause !== null) {
          this.pause(model, pause, error);
          freeAt = Math.min(freeAt, this.now() + pause);
          continue;
        }
        failure = new ModelCallError(
          model,
          this.now() - startedAt,
          isTimeout(error),
          error,
        );
        if (!moveOn) throw failure;
        this.logger.warn(`${failure.message}; trying the next model`);
      }
    }
    if (failure) throw failure;
    if (freeAt === Infinity) throw new Error('No model answered in time');
    throw new RateLimitedError(Math.max(1000, freeAt - this.now()));
  }

  async warm(models: readonly string[] = this.models): Promise<void> {
    await Promise.all(
      models
        .filter((m) => this.supports(m))
        .map(async (model) => {
          const startedAt = this.now();
          try {
            await this.send(
              model,
              {
                system: 'Reply with the word OK.',
                prompt: 'OK',
                maxOutputTokens: 16,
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
    this.logger.warn(
      `${model} answered ${statusOf(error) ?? '?'}; skipping it for ${Math.round(ms / 1000)} s`,
    );
  }

  /** One call to one model; rejects on any error, an abort after `timeoutMs` included. */
  protected async send(
    model: string,
    request: TextRequest,
    timeoutMs: number,
  ): Promise<string> {
    if (isGroqModel(model))
      return sendGroq(this.groqKey!, model, request, timeoutMs, this.fetchFn);
    const response = await this.gemini!.models.generateContent({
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
