import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { defaultMetadataLanguages, isMetadataLanguage, normalizeMetadataLanguage } from '../shared/metadataLanguages'
import {
  cacheMBOptions,
  cachePauseWaitOptions,
  cacheSecondsOptions,
  colors,
  defaults,
  fonts,
  holdDelayOptions,
  holdSpeedOptions,
  hudHideDelayOptions,
  resumeRewindOptions,
  seekStepOptions,
  speedOptions,
  subBgOpacityOptions,
  subLineSpacingOptions,
  subScaleOptions,
  subShadowOptions,
  volumeMaxOptions,
  type Preferences,
} from '../shared/preferences'
import { UserError } from './utils'
import { parseExpertArgLines } from './player/expert-args'

export type PlayerDirs = { shaderCacheDir?: string; diskCacheDir?: string; screenshotDir?: string }

const mode = z.enum(['off', 'ask', 'auto'])
const duration = z.int().min(0).max(600)
const shaderPath = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .refine((v) => !/[\r\n\0]/.test(v) && /\.(glsl|hook)$/i.test(v))

const metadataLanguage = z.preprocess(
  (value) => typeof value === 'string' ? normalizeMetadataLanguage(value) ?? value : value,
  z.string().refine(isMetadataLanguage),
)
const metadataOverride = z.strictObject({ title: metadataLanguage.optional(), overview: metadataLanguage.optional() })
export const metadataLanguagesSchema = z.strictObject({
  title: metadataLanguage, overview: metadataLanguage,
  movie: metadataOverride.optional(), series: metadataOverride.optional(),
  season: metadataOverride.optional(), episode: metadataOverride.optional(),
})
function migrateMetadataLanguages(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const value = input as Record<string, unknown>
  if (typeof value.tmdbLanguage !== 'string' || 'tmdbMetadataLanguages' in value) return value
  return { ...value, tmdbMetadataLanguages: defaultMetadataLanguages(value.tmdbLanguage) }
}

