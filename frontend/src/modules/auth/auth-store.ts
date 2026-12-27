import { useSyncExternalStore } from 'react'
import { ApiError, apiRequest } from '@/lib/api'

/**
 * Who is signed in, kept in memory only. The access token never touches
 * localStorage or a readable cookie; a reload gets a new one from the httpOnly
 * refresh cookie through `restoreSession()`.
 */

export type Role = 'fan' | 'admin'

export interface User {
  id: string
  name: string
  email: string
  role: Role
}

export type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signed-out'; user: null }
  | { status: 'signed-in'; user: User }

interface TokenResponse {
  token: string
  expiresIn: number
}

interface SignInResponse extends TokenResponse {
  user: User
}

let accessToken: string | null = null
/** When the access token stops working (epoch ms); 0 when there is none. */
let accessTokenExpiresAt = 0
let state: AuthState = { status: 'loading', user: null }
const listeners = new Set<() => void>()

function setState(next: AuthState): void {
  state = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The current auth state; re-renders when it changes. */
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, () => state)
}

/** For code outside React, e.g. the auth sheet deciding whether to open. */
export function getAuthState(): AuthState {
  return state
}

/** The Bearer token for API calls, or null when signed out. */
export function getAccessToken(): string | null {
  return accessToken
}

/** Keeps the token and when it expires (`expiresIn` is in seconds). */
function setToken(response: TokenResponse): void {
  accessToken = response.token
  accessTokenExpiresAt = Date.now() + response.expiresIn * 1000
}

/**
 * An access token valid for at least `minValidMs` more, refreshing it first
 * if needed, with its expiry; null when signed out or the refresh fails.
 * For the live socket, which hands the server a token that must stay valid.
 */
export async function getFreshAccessToken(minValidMs = 60_000): Promise<{ token: string; expiresAt: number } | null> {
  if (state.status !== 'signed-in') return null
  if (!accessToken || accessTokenExpiresAt - Date.now() < minValidMs) {
    try {
      await refreshAccessToken()
    } catch {
      return null
    }
  }
  return accessToken ? { token: accessToken, expiresAt: accessTokenExpiresAt } : null
}

function signedIn(response: SignInResponse): User {
  setToken(response)
  setState({ status: 'signed-in', user: response.user })
  return response.user
}

let restoring: Promise<void> | null = null

/**
 * Swaps the refresh cookie for an access token on page load. Runs once per page:
 * two concurrent refreshes with the same cookie would look like token reuse to
 * the server, which revokes the whole sign-in.
 */
export function restoreSession(): Promise<void> {
  restoring ??= (async () => {
    try {
      const refreshed = await apiRequest<TokenResponse>('/api/auth/refresh', { method: 'POST' })
      setToken(refreshed)
      const token = refreshed.token
      const user = await apiRequest<User>('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      })
      setState({ status: 'signed-in', user })
    } catch {
      // No cookie, or it expired: the normal signed-out case.
      accessToken = null
      setState({ status: 'signed-out', user: null })
    }
  })()
  return restoring
}

let refreshing: Promise<string> | null = null

/**
 * A new access token from the refresh cookie. Concurrent callers share one
 * request: two refreshes with one cookie would look like token reuse and
 * revoke the sign-in.
 */
function refreshAccessToken(): Promise<string> {
  refreshing ??= apiRequest<TokenResponse>('/api/auth/refresh', { method: 'POST' })
    .then((refreshed) => {
      setToken(refreshed)
      return refreshed.token
    })
    .catch((error: unknown) => {
      accessToken = null
      setState({ status: 'signed-out', user: null })
      throw error
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

/**
 * Calls the API as the signed-in user. The access token lives 15 minutes, so
 * a 401 gets one refresh and one retry before it counts as signed out.
 */
export async function authRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = (token: string | null) =>
    apiRequest<T>(path, { ...init, headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
  try {
    return await send(accessToken)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    return send(await refreshAccessToken())
  }
}

export async function logIn(email: string, password: string): Promise<User> {
  const response = await apiRequest<SignInResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  return signedIn(response)
}

export async function signUp(name: string, email: string, password: string): Promise<User> {
  const response = await apiRequest<SignInResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  })
  return signedIn(response)
}

/** Revokes this device's refresh token. Signs out locally even if the call fails. */
export async function logOut(): Promise<void> {
  try {
    await apiRequest<void>('/api/auth/logout', { method: 'POST' })
  } finally {
    accessToken = null
    setState({ status: 'signed-out', user: null })
  }
}
