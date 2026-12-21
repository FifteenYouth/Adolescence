import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Track } from '../src/shared/types'
import { PlaybackMemoryStore, pickLanguageTrack } from '../src/main/player/memory'
import { BookmarkStore } from '../src/main/player/bookmarks'
import {
  assessNetworkPressure,
  isCopyBackDecoder,
  parseCacheRanges,
} from '../src/main/player/diagnostics'

function withTempDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'adolescence-phase5-'))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('PlaybackMemoryStore', () => {
  it('persists, merges patches, ignores empty keys, and clamps out-of-range speed', () => {
    withTempDir((dir) => {
      const path = join(dir, 'memory.json')
      const store = new PlaybackMemoryStore(path)
      store.save('item-1', { audioLang: 'jpn', speed: 1.25, audioDelay: 0.1 })
      store.save('item-1', { subLang: 'zho', subOff: false, speed: 9 })
      store.save('', { audioLang: 'eng' })
      store.save('   ', { audioLang: 'eng' })

      const loaded = new PlaybackMemoryStore(path)
      expect(loaded.get('')).toBeUndefined()
      expect(loaded.get('item-1')).toMatchObject({
        audioLang: 'jpn',
        subLang: 'zho',
        subOff: false,
        speed: 1.25,
        audioDelay: 0.1,
      })

      loaded.save('item-2', { speed: 0.1 })
      expect(loaded.get('item-2')?.speed).toBeUndefined()

      loaded.clear()
      expect(new PlaybackMemoryStore(path).get('item-1')).toBeUndefined()
    })
  })

  it('recovers cleanly from missing or corrupt files', () => {
    withTempDir((dir) => {
      const path = join(dir, 'memory.json')
      expect(new PlaybackMemoryStore(path).get('a')).toBeUndefined()

      writeFileSync(path, '{broken json')
      expect(new PlaybackMemoryStore(path).get('a')).toBeUndefined()

      writeFileSync(path, JSON.stringify(['not', 'an', 'object']))
      expect(new PlaybackMemoryStore(path).get('a')).toBeUndefined()

      writeFileSync(
        path,
        JSON.stringify({
          good: { audioLang: 'eng', updatedAt: 100 },
          bad: { speed: 99, updatedAt: 200 },
        }),
      )
      const store = new PlaybackMemoryStore(path)
      expect(store.get('good')?.audioLang).toBe('eng')
      expect(store.get('bad')).toBeUndefined()
    })
  })

  it('enforces an LRU cap of 500 entries by dropping oldest updatedAt', () => {
    vi.useFakeTimers()
    withTempDir((dir) => {
      const path = join(dir, 'memory.json')
      const store = new PlaybackMemoryStore(path)
      let now = 1_000_000
      for (let i = 0; i < 505; i++) {
        vi.setSystemTime(now++)
        store.save(`k-${i}`, { audioLang: 'jpn' })
        if (i === 499) {
          vi.setSystemTime(now++)
          store.save('k-0', { subLang: 'zho' })
        }
      }

      const reloaded = new PlaybackMemoryStore(path)
      expect(reloaded.get('k-0')?.subLang).toBe('zho')
      for (let i = 1; i <= 5; i++) {
        expect(reloaded.get(`k-${i}`)).toBeUndefined()
      }
      expect(reloaded.get('k-6')).toBeDefined()
      expect(reloaded.get('k-504')).toBeDefined()
    })
  })
})

describe('pickLanguageTrack', () => {
  const tracks: Track[] = [
    { id: 1, type: 'audio', lang: 'en', title: 'Director Commentary', selected: false },
    { id: 2, type: 'audio', lang: 'eng', title: 'Main Audio', selected: false },
    { id: 3, type: 'audio', title: '国语配音', selected: false },
    { id: 4, type: 'audio', lang: 'ja', title: 'Original Japanese', selected: false },
    { id: 5, type: 'sub', lang: 'zh-hans', title: 'SDH 中文字幕', selected: false },
    { id: 6, type: 'sub', lang: 'chs', title: '简体中文', external: false, selected: false },
    { id: 7, type: 'sub', title: '外挂 双语', external: true, selected: false },
    { id: 8, type: 'sub', lang: 'jpn', title: '解说字幕', selected: false },
  ]

  it('handles off, empty language, and no match', () => {
    expect(pickLanguageTrack(tracks, 'sub', 'off')).toBe('off')
    expect(pickLanguageTrack(tracks, 'audio', 'off')).toBeUndefined()
    expect(pickLanguageTrack(tracks, 'audio', '')).toBeUndefined()
    expect(pickLanguageTrack(tracks, 'audio', 'kor')).toBeUndefined()
  })

  it('matches zho/eng/jpn aliases and titles, avoids commentary/SDH, and prefers external sub', () => {
    expect(pickLanguageTrack(tracks, 'audio', 'eng')).toMatchObject({ id: 2 })
    expect(pickLanguageTrack(tracks, 'audio', 'zho')).toMatchObject({ id: 3 })
    expect(pickLanguageTrack(tracks, 'audio', 'jpn')).toMatchObject({ id: 4 })
    expect(pickLanguageTrack(tracks, 'sub', 'zho')).toMatchObject({ id: 7 })
    expect(pickLanguageTrack(tracks, 'sub', 'jpn')).toMatchObject({ id: 8 })
  })
})

