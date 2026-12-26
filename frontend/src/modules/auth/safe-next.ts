import type { Role } from './auth-store'

/** Where to go when `?next=` is missing or unsafe. */
export const DEFAULT_NEXT = '/matches/demo'
/** An admin's own home: the simulator controls. */
export const ADMIN_HOME = '/admin'

/** The page a role starts on. */
export function homeFor(role: Role): string {
  return role === 'admin' ? ADMIN_HOME : DEFAULT_NEXT
}

/**
 * Where to go after signing in. An explicit `?next=` wins, except that an
 * admin sent back to the fan match page goes to the simulator instead.
 */
export function landingFor(role: Role, rawNext: string | null): string {
  const next = safeNext(rawNext)
  return role === 'admin' && next === DEFAULT_NEXT ? ADMIN_HOME : next
}

/**
 * Only same-site paths are allowed: `//evil.com` or `https://evil.com` in
 * `?next=` would otherwise turn the login page into an open redirect.
 */
export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return DEFAULT_NEXT
  return raw
}
