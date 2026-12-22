import type { Preferences } from '../../shared/preferences'

export type AutoProfileSourceKind = 'emby' | 'fixed' | 'removable' | 'cloud-mount'

export type AutoProfileAllowedKey =
  | 'hwdec'
  | 'renderPreset'
  | 'deband'
  | 'interpolation'
  | 'toneMapping'
  | 'glslShaders'
  | 'cacheProfile'

export const AUTO_PROFILE_ALLOWLIST: readonly AutoProfileAllowedKey[] = [
  'hwdec',
  'renderPreset',
  'deband',
  'interpolation',
  'toneMapping',
  'glslShaders',
  'cacheProfile',
]

export type AutoProfileRule = {
  id: string
  name: string
  enabled: boolean
  priority: number
  match: {
    pathContains?: string[]
    minHeight?: number
    maxHeight?: number
    hdrOnly?: boolean
    codec?: string[]
    sourceKind?: AutoProfileSourceKind[]
  }
  apply: Partial<Pick<Preferences, AutoProfileAllowedKey>>
}

export type PlaybackProbeContext = {
  path?: string
  height?: number
  hdr?: boolean
  codec?: string
  sourceKind?: AutoProfileSourceKind
}

export const DEFAULT_AUTO_PROFILES: AutoProfileRule[] = [
  {
    id: 'builtin-anime',
    name: '动画增强',
    enabled: false,
    priority: 10,
    match: { pathContains: ['Anime', '动画', '番剧'] },
    apply: { deband: true, renderPreset: 'high-quality' },
  },
  {
    id: 'builtin-4k-hdr',
    name: '4K HDR 稳流畅',
    enabled: false,
    priority: 20,
    match: { minHeight: 2160, hdrOnly: true },
    apply: { renderPreset: 'fast', toneMapping: 'spline' },
  },
  {
    id: 'builtin-cloud-safe',
    name: '网盘防断流',
    enabled: false,
    priority: 30,
    match: { sourceKind: ['cloud-mount'] },
    apply: { cacheProfile: 'weak-network' },
  },
]

export function matchesAutoProfile(rule: AutoProfileRule, ctx: PlaybackProbeContext): boolean {
  if (!rule.enabled) return false
  const m = rule.match
  if (m.pathContains && m.pathContains.length > 0) {
    const lower = (ctx.path ?? '').toLowerCase()
    if (!m.pathContains.some((tok) => tok && lower.includes(tok.toLowerCase()))) return false
  }
  if (m.minHeight !== undefined && (ctx.height === undefined || ctx.height < m.minHeight)) return false
  if (m.maxHeight !== undefined && (ctx.height === undefined || ctx.height > m.maxHeight)) return false
  if (m.hdrOnly && !ctx.hdr) return false
  if (m.codec && m.codec.length > 0) {
    const c = (ctx.codec ?? '').toLowerCase()
    if (!m.codec.some((item) => item && c.includes(item.toLowerCase()))) return false
  }
  if (m.sourceKind && m.sourceKind.length > 0) {
    if (!ctx.sourceKind || !m.sourceKind.includes(ctx.sourceKind)) return false
  }
  return true
}

export function mergeAutoProfiles(
  base: Preferences,
  rules: AutoProfileRule[],
  ctx: PlaybackProbeContext,
): { effective: Preferences; matchedNames: string[] } {
  const sorted = [...rules].filter((r) => matchesAutoProfile(r, ctx)).sort((a, b) => a.priority - b.priority)
  if (sorted.length === 0) return { effective: base, matchedNames: [] }
  const next: Record<string, unknown> = { ...base }
  const matchedNames: string[] = []
  for (const rule of [...sorted].reverse()) {
    matchedNames.unshift(rule.name)
    for (const key of AUTO_PROFILE_ALLOWLIST) {
      const val = rule.apply[key]
      if (val !== undefined) next[key] = val
    }
  }
  return { effective: next as Preferences, matchedNames }
}