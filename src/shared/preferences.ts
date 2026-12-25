import type { MetadataLanguages } from './metadataLanguages'
export type SkipMode = 'off' | 'ask' | 'auto'
export type HwdecMode = 'auto-safe' | 'd3d11va' | 'd3d11va-copy' | 'no'
export type GpuApi = 'auto' | 'd3d11' | 'vulkan'
export type RenderPreset = 'fast' | 'balanced' | 'high-quality'
export type VideoSyncMode = 'audio' | 'display-resample'
export type ToneMapping = 'auto' | 'bt.2446a' | 'spline' | 'st2094-40' | 'hable'
export type AudioNormalize = 'off' | 'normal' | 'night'
export type CacheProfile = 'balanced' | 'fast-start' | 'high-bitrate' | 'weak-network' | 'custom'
export type ScenePreset = 'default' | 'cinema' | 'anime' | 'night'
export type ClickAction = 'pause' | 'toggle-hud' | 'none'
export type DoubleClickAction = 'fullscreen' | 'pause' | 'none'
export type WheelAction = 'volume' | 'seek' | 'speed' | 'none'
export type StartWindowMode = 'last' | 'window' | 'fullscreen'
export type MinimizeBehavior = 'continue' | 'pause' | 'mini'
export type EndAction = 'next' | 'stop' | 'close' | 'loop'
export type RemotePreviewMode = 'auto' | 'bif-only' | 'off'
export type AudioLang = '' | 'zho' | 'eng' | 'jpn'
export type SubLang = '' | 'off' | 'zho' | 'eng' | 'jpn'
export type HudStyle = 'standard' | 'minimal'
export type HudThemeMode = 'follow' | 'light' | 'dark'
export type ThemeMode = 'system' | 'light' | 'dark'
export type AccentColor = 'orange' | 'blue' | 'indigo' | 'emerald' | 'rose'
export type HomeLayoutPref = 'wide' | 'split' | 'compact'
export type ShelfArtworkPref = 'poster' | 'backdrop'
export type CardRadiusPref = 'sharp' | 'standard' | 'round'
export type InstanceMode = 'single' | 'multi'
export type ScaleAlg = 'bilinear' | 'spline36' | 'mitchell' | 'ewa_lanczossharp'
export type DeinterlaceMode = 'no' | 'auto' | 'yes'
export type AudioChannelMode = 'auto' | 'stereo'
export type SubAutoMode = 'fuzzy' | 'exact' | 'no'
export type SubCodepage = 'auto' | 'utf-8' | 'gb18030' | 'big5' | 'shift_jis'
export type SubBorderStyle = 'outline-and-shadow' | 'background-box' | 'opaque-box'
export type SubAlignX = 'left' | 'center' | 'right'
export type SubtitleFontPreset = { family: string; label: string; cjk?: boolean }
export type SubtitleStylePreset = { id: string; name: string; patch: Partial<Preferences> }
export type AutoProfileRulePref = {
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
    sourceKind?: ('emby' | 'fixed' | 'removable' | 'cloud-mount')[]
  }
  apply: Partial<{
    hwdec: HwdecMode
    renderPreset: RenderPreset
    deband: boolean
    interpolation: boolean
    toneMapping: ToneMapping
    glslShaders: string[]
    cacheProfile: CacheProfile
  }>
}

