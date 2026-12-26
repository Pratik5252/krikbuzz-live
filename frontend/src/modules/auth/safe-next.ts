/** Where to go when `?next=` is missing or unsafe. */
export const DEFAULT_NEXT = '/matches/demo'

/**
 * Only same-site paths are allowed: `//evil.com` or `https://evil.com` in
 * `?next=` would otherwise turn the login page into an open redirect.
 */
export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return DEFAULT_NEXT
  return raw
}
