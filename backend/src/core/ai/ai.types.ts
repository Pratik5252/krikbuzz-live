/** Injection token for the shared text model; null when no provider key is set. */
export const AI = Symbol('AI');

/** One request for a short piece of text. */
export interface TextRequest {
  /** Fixed instructions, the same on every call of a feature. */
  system: string;
  /** The per-call input, e.g. facts as JSON. */
  prompt: string;
  maxOutputTokens: number;
  /** The whole call, fallbacks included, is abandoned after this long and rejects. */
  timeoutMs: number;
  /** Models to try in order for this call; the client's own list when omitted. */
  models?: readonly string[];
  /**
   * Set when an answer matters more than speed: each model gets at most this
   * long, and a timeout or other failure moves on to the next model instead
   * of rejecting, while `timeoutMs` still bounds the whole call.
   */
  attemptTimeoutMs?: number;
}

/**
 * A text model behind one small interface, so features do not depend on a
 * provider and the provider can change by env. A model that is rate limited
 * or overloaded is skipped for a while and the next one in the list is
 * tried; any other failure rejects at once and is never retried: each
 * feature decides what a failure means for it.
 */
export interface TextModel {
  readonly provider: string;
  /** Models tried in order when a request names none. */
  readonly models: readonly string[];
  /** True when the model's provider has a key, so the model can be called. */
  supports(model: string): boolean;
  /**
   * Resolves to the raw text, unchecked, and the model that wrote it. Rejects
   * with `RateLimitedError` when every model is paused, and with
   * `ModelCallError` when the model tried fails in another way.
   */
  generate(request: TextRequest): Promise<GeneratedText>;
  /**
   * Sends each model one tiny request, so the first real calls do not pay a
   * cold start. Costs one request per model; never rejects.
   */
  warm(models?: readonly string[]): Promise<void>;
}

/** Where the client reports model pauses and warm-up results. */
export interface AiLogger {
  log(message: string): void;
  warn(message: string): void;
}

/** A model's answer and which model in the list gave it. */
export interface GeneratedText {
  text: string;
  model: string;
}

/** What `@Inject(AI)` gives: a model, or null when AI is not configured. */
export type AiClient = TextModel | null;

/** Every model in the list is rate limited or overloaded; the first frees up after `retryAfterMs`. */
export class RateLimitedError extends Error {
  constructor(readonly retryAfterMs: number) {
    super(`Rate limited for ${retryAfterMs} ms`);
  }
}

/** A call to one model failed for a reason other than capacity: a timeout, a bad request, a network error. */
export class ModelCallError extends Error {
  constructor(
    readonly model: string,
    readonly elapsedMs: number,
    readonly timedOut: boolean,
    cause: unknown,
  ) {
    super(
      timedOut
        ? `${model} timed out after ${elapsedMs} ms`
        : `${model} failed after ${elapsedMs} ms: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }
}

/** A comma-separated model list from env, e.g. "a, b,c" → ["a", "b", "c"]; empty when unset. */
export function parseModels(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
}
