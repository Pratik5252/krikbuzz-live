import { createContext, useContext } from 'react'

/** What the fan was trying to do, in words that finish "Sign in to …". */
export interface AuthIntent {
  /** e.g. "call this over", "chat", "ask the match" */
  action: string
  /** One line under the heading, e.g. "Your pick for over 17 is kept until you're in." */
  detail?: string
}

/**
 * Runs `action` at once when signed in; otherwise opens the sign-in sheet and
 * runs it after the fan signs in or signs up (D34).
 */
export type RequireAuth = (intent: AuthIntent, action: () => void) => void

export const AuthSheetContext = createContext<RequireAuth | null>(null)

export function useRequireAuth(): RequireAuth {
  const requireAuth = useContext(AuthSheetContext)
  if (!requireAuth) throw new Error('useRequireAuth must be used inside <AuthSheetProvider>')
  return requireAuth
}
