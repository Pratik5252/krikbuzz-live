/**
 * Light and dark theme. The theme lives on `<html data-theme>`; `index.css`
 * swaps the colour tokens from it. A choice the fan makes is remembered;
 * until then the system setting decides, and follows it when it changes.
 * `index.html` applies the same rule before the first paint, so the page never
 * flashes the wrong theme.
 */
import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

/** Must match the key read by the inline script in `index.html`. */
const STORAGE_KEY = 'krikbuzz.theme'
/** The browser bar colour per theme: the page background. */
const THEME_COLOR: Record<Theme, string> = { dark: '#0A0E0D', light: '#F4F6F3' }
const SYSTEM_LIGHT = '(prefers-color-scheme: light)'

const listeners = new Set<() => void>()

/** The fan's saved choice, or null while the system setting decides. */
function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

/** The theme on the page right now. */
export function getTheme(): Theme {
  return document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark'
}

/** Puts a theme on the page and tells every subscriber. */
function apply(theme: Theme): void {
  document.documentElement.dataset['theme'] = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme])
  for (const listener of listeners) listener()
}

/** Switches to `theme` and remembers it. */
export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Private mode: the theme still changes for this visit.
  }
  apply(theme)
}

// Without a saved choice, follow the system setting as it changes.
window.matchMedia(SYSTEM_LIGHT).addEventListener('change', (event) => {
  if (savedTheme() === null) apply(event.matches ? 'light' : 'dark')
})

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The current theme; re-renders when it changes. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme)
}