export type Preferences = {
  // Existing Phase 4 fields (unchanged defaults)
  autoplay: boolean
  speed: number
  hwdec: HwdecMode
  intro: SkipMode
  credits: SkipMode
  introSeconds: number
  creditsSeconds: number
  font: string
  size: number
  color: string
  outline: number
  position: number
  overrideAss: boolean
  cacheMB: number
  cacheSeconds: number

  // 5.1 Controls & Window
  seekForwardSeconds: number
  seekBackwardSeconds: number
  holdDelayMs: number
  holdSpeed: number
  singleClick: ClickAction
  doubleClick: DoubleClickAction
  wheelAction: WheelAction
  hudHideDelayMs: number
  rememberWindow: boolean
  startWindowMode: StartWindowMode
  minimizeBehavior: MinimizeBehavior
  resumeRewindSeconds: number
  endAction: EndAction
  remotePreview: RemotePreviewMode

  // 5.2 Audio/Sub Language & Memory
  preferredAudioLang: AudioLang
  preferredSubLang: SubLang
  rememberPerSeries: boolean
  subShadow: number
  subBgOpacity: number
  subLineSpacing: number
  subScale: number
  subBold: boolean
  subItalic: boolean
  subOpacity: number
  subOutlineColor: string
  subShadowColor: string
  subBgColor: string
  subBorderStyle: SubBorderStyle
  subBlur: number
  subRowSpacing: number
  subAlignX: SubAlignX
  subMarginY: number

  // 5.3 Network & Cache Performance
  cacheProfile: CacheProfile
  cacheOnDisk: boolean
  cachePauseInitial: boolean
  cachePauseWait: number
  fastProbe: boolean
  gpuShaderCache: boolean

  // 5.4 Quality, Performance, HDR & Audio
  gpuApi: GpuApi
  renderPreset: RenderPreset
  videoSync: VideoSyncMode
  interpolation: boolean
  deband: boolean
  hdrPassthrough: boolean
  toneMapping: ToneMapping
  hdrComputePeak: boolean
  audioExclusive: boolean
  audioNormalize: AudioNormalize
  volumeMax: number

  // 5.5 HUD Appearance & Experience
  theme: ThemeMode
  glassClarity: number
  reduceTransparency: boolean
  accentColor: AccentColor
  ambientStrength: number
  homeLayout: HomeLayoutPref
  shelfArtwork: ShelfArtworkPref
  cardRadius: CardRadiusPref
  reduceMotion: boolean
  autoFolderPlaylist: boolean
  instanceMode: InstanceMode
  tmdbBaseUrl: string
  tmdbImageBaseUrl: string
  tmdbLanguage: string
  tmdbMetadataLanguages: MetadataLanguages
  tmdbReadNfo: boolean
  tmdbWriteNfo: boolean
  hudStyle: HudStyle
  hudTheme: HudThemeMode
  hudOpacity: number
  hudPanelOpacity: number
  hudScrim: boolean
  hideControlsOnPause: boolean
  showTopTitle: boolean
  liftSubtitlesWithHud: boolean

  // 5.6 Advanced Rendering & Scene Presets
  glslShaders: string[]
  scenePreset: ScenePreset
  scaleAlg: ScaleAlg
  deinterlace: DeinterlaceMode
  iccProfileAuto: boolean
  audioPassthrough: boolean
  audioChannels: AudioChannelMode
  audioPitchCorrection: boolean
  subAutoMode: SubAutoMode
  subCodepage: SubCodepage
  expertMpvArgs: string[]
  autoProfiles: AutoProfileRulePref[]
}

export const defaults: Preferences = {
  autoplay: true,
  speed: 1,
  hwdec: 'auto-safe',
  intro: 'ask',
  credits: 'ask',
  introSeconds: 0,
  creditsSeconds: 0,
  font: 'Microsoft YaHei',
  size: 38,
  color: '#FFFFFF',
  outline: 1.5,
  position: 100,
  overrideAss: false,
  cacheMB: 150,
  cacheSeconds: 120,

  seekForwardSeconds: 10,
  seekBackwardSeconds: 10,
  holdDelayMs: 350,
  holdSpeed: 2,
  singleClick: 'pause',
  doubleClick: 'fullscreen',
  wheelAction: 'volume',
  hudHideDelayMs: 2600,
  rememberWindow: true,
  startWindowMode: 'last',
  minimizeBehavior: 'continue',
  resumeRewindSeconds: 0,
  endAction: 'next',
  remotePreview: 'auto',

  preferredAudioLang: '',
  preferredSubLang: '',
  rememberPerSeries: true,
  subShadow: 0,
  subBgOpacity: 0,
  subLineSpacing: 0,
  subScale: 1,
  subBold: false,
  subItalic: false,
  subOpacity: 100,
  subOutlineColor: '#000000',
  subShadowColor: '#000000',
  subBgColor: '#000000',
  subBorderStyle: 'outline-and-shadow',
  subBlur: 0,
  subRowSpacing: 0,
  subAlignX: 'center',
  subMarginY: 34,

  cacheProfile: 'balanced',
  cacheOnDisk: false,
  cachePauseInitial: false,
  cachePauseWait: 2,
  fastProbe: false,
  gpuShaderCache: true,

  gpuApi: 'auto',
  renderPreset: 'balanced',
  videoSync: 'audio',
  interpolation: false,
  deband: false,
  hdrPassthrough: false,
  toneMapping: 'auto',
  hdrComputePeak: true,
  audioExclusive: false,
  audioNormalize: 'off',
  volumeMax: 100,

  theme: 'system',
  glassClarity: 90,
  reduceTransparency: false,
  accentColor: 'orange',
  ambientStrength: 55,
  homeLayout: 'wide',
  shelfArtwork: 'poster',
  cardRadius: 'standard',
  reduceMotion: false,
  autoFolderPlaylist: true,
  instanceMode: 'single',
  tmdbBaseUrl: 'https://api.themoviedb.org/3',
  tmdbImageBaseUrl: 'https://image.tmdb.org/t/p',
  tmdbLanguage: 'zh-CN',
  tmdbMetadataLanguages: { title: 'zh-CN', overview: 'zh-CN' },
  tmdbReadNfo: true,
  tmdbWriteNfo: false,
  hudStyle: 'standard',
  hudTheme: 'follow',
  hudOpacity: 62,
  hudPanelOpacity: 86,
  hudScrim: false,
  hideControlsOnPause: false,
  showTopTitle: true,
  liftSubtitlesWithHud: false,

  glslShaders: [],
  scenePreset: 'default',
  scaleAlg: 'spline36',
  deinterlace: 'no',
  iccProfileAuto: false,
  audioPassthrough: false,
  audioChannels: 'auto',
  audioPitchCorrection: true,
  subAutoMode: 'fuzzy',
  subCodepage: 'auto',
  expertMpvArgs: [],
  autoProfiles: [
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
  ],
}

