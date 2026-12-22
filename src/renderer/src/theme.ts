import type { AccentColor, Preferences, ThemeMode } from '../../shared/preferences'

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

export type AppearancePrefs = Pick<
  Preferences,
  | 'theme'
  | 'glassClarity'
  | 'reduceTransparency'
  | 'accentColor'
  | 'ambientStrength'
  | 'cardRadius'
  | 'reduceMotion'
>

export const accentPalette: Record<
  AccentColor,
  { main: string; strong: string; soft: string; ink: string; label: string }
> = {
  orange: {
    main: '#f07e0e',
    strong: '#e06e00',
    soft: 'rgb(240 126 14 / 16%)',
    ink: '#110d08',
    label: '琥珀橙',
  },
  blue: {
    main: '#0a84ff',
    strong: '#006ee6',
    soft: 'rgb(10 132 255 / 16%)',
    ink: '#ffffff',
    label: '晴空蓝',
  },
  indigo: {
    main: '#6e63ff',
    strong: '#584ce8',
    soft: 'rgb(110 99 255 / 16%)',
    ink: '#ffffff',
    label: '暮影紫',
  },
  emerald: {
    main: '#24b467',
    strong: '#1a9a55',
    soft: 'rgb(36 180 103 / 16%)',
    ink: '#ffffff',
    label: '翡翠绿',
  },
  rose: {
    main: '#f2547d',
    strong: '#de3b66',
    soft: 'rgb(242 84 125 / 16%)',
    ink: '#ffffff',
    label: '绯樱粉',
  },
}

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

export function applyAppearance(prefs: AppearancePrefs): void {
  const root = document.documentElement
  if (root.classList.contains('player-hud-mode')) return
  applyDocumentTheme(prefs.theme)
  root.dataset.glass = prefs.reduceTransparency ? 'solid' : 'liquid'
  root.dataset.accent = prefs.accentColor
  root.dataset.radius = prefs.cardRadius
  root.dataset.motion = prefs.reduceMotion ? 'reduce' : 'full'

  const clarity = prefs.reduceTransparency
    ? 0
    : Math.max(0, Math.min(1, prefs.glassClarity / 100))
  const ambient = Math.max(0, Math.min(1, prefs.ambientStrength / 100))
  const accent = accentPalette[prefs.accentColor] ?? accentPalette.orange
  const radius =
    prefs.cardRadius === 'sharp' ? '8px' : prefs.cardRadius === 'round' ? '18px' : '12px'

  root.style.setProperty('--clarity', String(clarity))
  root.style.setProperty('--ambient-alpha', String(ambient))
  root.style.setProperty('--accent', accent.main)
  root.style.setProperty('--accent-strong', accent.strong)
  root.style.setProperty('--accent-soft', accent.soft)
  root.style.setProperty('--accent-ink', accent.ink)
  root.style.setProperty('--card-radius', radius)
}

export function bindThemeSync(getMode: () => ThemeMode): () => void {
  const media = window.matchMedia(DARK_MEDIA_QUERY)
  const onChange = () => {
    applyDocumentTheme(getMode())
  }
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
