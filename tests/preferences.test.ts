import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PreferenceStore, playerOptions, subtitleOptions } from '../src/main/preferences'
import { chapters, segments } from '../src/main/player/segments'
import { defaults } from '../src/shared/preferences'

describe('player preferences', () => {
  it('persists valid settings, rejects unknown mpv options, and recovers bad files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adolescence-settings-'))
    try {
      const path = join(dir, 'preferences.json')
      const store = new PreferenceStore(path)
      const prefs = { ...defaults, hwdec: 'no', size: 46, introSeconds: 90 }
      store.save(prefs)
      for (const bad of [
        { hwdec: 'other' },
        { cacheMB: 1e9 },
        { font: '--load-scripts' },
        { creditsSeconds: -1 },
        { extra: 1 },
      ]) {
        expect(() => store.save({ ...defaults, ...bad })).toThrow()
      }
      expect(new PreferenceStore(path).value).toEqual(prefs)
      writeFileSync(path, '{')
      expect(new PreferenceStore(path).value).toEqual(defaults)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('uses selected mpv flags and live subtitle properties', () => {
    const p = {
      ...defaults,
      hwdec: 'no' as const,
      cacheMB: 64,
      cacheSeconds: 30,
      overrideAss: true,
      size: 48,
      position: 85,
    }
    expect(playerOptions(p)).toEqual(
      expect.arrayContaining([
        '--hwdec=no',
        '--cache-secs=30',
        '--demuxer-max-bytes=67108864',
        '--sub-font-size=48',
      ]),
    )
    expect(subtitleOptions(p)).toMatchObject({ 'sub-ass-override': 'force', 'sub-pos': 85 })
  })
})
describe('skip timing', () => {
  const prefs = { ...defaults, introSeconds: 75, creditsSeconds: 95 }
  it('uses server ticks ahead of named chapters and configured durations', () => {
    const list = chapters([
      { MarkerType: 'IntroEnd', StartPositionTicks: 850000000 },
      { title: 'OP', time: 0 },
      { MarkerType: 'IntroStart', StartPositionTicks: 100000000 },
      { MarkerType: 'CreditsStart', StartPositionTicks: 13000000000 },
    ])
    expect(segments(list, 1400, true, prefs)).toEqual([
      { kind: 'intro', start: 10, end: 85 },
      { kind: 'credits', start: 1300, end: 1400 },
    ])
  })
  it('keeps post-credit chapters and supports skipping only the ending', () => {
    const list = chapters([
      { title: '片头曲', time: 2 },
      { title: '正片', time: 80 },
      { title: 'ED', time: 1330 },
      { title: '彩蛋', time: 1380 },
    ])
    expect(segments(list, 1400, false, defaults)).toEqual([
      { kind: 'intro', start: 2, end: 80 },
      { kind: 'credits', start: 1330, end: 1380 },
    ])
    expect(segments(list, 1400, false, { ...defaults, intro: 'off' })).toEqual([
      { kind: 'credits', start: 1330, end: 1380 },
    ])
  })
  it('restricts fallback to longer episodes and never assumes a duration by default', () => {
    expect(segments([], 1400, false, prefs)).toEqual([])
    expect(segments([], 100, true, prefs)).toEqual([])
    expect(segments([], 1400, true, defaults)).toEqual([])
    expect(segments([], 1400, true, prefs)).toEqual([
      { kind: 'intro', start: 0, end: 75 },
      { kind: 'credits', start: 1305, end: 1400 },
    ])
  })
  it('discards malformed markers and refuses overlapping ranges', () => {
    expect(chapters([null, { time: NaN }, { time: -1 }, { time: '10' }])).toEqual([])
    expect(segments(chapters([{ title: 'OP', time: 2 }]), 900, false, defaults)).toEqual([])
    expect(
      segments(
        chapters([
          { title: 'OP', time: 0 },
          { title: 'ED', time: 800 },
        ]),
        900,
        true,
        prefs,
      ),
    ).toEqual([{ kind: 'credits', start: 800, end: 900 }])
    const list = chapters([
      { time: 0, MarkerType: 'IntroStart' },
      { time: 75, MarkerType: 'IntroEnd' },
      { time: 50, MarkerType: 'CreditsStart' },
    ])
    expect(segments(list, 200, true, defaults)).toEqual([{ kind: 'intro', start: 0, end: 75 }])
  })
})