export const presetSubtitleFonts: readonly SubtitleFontPreset[] = [
  { family: 'Microsoft YaHei', label: '微软雅黑', cjk: true },
  { family: 'Microsoft YaHei UI', label: '微软雅黑 UI', cjk: true },
  { family: 'DengXian', label: '等线', cjk: true },
  { family: 'SimHei', label: '黑体', cjk: true },
  { family: 'SimSun', label: '宋体', cjk: true },
  { family: 'NSimSun', label: '新宋体', cjk: true },
  { family: 'KaiTi', label: '楷体', cjk: true },
  { family: 'FangSong', label: '仿宋', cjk: true },
  { family: 'STSong', label: '华文宋体', cjk: true },
  { family: 'STKaiti', label: '华文楷体', cjk: true },
  { family: 'STFangsong', label: '华文仿宋', cjk: true },
  { family: 'Microsoft JhengHei', label: '微软正黑体', cjk: true },
  { family: 'Noto Sans SC', label: '思源黑体 Noto', cjk: true },
  { family: 'Noto Serif SC', label: '思源宋体 Noto', cjk: true },
  { family: 'Source Han Sans SC', label: '思源黑体', cjk: true },
  { family: 'Source Han Serif SC', label: '思源宋体', cjk: true },
  { family: 'Yu Gothic', label: '游ゴシック', cjk: true },
  { family: 'Meiryo', label: 'Meiryo', cjk: true },
  { family: 'Segoe UI', label: 'Segoe UI' },
  { family: 'Arial', label: 'Arial' },
  { family: 'Verdana', label: 'Verdana' },
  { family: 'Trebuchet MS', label: 'Trebuchet MS' },
  { family: 'Georgia', label: 'Georgia' },
  { family: 'Times New Roman', label: 'Times New Roman' },
  { family: 'Consolas', label: 'Consolas' },
  { family: 'sans-serif', label: '系统默认' },
  { family: 'serif', label: '系统默认衬线' },
]
export const fonts = presetSubtitleFonts.map((f) => f.family)
export const colors = [
  '#FFFFFF',
  '#F2F4F8',
  '#FFE48C',
  '#FFD43B',
  '#A7E6FF',
  '#B4F5CC',
  '#FFBBC3',
  '#FFB36B',
] as const
export const outlineColors = ['#000000', '#1E2430', '#102340', '#2B1A12', '#FFFFFF'] as const
export const subtitleStyleDefaults: Pick<
  Preferences,
  | 'font'
  | 'size'
  | 'color'
  | 'outline'
  | 'position'
  | 'subShadow'
  | 'subBgOpacity'
  | 'subLineSpacing'
  | 'subScale'
  | 'subBold'
  | 'subItalic'
  | 'subOpacity'
  | 'subOutlineColor'
  | 'subShadowColor'
  | 'subBgColor'
  | 'subBorderStyle'
  | 'subBlur'
  | 'subRowSpacing'
  | 'subAlignX'
  | 'subMarginY'
  | 'overrideAss'
