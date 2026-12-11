export type Theme = 'light' | 'dark'

/** Also read by the inline script in index.html, before first paint. */
export const THEME_STORAGE_KEY = 'rb-theme'

/** The saved choice, or the system setting when nothing has been chosen. */
export function initialTheme(): Theme {
  let saved: string | null = null
  try {
    saved = window.localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    // Storage can be unavailable (private mode); fall back to the system.
  }
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#0a0a0a' : '#ffffff')
}

/** Apply and remember an explicit choice. */
export function chooseTheme(theme: Theme): void {
  applyTheme(theme)
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Not remembered, but still applied for this visit.
  }
}
