import type { CacheRange } from '../../shared/types'

const maxCacheRanges = 64
const mergeGapSeconds = 0.5

export function parseCacheRanges(raw: unknown): CacheRange[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const seekable = (raw as { 'seekable-ranges'?: unknown })['seekable-ranges']
  if (!Array.isArray(seekable)) return []

  const valid: CacheRange[] = []
  for (const item of seekable) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const { start, end } = item as { start?: unknown; end?: unknown }
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start
    ) {
      continue
    }
    valid.push({ start, end })
  }
  if (valid.length === 0) return []

  valid.sort((a, b) => a.start - b.start || a.end - b.end)

  const merged: CacheRange[] = [valid[0]]
  for (let i = 1; i < valid.length; i++) {
    const next = valid[i]
    const last = merged[merged.length - 1]
    if (next.start <= last.end + mergeGapSeconds) {
      if (next.end > last.end) last.end = next.end
    } else {
      merged.push(next)
    }
  }
  return merged.slice(0, maxCacheRanges)
}

export function isCopyBackDecoder(decoder?: string): boolean {
  return typeof decoder === 'string' && decoder.trim().toLowerCase().endsWith('-copy')
}

export function assessNetworkPressure(input: {
  remote: boolean
  buffering?: boolean
  cacheSeconds?: number
  networkBitrate?: number
  videoBitrate?: number
  cacheIdle?: boolean
}): 'good' | 'tight' | 'stalled' | undefined {
  if (!input.remote) return undefined
  if (input.buffering) return 'stalled'
  if (input.cacheIdle || (input.cacheSeconds ?? 0) >= 20) return 'good'

  if (
    typeof input.networkBitrate === 'number' &&
    typeof input.videoBitrate === 'number' &&
    input.videoBitrate > 0
  ) {
    if (input.networkBitrate < input.videoBitrate * 0.85 && (input.cacheSeconds ?? 0) < 12) {
      return 'tight'
    }
    if (input.networkBitrate >= input.videoBitrate * 1.1) {
      return 'good'
    }
  }

  if (typeof input.cacheSeconds === 'number') {
    if (input.cacheSeconds < 3) return 'tight'
    if (input.cacheSeconds >= 10) return 'good'
  }

  return undefined
}
