import type { CookieOptions, Response } from 'express';

/** Name of the httpOnly cookie that holds the refresh token (D28). */
export const REFRESH_COOKIE = 'refresh_token';

/** Matches `refreshToken.ttl` in AuthModule. */
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * httpOnly: page scripts can't read it, so XSS can't steal it.
 * SameSite=Strict: browsers never send it from another site, which blocks CSRF.
 * Path=/api/auth: sent only to the auth routes, not with every API call.
 * The browser sees it as first-party because Vercel rewrites /api/auth/* (D28).
 */
const baseOptions: CookieOptions = {
  httpOnly: true,
  secure: process.env['NODE_ENV'] === 'production',
  sameSite: 'strict',
  path: '/api/auth',
};

/** Sets or rotates the refresh cookie. */
export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, { ...baseOptions, maxAge: REFRESH_TTL_MS });
}

/** Deletes the refresh cookie. The options must match the ones it was set with. */
export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, baseOptions);
}