> = {
  font: defaults.font,
  size: defaults.size,
  color: defaults.color,
  outline: defaults.outline,
  position: defaults.position,
  subShadow: defaults.subShadow,
  subBgOpacity: defaults.subBgOpacity,
  subLineSpacing: defaults.subLineSpacing,
  subScale: defaults.subScale,
  subBold: defaults.subBold,
  subItalic: defaults.subItalic,
  subOpacity: defaults.subOpacity,
  subOutlineColor: defaults.subOutlineColor,
  subShadowColor: defaults.subShadowColor,
  subBgColor: defaults.subBgColor,
  subBorderStyle: defaults.subBorderStyle,
  subBlur: defaults.subBlur,
  subRowSpacing: defaults.subRowSpacing,
  subAlignX: defaults.subAlignX,
  subMarginY: defaults.subMarginY,
  overrideAss: defaults.overrideAss,
}
export const subtitleStylePresets: readonly SubtitleStylePreset[] = [
  {
    id: 'classic',
    name: '影院经典',
    patch: {
      font: 'Microsoft YaHei',
      size: 38,
      subScale: 1,
      subBold: false,
      subItalic: false,
      color: '#FFFFFF',
      subOpacity: 100,
      outline: 1.5,
      subOutlineColor: '#000000',
      subBlur: 0,
      subShadow: 1,
      subShadowColor: '#000000',
      subBorderStyle: 'outline-and-shadow',
      subBgColor: '#000000',
      subBgOpacity: 0,
      subLineSpacing: 0,
      subRowSpacing: 0,
      subAlignX: 'center',
      position: 98,
      subMarginY: 34,
    },
  },
  {
    id: 'cinema-gold',
    name: '暖黄胶片',
    patch: {
      font: 'Source Han Serif SC',
      size: 40,
      subScale: 1,
      subBold: true,
      subItalic: false,
      color: '#FFE48C',
      subOpacity: 100,
      outline: 2,
      subOutlineColor: '#1E160A',
      subBlur: 0.5,
      subShadow: 2,
      subShadowColor: '#000000',
      subBorderStyle: 'outline-and-shadow',
      subBgColor: '#000000',
      subBgOpacity: 0,
      subLineSpacing: 0.5,
      subRowSpacing: 2,
      subAlignX: 'center',
      position: 96,
      subMarginY: 38,
    },
  },
  {
    id: 'box-contrast',
    name: '黑底高对比',
    patch: {
      font: 'Microsoft YaHei',
      size: 36,
      subScale: 1,
      subBold: true,
      subItalic: false,
      color: '#FFFFFF',
      subOpacity: 100,
      outline: 0,
      subOutlineColor: '#000000',
      subBlur: 0,
      subShadow: 0,
      subShadowColor: '#000000',
      subBorderStyle: 'background-box',
      subBgColor: '#000000',
      subBgOpacity: 72,
      subLineSpacing: 0.5,
      subRowSpacing: 2,
      subAlignX: 'center',
      position: 96,
      subMarginY: 36,
    },
  },
  {
    id: 'anime-clean',
    name: '清透轻描',
    patch: {
      font: 'Noto Sans SC',
      size: 36,
      subScale: 1,
      subBold: false,
      subItalic: false,
      color: '#F2F4F8',
      subOpacity: 96,
      outline: 1,
      subOutlineColor: '#1E2430',
      subBlur: 0.5,
      subShadow: 1.5,
      subShadowColor: '#000000',
      subBorderStyle: 'outline-and-shadow',
      subBgColor: '#000000',
      subBgOpacity: 0,
      subLineSpacing: 0.5,
      subRowSpacing: 0,
      subAlignX: 'center',
      position: 98,
      subMarginY: 30,
    },
  },
  {
    id: 'large-comfort',
    name: '大字护眼',
    patch: {
      font: 'Microsoft YaHei UI',
      size: 46,
      subScale: 1.1,
      subBold: true,
      subItalic: false,
      color: '#FFF6D6',
      subOpacity: 100,
      outline: 2,
      subOutlineColor: '#141821',
      subBlur: 0.5,
      subShadow: 1.5,
      subShadowColor: '#000000',
      subBorderStyle: 'outline-and-shadow',
      subBgColor: '#000000',
      subBgOpacity: 0,
      subLineSpacing: 1,
      subRowSpacing: 4,
      subAlignX: 'center',
      position: 95,
      subMarginY: 42,
    },
  },
]
export const accentColors: readonly AccentColor[] = ['orange', 'blue', 'indigo', 'emerald', 'rose']

