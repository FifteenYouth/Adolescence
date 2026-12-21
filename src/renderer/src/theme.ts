import type { ThemeMode } from '../../shared/preferences'

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? 'dark' : 'light'
}

export function applyDocumentTheme(mode: ThemeMode): void {
  const root = document.documentElement
  if (root.classList.contains('player-hud-mode')) return
  root.dataset.theme = resolveTheme(mode)
  root.dataset.themeMode = mode
}

export function bindThemeSync(getMode: () => ThemeMode): () => void {
  const media = window.matchMedia(DARK_MEDIA_QUERY)
  const onChange = () => {
    applyDocumentTheme(getMode())
  }
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