describe('BookmarkStore', () => {
  it('supports CRUD, sorts ascending by time, persists, and ignores corrupt entries', () => {
    withTempDir((dir) => {
      const path = join(dir, 'bookmarks.json')
      writeFileSync(
        path,
        JSON.stringify([
          { id: 'bad', time: -1 },
          {
            id: 'pre-1',
            itemKey: 'movie-1',
            time: 120,
            note: 'Existing',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ]),
      )

      const store = new BookmarkStore(path)
      const b1 = store.add({ itemKey: 'movie-1', time: 45, note: 'Opening' })
      store.add({ itemKey: 'movie-1', time: 15, note: 'Intro' })
      store.add({ itemKey: 'movie-2', time: 30, note: 'Other' })

      expect(store.list('movie-1').map((b) => b.time)).toEqual([15, 45, 120])
      expect(store.list('movie-2').map((b) => b.note)).toEqual(['Other'])

      store.remove(b1.id)
      const reloaded = new BookmarkStore(path)
      expect(reloaded.list('movie-1').map((b) => b.time)).toEqual([15, 120])
    })
  })

  it('caps bookmarks at 100 per item by dropping oldest createdAt', () => {
    vi.useFakeTimers()
    withTempDir((dir) => {
      const path = join(dir, 'bookmarks.json')
      const store = new BookmarkStore(path)
      let now = 2_000_000
      for (let i = 0; i < 105; i++) {
        vi.setSystemTime(now++)
        store.add({ itemKey: 'series-1', time: i, note: `n-${i}` })
      }
      const list = new BookmarkStore(path).list('series-1')
      expect(list).toHaveLength(100)
      expect(list[0].note).toBe('n-5')
      expect(list[99].note).toBe('n-104')
    })
  })
})

describe('diagnostics', () => {
  it('parses, filters, merges adjacent cache ranges, and handles malformed input', () => {
    expect(parseCacheRanges(null)).toEqual([])
    expect(parseCacheRanges({})).toEqual([])
    expect(parseCacheRanges({ 'seekable-ranges': 'bad' })).toEqual([])
    expect(
      parseCacheRanges({
        'seekable-ranges': [
          null,
          { start: -5, end: 10 },
          { start: 10, end: 10 },
          { start: 20, end: 15 },
          { start: Number.NaN, end: 10 },
          { start: 10, end: 14 },
          { start: 0, end: 5 },
          { start: 5.4, end: 8 },
          { start: 12, end: 18 },
        ],
      }),
    ).toEqual([
      { start: 0, end: 8 },
      { start: 10, end: 18 },
    ])

    const many = Array.from({ length: 80 }, (_, i) => ({ start: i * 10, end: i * 10 + 1 }))
    expect(parseCacheRanges({ 'seekable-ranges': many })).toHaveLength(64)
  })

  it('detects copy-back hardware decoders case-insensitively', () => {
    expect(isCopyBackDecoder('d3d11va-copy')).toBe(true)
    expect(isCopyBackDecoder('NVDEC-COPY')).toBe(true)
    expect(isCopyBackDecoder('d3d11va')).toBe(false)
    expect(isCopyBackDecoder(undefined)).toBe(false)
  })

  it('assesses network pressure accurately for local and remote playback', () => {
    expect(assessNetworkPressure({ remote: false, buffering: true })).toBeUndefined()
    expect(assessNetworkPressure({ remote: true, buffering: true, cacheSeconds: 30 })).toBe(
      'stalled',
    )
    expect(assessNetworkPressure({ remote: true, cacheIdle: true, cacheSeconds: 1 })).toBe('good')
    expect(assessNetworkPressure({ remote: true, cacheSeconds: 20 })).toBe('good')
    expect(
      assessNetworkPressure({
        remote: true,
        networkBitrate: 800,
        videoBitrate: 1000,
        cacheSeconds: 10,
      }),
    ).toBe('tight')
    expect(
      assessNetworkPressure({
        remote: true,
        networkBitrate: 1200,
        videoBitrate: 1000,
        cacheSeconds: 5,
      }),
    ).toBe('good')
    expect(assessNetworkPressure({ remote: true, cacheSeconds: 2 })).toBe('tight')
    expect(assessNetworkPressure({ remote: true, cacheSeconds: 12 })).toBe('good')
    expect(assessNetworkPressure({ remote: true, cacheSeconds: 6 })).toBeUndefined()
  })
})