export const seekStepOptions = [5, 10, 15, 30, 60] as const
export const holdDelayOptions = [200, 350, 500, 650, 800] as const
export const holdSpeedOptions = [1.5, 2, 2.5, 3, 4] as const
export const hudHideDelayOptions = [1500, 2600, 4000, 6000, 10000] as const
export const resumeRewindOptions = [0, 3, 5, 10, 15] as const
export const cacheMBOptions = [64, 150, 256, 512, 1024] as const
export const cacheSecondsOptions = [15, 30, 60, 120, 300, 600] as const
export const cachePauseWaitOptions = [0, 1, 2, 3, 5] as const
export const subShadowOptions = [0, 1, 2, 3] as const
export const subBgOpacityOptions = [0, 35, 60, 80] as const
export const subLineSpacingOptions = [0, 4, 8, 12] as const
export const subScaleOptions = [0.75, 0.9, 1, 1.15, 1.3] as const
export const volumeMaxOptions = [100, 130, 150] as const
export const hudOpacityOptions = [25, 45, 62, 80] as const
export const speedOptions = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4] as const

export const langOptions: { value: SubLang; label: string }[] = [
  { value: '', label: '默认（跟随片源）' },
  { value: 'off', label: '关闭字幕' },
  { value: 'zho', label: '中文' },
  { value: 'eng', label: '英语' },
  { value: 'jpn', label: '日语' },
]

export const audioLangOptions: { value: AudioLang; label: string }[] = [
  { value: '', label: '默认（跟随片源）' },
  { value: 'zho', label: '中文' },
  { value: 'eng', label: '英语' },
  { value: 'jpn', label: '日语' },
]

export const cacheProfiles: Record<
  Exclude<CacheProfile, 'custom'>,
  { label: string; cacheMB: number; cacheSeconds: number; cachePauseInitial: boolean; cachePauseWait: number; fastProbe: boolean; cacheOnDisk: boolean }
> = {
  'fast-start': {
    label: '极速启动',
    cacheMB: 64,
    cacheSeconds: 30,
    cachePauseInitial: false,
    cachePauseWait: 0,
    fastProbe: true,
    cacheOnDisk: false,
  },
  balanced: {
    label: '均衡默认',
    cacheMB: 150,
    cacheSeconds: 120,
    cachePauseInitial: false,
    cachePauseWait: 2,
    fastProbe: false,
    cacheOnDisk: false,
  },
  'high-bitrate': {
    label: '高码率原盘',
    cacheMB: 512,
    cacheSeconds: 300,
    cachePauseInitial: true,
    cachePauseWait: 2,
    fastProbe: false,
    cacheOnDisk: true,
  },
  'weak-network': {
    label: '弱网络防卡',
    cacheMB: 256,
    cacheSeconds: 600,
    cachePauseInitial: true,
    cachePauseWait: 5,
    fastProbe: false,
    cacheOnDisk: true,
  },
}

export const scenePresets: Record<
  ScenePreset,
  {
    label: string
    detail: string
    patch: Partial<Preferences>
  }
> = {
  default: {
    label: '默认均衡',
    detail: '兼顾清晰度与核显功耗',
    patch: {
      renderPreset: 'balanced',
      videoSync: 'audio',
      interpolation: false,
      deband: false,
      audioNormalize: 'off',
      toneMapping: 'auto',
    },
  },
  cinema: {
    label: '影院画质',
    detail: '高质量缩放、帧同步与轻量去色带',
    patch: {
      renderPreset: 'high-quality',
      videoSync: 'display-resample',
      interpolation: false,
      deband: true,
      audioNormalize: 'off',
      toneMapping: 'spline',
    },
  },
  anime: {
    label: '动画追番',
    detail: '去色带抑制断层，适合搭配 Anime4K',
    patch: {
      renderPreset: 'high-quality',
      videoSync: 'display-resample',
      interpolation: true,
      deband: true,
      audioNormalize: 'off',
    },
  },
  night: {
    label: '夜间静音',
    detail: '压制爆炸声、增强人声对白',
    patch: {
      renderPreset: 'balanced',
      audioExclusive: false,
      audioNormalize: 'night',
    },
  },
}

export type Segment = { kind: 'intro' | 'credits'; start: number; end: number }
