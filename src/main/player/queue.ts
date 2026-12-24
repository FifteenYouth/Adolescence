import type { Movie, StreamSelection, PlaybackSourceKind } from '../../shared/types'
import type { Chapter } from './segments'
import { UserError } from '../utils'

export type LoadOptions = StreamSelection & {
  resume?: number
  fromStart?: boolean
  cancelled?: () => boolean
}
export type QueueEntry = {
  itemId?: string
  key: string
  label: string
  load: (options?: LoadOptions) => Promise<MediaSource>
}
export type TrackHint = { index: number; ordinal: number; external: boolean }
export type MediaSource = {
  sourceKind?: PlaybackSourceKind
  videoBitrate?: number
  sourceBitrate?: number
  audioHint?: TrackHint
  subtitleHint?: TrackHint | 'off'
  chapters?: Chapter[]
  thumbnails?: (signal: AbortSignal) => Promise<Buffer | undefined>
  episode?: boolean
  isCloudMount?: boolean
  itemId?: string
  title: string
  subTitle?: string
  url: string
  userAgent?: string
  referer?: string
  subtitles?: { url: string; language?: string; index: number; title?: string }[]
  resume?: number
  report?: (event: string, time: number, paused: boolean) => Promise<void>
  entry?: QueueEntry
  lineup?: () => Promise<QueueEntry[]>
  variants?: { id: string; label: string }[]
  sourceId?: string
}

export function orderedEpisodes(items: Movie[], current: Movie) {
  // Keep specials separate so a regular season never autoplays bonus material.
  const episodes = items.filter(
    (m) =>
      m.type === 'Episode' &&
      (!m.seriesId || m.seriesId === current.seriesId) &&
      (current.seasonNumber === 0 ? m.seasonNumber === 0 : m.seasonNumber !== 0),
  )
  const unique = Array.from(new Map(episodes.map((m) => [m.id, m])).values())
  if (!unique.some((m) => m.id === current.id)) return [current]
  return unique.sort(
    (a, b) =>
      (a.seasonNumber ?? Infinity) - (b.seasonNumber ?? Infinity) ||
      (a.episodeNumber ?? Infinity) - (b.episodeNumber ?? Infinity),
  )
}

export class Lineup {
  entries: QueueEntry[]
  index = 0
  revision = 0
  autoplay = true
  constructor(current: QueueEntry) {
    this.entries = [current]
  }
  get current() {
    return this.entries[this.index]
  }
  get snapshot() {
    return {
      queueIndex: this.index,
      queueSize: this.entries.length,
      queueRevision: this.revision,
      autoplay: this.autoplay,
    }
  }
  populate(entries: QueueEntry[]) {
    const index = entries.findIndex((e) => e.key === this.current.key)
    if (index < 0) return
    const keys = new Set(entries.map((e) => e.key))
    this.entries = [...entries, ...this.entries.filter((e) => !keys.has(e.key))]
    this.index = index
    this.revision++
  }
  append(entry: QueueEntry) {
    if (this.entries.some((e) => e.key === entry.key)) throw new UserError('该视频已在播放队列中。')
    this.entries.push(entry)
    this.revision++
  }
  remove(index: number) {
    if (index === this.index || !this.entries[index]) return
    this.entries.splice(index, 1)
    if (index < this.index) this.index--
    this.revision++
  }
}

export function recoveryTarget(source: MediaSource, failures: number) {
  if (!source.itemId || !source.entry) return
  if (failures === 0) return { sourceId: source.sourceId, alternate: false }
  if (failures === 1) {
    const alternate = source.variants?.find((v) => v.id !== source.sourceId)
    if (alternate) return { sourceId: alternate.id, alternate: true }
  }
}
