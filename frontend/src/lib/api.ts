/**
 * Thin fetch wrapper. Every failure becomes an `ApiError` with the HTTP status,
 * so screens can pick their copy by status instead of parsing messages.
 */

/**
 * The backend's origin for calls that do not need the refresh cookie, such as
 * match reads. Empty in development, where Vite proxies `/api`. Auth calls
 * always use relative paths: in production they go through the Vercel rewrite.
 */
export const API_URL: string = import.meta.env.VITE_API_URL ?? ''

/** A failed request. `status` 0 means the server was never reached. */
export class ApiError extends Error {
  readonly status: number
  /** Each problem when there are several, e.g. the field messages of a 400: "email must be an email". */
  readonly details: string[]
  /** Seconds from the `Retry-After` header of a 429 or 503; null when there is none. */
  readonly retryAfterS: number | null

  constructor(status: number, message: string, details: string[] = [], retryAfterS: number | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
    this.retryAfterS = retryAfterS
  }
}

/** Calls the backend and returns the parsed JSON body, or `undefined` for 204. */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin', // the refresh cookie rides only on /api/auth
      headers: { 'Content-Type': 'application/json', ...init.headers },
    })
  } catch {
    throw new ApiError(0, 'Network error')
  }

  if (response.status === 204) return undefined as T

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    // Every error is { statusCode, error, message, details?, ... }: one sentence, plus each problem in `details`.
    const { message, details } = (body ?? {}) as { message?: unknown; details?: unknown }
    const retryAfter = Number(response.headers.get('Retry-After'))
    throw new ApiError(
      response.status,
      typeof message === 'string' ? message : `Request failed with ${response.status}`,
      Array.isArray(details) ? details.filter((d): d is string => typeof d === 'string') : [],
      Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null,
    )
  }
  return body as T
}