const schema = z.strictObject({
  autoplay: z.boolean(),
  speed: z.literal([...speedOptions]),
  hwdec: z.enum(['auto-safe', 'd3d11va', 'd3d11va-copy', 'no']),
  intro: mode,
  credits: mode,
  introSeconds: duration,
  creditsSeconds: duration,
  font: z.enum(fonts),
  size: z.int().min(20).max(72),
  color: z.enum(colors),
  outline: z.number().min(0).max(5).multipleOf(0.5),
  position: z.int().min(65).max(100),
  overrideAss: z.boolean(),
  cacheMB: z.literal([...cacheMBOptions]),
  cacheSeconds: z.literal([...cacheSecondsOptions]),

  seekForwardSeconds: z.literal([...seekStepOptions]),
  seekBackwardSeconds: z.literal([...seekStepOptions]),
  holdDelayMs: z.literal([...holdDelayOptions]),
  holdSpeed: z.literal([...holdSpeedOptions]),
  singleClick: z.enum(['pause', 'toggle-hud', 'none']),
  doubleClick: z.enum(['fullscreen', 'pause', 'none']),
  wheelAction: z.enum(['volume', 'seek', 'speed', 'none']),
  hudHideDelayMs: z.literal([...hudHideDelayOptions]),
  rememberWindow: z.boolean(),
  startWindowMode: z.enum(['last', 'window', 'fullscreen']),
  minimizeBehavior: z.enum(['continue', 'pause', 'mini']),
  resumeRewindSeconds: z.literal([...resumeRewindOptions]),
  endAction: z.enum(['next', 'stop', 'close', 'loop']),
  remotePreview: z.enum(['auto', 'bif-only', 'off']),

  preferredAudioLang: z.enum(['', 'zho', 'eng', 'jpn']),
  preferredSubLang: z.enum(['', 'off', 'zho', 'eng', 'jpn']),
  rememberPerSeries: z.boolean(),
  subShadow: z.literal([...subShadowOptions]),
  subBgOpacity: z.literal([...subBgOpacityOptions]),
  subLineSpacing: z.literal([...subLineSpacingOptions]),
  subScale: z.literal([...subScaleOptions]),

  cacheProfile: z.enum(['balanced', 'fast-start', 'high-bitrate', 'weak-network', 'custom']),
  cacheOnDisk: z.boolean(),
  cachePauseInitial: z.boolean(),
  cachePauseWait: z.literal([...cachePauseWaitOptions]),
  fastProbe: z.boolean(),
  gpuShaderCache: z.boolean(),

  gpuApi: z.enum(['auto', 'd3d11', 'vulkan']),
  renderPreset: z.enum(['fast', 'balanced', 'high-quality']),
  videoSync: z.enum(['audio', 'display-resample']),
  interpolation: z.boolean(),
  deband: z.boolean(),
  hdrPassthrough: z.boolean(),
  toneMapping: z.enum(['auto', 'bt.2446a', 'spline', 'st2094-40', 'hable']),
  hdrComputePeak: z.boolean(),
  audioExclusive: z.boolean(),
  audioNormalize: z.enum(['off', 'normal', 'night']),
  volumeMax: z.literal([...volumeMaxOptions]),

  hudStyle: z.enum(['standard', 'minimal']),
  hudTheme: z.enum(['follow', 'light', 'dark']),
  // Migrate PR #2's over-transparent 12% default to 62%; keep valid custom values.
  hudOpacity: z.preprocess(
    (v) => (v === 12 ? defaults.hudOpacity : v),
    z.int().min(15).max(95),
  ),
  hudPanelOpacity: z.int().min(40).max(98),
  hudScrim: z.boolean(),
  hideControlsOnPause: z.boolean(),
  showTopTitle: z.boolean(),
  liftSubtitlesWithHud: z.boolean(),
  theme: z.enum(['system', 'light', 'dark']),
  glassClarity: z.int().min(0).max(100),
  reduceTransparency: z.boolean(),
  accentColor: z.enum(['orange', 'blue', 'indigo', 'emerald', 'rose']),
  ambientStrength: z.int().min(0).max(100),
  homeLayout: z.enum(['wide', 'split', 'compact']),
  shelfArtwork: z.enum(['poster', 'backdrop']),
  cardRadius: z.enum(['sharp', 'standard', 'round']),
  reduceMotion: z.boolean(),
  autoFolderPlaylist: z.boolean(),
  instanceMode: z.enum(['single', 'multi']),
  tmdbBaseUrl: z.string().trim().max(512).refine((v) => v === '' || /^https?:\/\//i.test(v)),
  tmdbImageBaseUrl: z.string().trim().max(512).refine((v) => v === '' || /^https?:\/\//i.test(v)),
  tmdbLanguage: z.string().trim().min(2).max(16),
  tmdbMetadataLanguages: metadataLanguagesSchema,
  tmdbReadNfo: z.boolean(),
  tmdbWriteNfo: z.boolean(),

  glslShaders: z.array(shaderPath).max(8),
  scenePreset: z.enum(['default', 'cinema', 'anime', 'night']),
  scaleAlg: z.enum(['bilinear', 'spline36', 'mitchell', 'ewa_lanczossharp']),
  deinterlace: z.enum(['no', 'auto', 'yes']),
  iccProfileAuto: z.boolean(),
  audioPassthrough: z.boolean(),
  audioChannels: z.enum(['auto', 'stereo']),
  audioPitchCorrection: z.boolean(),
  subAutoMode: z.enum(['fuzzy', 'exact', 'no']),
  subCodepage: z.enum(['auto', 'utf-8', 'gb18030', 'big5', 'shift_jis']),
  expertMpvArgs: z
    .array(z.string().trim().min(2).max(256))
    .max(24)
    .refine((list) => list.every((line) => {
      const res = parseExpertArgLines(line)
      return res.blocked.length === 0 && res.valid.length === 1
    }), { message: '包含被禁止的 mpv 专家参数' }),
  autoProfiles: z.array(
    z.object({
      id: z.string().min(1).max(80),
      name: z.string().min(1).max(80),
      enabled: z.boolean(),
      priority: z.number().int().min(0).max(1000),
      match: z.object({
        pathContains: z.array(z.string().min(1).max(120)).max(20).optional(),
        minHeight: z.number().int().min(144).max(8640).optional(),
        maxHeight: z.number().int().min(144).max(8640).optional(),
        hdrOnly: z.boolean().optional(),
        codec: z.array(z.string().min(1).max(32)).max(12).optional(),
        sourceKind: z.array(z.enum(['emby', 'fixed', 'removable', 'cloud-mount'])).max(4).optional(),
      }),
      apply: z.object({
        hwdec: z.enum(['auto-safe', 'd3d11va', 'd3d11va-copy', 'no']).optional(),
        renderPreset: z.enum(['fast', 'balanced', 'high-quality']).optional(),
        deband: z.boolean().optional(),
        interpolation: z.boolean().optional(),
        toneMapping: z.enum(['auto', 'bt.2446a', 'spline', 'st2094-40', 'hable']).optional(),
        glslShaders: z.array(shaderPath).max(8).optional(),
        cacheProfile: z.enum(['balanced', 'fast-start', 'high-bitrate', 'weak-network', 'custom']).optional(),
      }),
    }),
  ).max(32),
})

const patchSchema = schema.partial()
const legacyKeys = ['showLocalVideoEntry'] as const

export class PreferenceStore {
  value: Preferences = { ...defaults }
  constructor(private path: string) {
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
      const cleaned: Record<string, unknown> = { ...raw }
      for (const k of legacyKeys) delete cleaned[k]
      this.value = schema.parse({ ...defaults, ...(migrateMetadataLanguages(cleaned) as Record<string, unknown>) })
    } catch {
      /* First launch or an unreadable preferences file. Never touch accounts here. */
    }
  }
  patch(input: unknown) {
    const parsed = patchSchema.safeParse(input)
    if (!parsed.success) throw new UserError('请检查设置范围，部分选项超出允许值。')
    // Merge at the persistence boundary, not against a renderer's stale full copy.
    return this.save({ ...this.value, ...parsed.data })
  }
  save(input: unknown) {
    const parsed = schema.safeParse(migrateMetadataLanguages(input))
    if (!parsed.success) throw new UserError('请检查设置范围，部分选项超出允许值。')
    try {
      writeFileSync(this.path + '.tmp', JSON.stringify(parsed.data, null, 2))
      renameSync(this.path + '.tmp', this.path)
    } catch {
      throw new UserError('设置未保存，请检查磁盘空间和目录权限。')
    }
    this.value = parsed.data
    return this.value
  }
}

export function subtitleOptions(p: Preferences) {
  const backColor =
    p.subBgOpacity > 0
      ? `#${Math.round((p.subBgOpacity / 100) * 255)
          .toString(16)
          .toUpperCase()
          .padStart(2, '0')}000000`
      : '#00000000'
  return {
    'sub-font': p.font,
    'sub-font-size': p.size,
    'sub-color': p.color,
    'sub-outline-size': p.outline,
    'sub-pos': p.position,
    'sub-ass-override': p.overrideAss ? 'force' : 'no',
    'sub-shadow-offset': p.subShadow,
    'sub-spacing': p.subLineSpacing,
    'sub-scale': p.subScale,
    'sub-back-color': backColor,
  }
}

export function playerOptions(p: Preferences, dirs?: PlayerDirs) {
  const options: Record<string, string | number> = {
    ...subtitleOptions(p),
    hwdec: p.hwdec,
    speed: p.speed,
    'cache-secs': p.cacheSeconds,
    'demuxer-max-bytes': p.cacheMB * 1024 * 1024,
    'demuxer-max-back-bytes': Math.floor(p.cacheMB / 3) * 1024 * 1024,
    'volume-max': p.volumeMax,
    'network-timeout': 15,
  }

  if (p.gpuShaderCache && dirs?.shaderCacheDir) {
    options['gpu-shader-cache'] = 'yes'
    options['gpu-shader-cache-dir'] = dirs.shaderCacheDir
    options['icc-cache-dir'] = dirs.shaderCacheDir
  }
  if (p.cacheOnDisk && dirs?.diskCacheDir) {
    options['cache-on-disk'] = 'yes'
    options['demuxer-cache-dir'] = dirs.diskCacheDir
  }
  if (p.cachePauseInitial) {
    options['cache-pause-initial'] = 'yes'
    options['cache-pause-wait'] = p.cachePauseWait
  }
  if (p.fastProbe) {
    options['demuxer-lavf-probesize'] = 4000000
    options['demuxer-lavf-analyzeduration'] = 2
  }
  if (p.gpuApi !== 'auto') options['gpu-api'] = p.gpuApi

  if (p.renderPreset === 'fast') {
    options.profile = 'fast'
  } else if (p.renderPreset === 'high-quality') {
    options.scale = p.scaleAlg
    options.cscale = p.scaleAlg
    options.dscale = 'mitchell'
    options['scale-antiring'] = 0.6
    options['dither-depth'] = 'auto'
  } else if (p.scaleAlg !== 'spline36') {
    options.scale = p.scaleAlg
  }
  if (p.deinterlace !== 'no') options.deinterlace = p.deinterlace
  if (p.iccProfileAuto) options['icc-profile-auto'] = 'yes'
  if (p.audioPassthrough) options['audio-spdif'] = 'ac3,eac3,dts,dts-hd,truehd'
  if (p.audioChannels === 'stereo') options['audio-channels'] = 'stereo'
  if (!p.audioPitchCorrection) options['audio-pitch-correction'] = 'no'
  options['sub-auto'] = p.subAutoMode
  options['sub-codepage'] = p.subCodepage
  if (p.subAutoMode !== 'no') options['sub-file-paths'] = 'sub;subs;subtitles;Sub;Subs'
  if (p.deband || p.renderPreset === 'high-quality') options.deband = 'yes'

  if (p.videoSync === 'display-resample') {
    options['video-sync'] = 'display-resample'
    if (p.interpolation) {
      options.interpolation = 'yes'
      options.tscale = 'oversample'
    }
  }

  if (p.hdrPassthrough) options['target-colorspace-hint'] = 'yes'
  if (p.toneMapping !== 'auto') options['tone-mapping'] = p.toneMapping
  if (!p.hdrComputePeak) options['hdr-compute-peak'] = 'no'
  options['gamut-mapping-mode'] = 'perceptual'

  if (p.audioExclusive) {
    options['audio-exclusive'] = 'yes'
  } else if (p.audioNormalize === 'normal') {
    options.af = 'lavfi=[loudnorm=I=-16:TP=-1.5:LRA=11]'
  } else if (p.audioNormalize === 'night') {
    options.af =
      'lavfi=[acompressor=threshold=-20dB:ratio=4:attack=5:release=150,loudnorm=I=-16:TP=-1.5:LRA=7]'
  }

  const validShaders = p.glslShaders.filter(
    (v) => !/[\r\n\0]/.test(v) && /\.(glsl|hook)$/i.test(v) && existsSync(v),
  )
  if (validShaders.length > 0) options['glsl-shaders'] = validShaders.join(';')

  if (dirs?.screenshotDir) {
    options['screenshot-directory'] = dirs.screenshotDir
    options['screenshot-format'] = 'png'
  }

  const baseArgs = Object.entries(options).map(([name, value]) => '--' + name + '=' + value)
  const safeExtra = (p.expertMpvArgs ?? []).filter((line) => {
    const res = parseExpertArgLines(line)
    return res.blocked.length === 0 && res.valid.length === 1
  })
  return [...baseArgs, ...safeExtra]
}
