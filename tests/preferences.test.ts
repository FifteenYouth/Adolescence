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
  it('emits shader/disk cache dirs, high-quality scaling, frame sync, and exclusive audio mutual exclusion', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adolescence-opts-'))
    try {
      const shaderCacheDir = join(dir, 'shader-cache')
      const diskCacheDir = join(dir, 'disk-cache')
      const screenshotDir = join(dir, 'shots')
      const opts = playerOptions(
        {
          ...defaults,
          gpuShaderCache: true,
          cacheOnDisk: true,
          renderPreset: 'high-quality',
          videoSync: 'display-resample',
          interpolation: true,
          audioExclusive: true,
          audioNormalize: 'night',
        },
        { shaderCacheDir, diskCacheDir, screenshotDir },
      )
      expect(opts).toEqual(
        expect.arrayContaining([
          '--gpu-shader-cache=yes',
          `--gpu-shader-cache-dir=${shaderCacheDir}`,
          `--icc-cache-dir=${shaderCacheDir}`,
          '--cache-on-disk=yes',
          `--demuxer-cache-dir=${diskCacheDir}`,
          '--scale=spline36',
          '--cscale=spline36',
          '--dscale=mitchell',
          '--deband=yes',
          '--video-sync=display-resample',
          '--interpolation=yes',
          '--tscale=oversample',
          '--audio-exclusive=yes',
          `--screenshot-directory=${screenshotDir}`,
          '--screenshot-format=png',
        ]),
      )
      expect(opts.some((o) => o.startsWith('--af='))).toBe(false)

      const nightOpts = playerOptions({
        ...defaults,
        audioExclusive: false,
        audioNormalize: 'night',
      })
      expect(nightOpts.some((o) => o.startsWith('--af=lavfi=[acompressor='))).toBe(true)
      expect(nightOpts).not.toContain('--audio-exclusive=yes')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('computes subtitle background opacity hex and rejects invalid glslShader extensions', () => {
    expect(subtitleOptions({ ...defaults, subBgOpacity: 60 })['sub-back-color']).toBe('#99000000')
    expect(subtitleOptions({ ...defaults, subBgOpacity: 0 })['sub-back-color']).toBe('#00000000')

    const dir = mkdtempSync(join(tmpdir(), 'adolescence-shader-'))
    try {
      const store = new PreferenceStore(join(dir, 'preferences.json'))
      expect(() =>
        store.save({ ...defaults, glslShaders: ['C:\\shaders\\anime.exe'] }),
      ).toThrow()
      expect(() =>
        store.save({ ...defaults, glslShaders: ['C:\\shaders\\bad\npath.glsl'] }),
      ).toThrow()
      const saved = store.save({ ...defaults, glslShaders: ['C:\\shaders\\Anime4K.glsl'] })
      expect(saved.glslShaders).toEqual(['C:\\shaders\\Anime4K.glsl'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('supports arbitrary safe system fonts, custom hex colors, legacy migration, and full live mpv subtitle properties', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adolescence-subtitle-rich-'))
    try {
      const path = join(dir, 'preferences.json')
      writeFileSync(path, JSON.stringify({ font: 'Noto Sans SC', subLineSpacing: 12, subScale: 1.15 }))
      const migrated = new PreferenceStore(path).value
      expect(migrated.font).toBe('Noto Sans SC')
      expect(migrated.subLineSpacing).toBe(10)
      expect(migrated.subScale).toBe(1.15)
      expect(migrated.subBold).toBe(false)
      expect(migrated.subAlignX).toBe('center')

      const store = new PreferenceStore(path)
      for (const bad of [
        { font: '--evil-flag' },
        { font: "Arial';bad" },
        { color: 'red' },
        { subOutlineColor: '#12345' },
        { subOpacity: 10 },
        { subLineSpacing: 15 },
      ]) {
        expect(() => store.save({ ...defaults, ...bad })).toThrow()
      }

      const saved = store.save({
        ...defaults,
        font: 'Adobe 黑体 Std R',
        size: 44,
        color: '#ffe48c',
        subOpacity: 80,
        subBold: true,
        subItalic: true,
        outline: 2.5,
        subOutlineColor: '#102340',
        subBlur: 1.5,
        subShadow: 2,
        subShadowColor: '#111622',
        subBorderStyle: 'outline-and-shadow',
        subBgOpacity: 0,
        subLineSpacing: 1.5,
        subRowSpacing: 6,
        subAlignX: 'left',
        subMarginY: 48,
      })
      expect(saved.color).toBe('#FFE48C')
      expect(saved.subOutlineColor).toBe('#102340')

      const opts = subtitleOptions(saved)
      expect(opts['sub-font']).toBe('Adobe 黑体 Std R')
      expect(opts['sub-bold']).toBe('yes')
      expect(opts['sub-italic']).toBe('yes')
      expect(opts['sub-color']).toBe('#CCFFE48C')
      expect(opts['sub-outline-color']).toBe('#102340')
      expect(opts['sub-blur']).toBe(1.5)
      expect(opts['sub-border-style']).toBe('outline-and-shadow')
      // Visible shadow color even without a background box
      expect(opts['sub-back-color']).toBe('#BF111622')
      expect(opts['sub-spacing']).toBe(1.5)
      expect(opts['sub-line-spacing']).toBe(6)
      expect(opts['sub-align-x']).toBe('left')
      expect(opts['sub-margin-y']).toBe(48)

      // Positive background opacity switches border style to background-box
      expect(subtitleOptions({ ...defaults, subBgOpacity: 60 })['sub-border-style']).toBe('background-box')
      expect(subtitleOptions({ ...defaults, subBorderStyle: 'opaque-box', subBgOpacity: 0 })['sub-border-style']).toBe('opaque-box')
      expect(subtitleOptions({ ...defaults, subBorderStyle: 'opaque-box', subBgOpacity: 0 })['sub-back-color']).toBe('#99000000')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('defaults liquid glass appearance preferences and migrates legacy files cleanly', () => {
    expect(defaults.glassClarity).toBe(90)
    expect(defaults.reduceTransparency).toBe(false)
    expect(defaults.accentColor).toBe('orange')
    expect(defaults.ambientStrength).toBe(55)
    expect(defaults.homeLayout).toBe('wide')
    expect(defaults.shelfArtwork).toBe('poster')
    expect(defaults.cardRadius).toBe('standard')
    expect(defaults.reduceMotion).toBe(false)
    expect(defaults.autoFolderPlaylist).toBe(true)

    const dir = mkdtempSync(join(tmpdir(), 'adolescence-appearance-'))
    try {
      const path = join(dir, 'preferences.json')
      writeFileSync(path, JSON.stringify({ hwdec: 'no', size: 42, showLocalVideoEntry: true }))
      const migrated = new PreferenceStore(path).value
      expect(migrated.hwdec).toBe('no')
      expect(migrated.size).toBe(42)
      expect(migrated.glassClarity).toBe(90)
      expect(migrated.accentColor).toBe('orange')
      expect(migrated.theme).toBe('system')
      expect(migrated.autoFolderPlaylist).toBe(true)
      expect('showLocalVideoEntry' in migrated).toBe(false)

      const store = new PreferenceStore(path)
      expect(() => store.save({ ...defaults, glassClarity: 105 })).toThrow()
      expect(() => store.save({ ...defaults, accentColor: 'pink' as never })).toThrow()
      const saved = store.save({
        ...defaults,
        glassClarity: 55,
        accentColor: 'blue',
        cardRadius: 'round',
        homeLayout: 'split',
        shelfArtwork: 'backdrop',
        autoFolderPlaylist: false,
      })
      expect(new PreferenceStore(path).value).toEqual(saved)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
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
import { parseExpertArgLines, sanitizePreferencesForExport } from '../src/main/player/expert-args'

describe('Stage 3 preferences, expert args guard & sanitized export', () => {
  it('maps new video/audio/subtitle options to mpv flags and strips blocked flags', () => {
    const args = playerOptions({
      ...defaults,
      scaleAlg: 'ewa_lanczossharp',
      deinterlace: 'auto',
      iccProfileAuto: true,
      audioPassthrough: true,
      audioChannels: 'stereo',
      audioPitchCorrection: false,
      subAutoMode: 'fuzzy',
      subCodepage: 'gb18030',
      expertMpvArgs: ['--correct-pts=yes', '--input-ipc-server=evil', '--wid=123'],
    })
    expect(args).toContain('--scale=ewa_lanczossharp')
    expect(args).toContain('--deinterlace=auto')
    expect(args).toContain('--icc-profile-auto=yes')
    expect(args).toContain('--audio-spdif=ac3,eac3,dts,dts-hd,truehd')
    expect(args).toContain('--audio-channels=stereo')
    expect(args).toContain('--audio-pitch-correction=no')
    expect(args).toContain('--sub-codepage=gb18030')
    expect(args).toContain('--correct-pts=yes')
    expect(args).not.toContain('--input-ipc-server=evil')
    expect(args).not.toContain('--wid=123')
  })

  it('blocks unsafe mpv flags and strips secrets on JSON export', () => {
    const parsed = parseExpertArgLines('--script=x.lua\n--vo=null\n--config-dir=/tmp\n--correct-pts=yes')
    expect(parsed.valid).toEqual(['--correct-pts=yes'])
    expect(parsed.blocked).toHaveLength(3)
    const clean = sanitizePreferencesForExport({ theme: 'dark', tmdbApiKey: 'secret', token: 'tok', servers: [] })
    expect(clean).toEqual({ theme: 'dark' })
  })
})
