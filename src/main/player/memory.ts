import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import type { Track } from '../../shared/types'

export type RememberedTrackState = {
  audioLang?: string
  audioTitle?: string
  subLang?: string
  subTitle?: string
  subOff?: boolean
  speed?: number
  audioDelay?: number
  subDelay?: number
  updatedAt: number
}

const maxEntries = 500
const minSpeed = 0.25
const maxSpeed = 4

const stateSchema = z.object({
  audioLang: z.string().optional(),
  audioTitle: z.string().optional(),
  subLang: z.string().optional(),
  subTitle: z.string().optional(),
  subOff: z.boolean().optional(),
  speed: z.number().finite().min(minSpeed).max(maxSpeed).optional(),
  audioDelay: z.number().finite().optional(),
  subDelay: z.number().finite().optional(),
  updatedAt: z.number().finite(),
})

function sanitizePatch(patch: Omit<RememberedTrackState, 'updatedAt'>) {
  const clean: Partial<Omit<RememberedTrackState, 'updatedAt'>> = {}
  if (typeof patch.audioLang === 'string') clean.audioLang = patch.audioLang
  if (typeof patch.audioTitle === 'string') clean.audioTitle = patch.audioTitle
  if (typeof patch.subLang === 'string') clean.subLang = patch.subLang
  if (typeof patch.subTitle === 'string') clean.subTitle = patch.subTitle
  if (typeof patch.subOff === 'boolean') clean.subOff = patch.subOff
  if (
    typeof patch.speed === 'number' &&
    Number.isFinite(patch.speed) &&
    patch.speed >= minSpeed &&
    patch.speed <= maxSpeed
  ) {
    clean.speed = patch.speed
  }
  if (typeof patch.audioDelay === 'number' && Number.isFinite(patch.audioDelay)) {
    clean.audioDelay = patch.audioDelay
  }
  if (typeof patch.subDelay === 'number' && Number.isFinite(patch.subDelay)) {
    clean.subDelay = patch.subDelay
  }
  return clean
}

function writeAtomic(path: string, data: string) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.tmp'
  writeFileSync(tmp, data)
  renameSync(tmp, path)
}

export class PlaybackMemoryStore {
  private entries = new Map<string, RememberedTrackState>()

  constructor(private path: string) {
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8'))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
      for (const [key, value] of Object.entries(raw)) {
        if (!key.trim()) continue
        const parsed = stateSchema.safeParse(value)
        if (parsed.success) this.entries.set(key, parsed.data)
      }
      this.prune()
    } catch {
      this.entries.clear()
    }
  }

  get(key: string): RememberedTrackState | undefined {
    const entry = this.entries.get(key)
    return entry ? { ...entry } : undefined
  }

  save(key: string, patch: Omit<RememberedTrackState, 'updatedAt'>): void {
    if (typeof key !== 'string' || !key.trim()) return
    const existing = this.entries.get(key)
    const next: RememberedTrackState = {
      ...existing,
      ...sanitizePatch(patch),
      updatedAt: Date.now(),
    }
    this.entries.delete(key)
    this.entries.set(key, next)
    this.prune()
    this.persist()
  }

  clear(): void {
    this.entries.clear()
    this.persist()
  }

  private prune() {
    if (this.entries.size <= maxEntries) return
    const ranked = Array.from(this.entries.entries()).map(([key, value], index) => ({
      key,
      updatedAt: value.updatedAt,
      index,
    }))
    ranked.sort((a, b) => a.updatedAt - b.updatedAt || a.index - b.index)
    const dropCount = ranked.length - maxEntries
    for (let i = 0; i < dropCount; i++) {
      this.entries.delete(ranked[i].key)
    }
  }

  private persist() {
    writeAtomic(this.path, JSON.stringify(Object.fromEntries(this.entries.entries()), null, 2))
  }
}

type LangGroup = { codes: ReadonlySet<string>; title: RegExp }

const langGroups: Record<string, LangGroup> = {
  zho: {
    codes: new Set(['zh', 'zho', 'chi', 'chs', 'cht', 'zh-cn', 'zh-tw', 'zh-hans', 'zh-hant']),
    title: /中文|简体|繁体|国语|普通话|粤语|中字|双语/i,
  },
  eng: {
    codes: new Set(['en', 'eng', 'en-us', 'en-gb']),
    title: /english|英语|英文/i,
  },
  jpn: {
    codes: new Set(['ja', 'jpn', 'jp']),
    title: /japanese|日语|日文/i,
  },
}

const excludedTitle = /commentary|解说|评论|导评|\bsdh\b|\bcc\b|description/i

function resolveGroup(norm: string): LangGroup | undefined {
  for (const group of Object.values(langGroups)) {
    if (group.codes.has(norm)) return group
  }
  return undefined
}

export function pickLanguageTrack(
  tracks: Track[],
  type: 'audio' | 'sub',
  lang: string,
): Track | 'off' | undefined {
  const norm = lang.trim().toLowerCase()
  if (!norm) return undefined
  if (type === 'sub' && norm === 'off') return 'off'

  const group = resolveGroup(norm)
  const matches = tracks.filter((track) => {
    if (track.type !== type) return false
    const trackLang = track.lang?.trim().toLowerCase()
    if (group) {
      return (trackLang !== undefined && group.codes.has(trackLang)) || group.title.test(track.title ?? '')
    }
    return trackLang === norm
  })
  if (matches.length === 0) return undefined

  const clean = matches.filter((track) => !excludedTitle.test(track.title ?? ''))
  const pool = clean.length > 0 ? clean : matches
  if (type === 'sub') {
    return pool.find((track) => track.external) ?? pool[0]
  }
  return pool[0]
}
