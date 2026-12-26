import { useSyncExternalStore } from 'react'
import { apiRequest } from '@/lib/api'

/**
 * Who is signed in, kept in memory only (D35). The access token never touches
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

function signedIn(response: SignInResponse): User {
  accessToken = response.token
  setState({ status: 'signed-in', user: response.user })
  return response.user
}

let restoring: Promise<void> | null = null

/**
 * Swaps the refresh cookie for an access token on page load. Runs once per page:
 * two concurrent refreshes with the same cookie would look like token reuse to
 * the server, which revokes the whole sign-in (D28).
 */
export function restoreSession(): Promise<void> {
  restoring ??= (async () => {
    try {
      const { token } = await apiRequest<TokenResponse>('/api/auth/refresh', { method: 'POST' })
      accessToken = token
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
