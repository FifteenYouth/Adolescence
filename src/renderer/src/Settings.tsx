import type { VideoSettingsSection } from '../../shared/types'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Clapperboard,
  SlidersHorizontal,
  Sparkles,
  Moon,
  Captions,
  Check,
  ChevronDown,
  Cpu,
  FastForward,
  FolderOpen,
  HardDrive,
  MonitorPlay,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Volume2,
  Wifi,
  X,
} from 'lucide-react'
import { ChoiceMenu } from './ChoiceMenu'
import { SubtitleFontPicker } from './SubtitleFontPicker'
import { LocalFoldersSettings } from './LocalFoldersSettings'
import { flushScrapeSettings, LocalScrapeSettings } from './LocalScrapeSettings'
import { AutoProfilesSettings } from './AutoProfilesSettings'
import { PreferenceEdits } from './preferenceEdits'
import { UpdateSettings } from './UpdateSettings'
import {
  accentColors,
  audioLangOptions,
  cacheMBOptions,
  cachePauseWaitOptions,
  cacheProfiles,
  cacheSecondsOptions,
  colors,
  defaults,
  holdDelayOptions,
  holdSpeedOptions,
  hudHideDelayOptions,
  langOptions,
  outlineColors,
  resumeRewindOptions,
  scenePresets,
  seekStepOptions,
  speedOptions,
  subtitleStyleDefaults,
  subtitleStylePresets,
  volumeMaxOptions,
  type AccentColor,
  type AudioLang,
  type AudioChannelMode,
  type CacheProfile,
  type CardRadiusPref,
  type ClickAction,
  type DeinterlaceMode,
  type DoubleClickAction,
  type EndAction,
  type GpuApi,
  type HomeLayoutPref,
  type HudStyle,
  type HudThemeMode,
  type HwdecMode,
  type InstanceMode,
  type MinimizeBehavior,
  type Preferences,
  type RemotePreviewMode,
  type RenderPreset,
  type ScaleAlg,
  type ScenePreset,
  type ShelfArtworkPref,
  type SkipMode,
  type StartWindowMode,
  type SubAlignX,
  type SubAutoMode,
  type SubBorderStyle,
  type SubCodepage,
  type SubLang,
  type ThemeMode,
  type ToneMapping,
  type VideoSyncMode,
  type WheelAction,
} from '../../shared/preferences'
import { accentPalette, applyAppearance, resolveTheme } from './theme'
import icon from '../../../prototype/assets/adolescence-128.png'
import './settings.css'

type SettingsJump = { section: VideoSettingsSection; id: number }

export type SettingsTab =
  | 'appearance'
  | 'folders'
  | 'scrape'
  | 'playback'
  | 'video'
  | 'audio'
  | 'subtitle'
  | 'segments'
  | 'network'
  | 'profiles'
  | 'about'

function buildSections(mode: 'emby' | 'local' | 'connect' | 'player') {
  const showFolders = mode === 'local' || mode === 'connect'
  const list: readonly [SettingsTab, string, typeof Palette][] = [
    ['appearance', '外观', Palette],
    ...(showFolders ? ([['folders', '文件夹', FolderOpen]] as [SettingsTab, string, typeof Palette][]) : []),
    ...(mode === 'local' ? ([['scrape', '元数据刮削', Sparkles]] as [SettingsTab, string, typeof Palette][]) : []),
    ['playback', '播放与操作', MonitorPlay],
    ['video', '视频与性能', Cpu],
    ['audio', '音频', Volume2],
    ['subtitle', '字幕', Captions],
    ['segments', '片头与片尾', FastForward],
    ['network', '网络与缓存', HardDrive],
    ['profiles', '配置档与高级', SlidersHorizontal],
    ['about', '关于与更新', RefreshCw],
  ]
  return list
}

const sceneKeys = ['default', 'cinema', 'anime', 'night'] as const
const cacheProfileKeys = [
  'fast-start',
  'balanced',
  'high-bitrate',
  'weak-network',
  'custom',
] as const
const cacheProfileLabels = ['极速启动', '均衡默认', '高码率原盘', '弱网络防卡', '自定义']
const colorLabels = ['白色', '柔白', '浅黄', '亮金', '天蓝', '薄荷绿', '浅粉', '暖橙']
const outlineColorLabels = ['纯黑', '深灰蓝', '深海蓝', '深褐', '纯白']
const subBgColorOptions = ['#000000', '#111622', '#202634', '#2A1D12'] as const
const subBgColorLabels = ['纯黑', '深夜蓝', '石板灰', '深咖']
const maxShaders = 8

function isLightHex(hex: string): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return true
  const lum = (Number.parseInt(m[1], 16) * 299 + Number.parseInt(m[2], 16) * 587 + Number.parseInt(m[3], 16) * 114) / 1000
  return lum >= 150
}

function hexToRgba(hex: string, opacityPercent: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return `rgba(0, 0, 0, ${opacityPercent / 100})`
  return `rgba(${Number.parseInt(m[1], 16)}, ${Number.parseInt(m[2], 16)}, ${Number.parseInt(m[3], 16)}, ${opacityPercent / 100})`
}

function ColorSwatches({
  title,
  value,
  swatches,
  labels,
  onChange,
}: {
  title: string
  value: string
  swatches: readonly string[]
  labels: string[]
  onChange: (hex: string) => void
}) {
  const upper = value.toUpperCase()
  return (
    <div className="pref-colors" role="group" aria-label={title}>
      {swatches.map((color, i) => {
        const selected = upper === color.toUpperCase()
        return (
          <button
            key={color}
            type="button"
            aria-label={labels[i] ?? color}
            aria-pressed={selected}
            style={{ backgroundColor: color, color: isLightHex(color) ? '#23242c' : '#fff' }}
            onClick={() => onChange(color.toUpperCase())}
          >
            {selected && <Check />}
          </button>
        )
      })}
      <label className="pref-color-custom" title={`自定义${title}`}>
        <input
          type="color"
          aria-label={`${title}自定义颜色`}
          value={/^#[0-9A-Fa-f]{6}$/.test(value) ? value : '#000000'}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
        />
        <span className="pref-color-hex">{upper}</span>
      </label>
    </div>
  )
}

function basename(path: string) {
  return path.split(/[\\/]/).pop() || path
}

function Row({ title, detail, children, jumpTarget }: { title: string; detail?: string; children?: ReactNode; jumpTarget?: VideoSettingsSection }) {
  return (
    <div className="pref-row" data-settings-section={jumpTarget}
      role={jumpTarget ? 'group' : undefined} aria-label={jumpTarget ? title : undefined}
      tabIndex={jumpTarget ? -1 : undefined}>
      <div>
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </div>
      {children}
    </div>
  )
}

function Choice<T extends number | string>({
  title,
  value,
  items,
  change,
  labels,
  disabled,
}: {
  title: string
  value: T
  items: readonly T[]
  change: (v: T) => void
  labels?: string[]
  disabled?: boolean
}) {
  const index = items.indexOf(value)
  const options = items.map((item, i) => ({
    value: String(i),
    content: <span>{labels?.[i] ?? item}</span>,
  }))
  const menu = (
    <div className="pref-choice pref-glass-choice">
      <ChoiceMenu
        name={'pref-' + title.replace(/[^a-z0-9]+/gi, '-')}
        label={title}
        value={String(index)}
        options={options}
        change={(selected) => change(items[Number(selected)])}
      >
        <span>{index >= 0 ? (labels?.[index] ?? value) : value}</span>
      </ChoiceMenu>
      <ChevronDown />
    </div>
  )
  if (!disabled) return menu
  return (
    <fieldset disabled className="pref-inline-field">
      {menu}
    </fieldset>
  )
}

function Toggle({
  title,
  on,
  change,
  disabled,
}: {
  title: string
  on: boolean
  change: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="pref-switch"
      role="switch"
      aria-checked={on}
      aria-label={title}
      disabled={disabled}
      onClick={change}
    >
      <i />
    </button>
  )
}

function Mode({
  title,
  value,
  change,
}: {
  title: string
  value: SkipMode
  change: (value: SkipMode) => void
}) {
  return (
    <div className="pref-modes" role="group" aria-label={title}>
      {(['off', 'ask', 'auto'] as const).map((m, i) => (
        <button key={m} type="button" aria-pressed={value === m} onClick={() => change(m)}>
          {['关闭', '提示', '自动'][i]}
        </button>
      ))}
    </div>
  )
}

function SecondsInput({ label, value, change, warn }: {
  label: string; value: number; change: (value: number) => void; warn: (message: string) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  return <input aria-label={label} type="number" min={0} max={600} step={1}
    value={draft} onChange={(e) => setDraft(e.target.value)}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    onBlur={() => {
      const n = Number(draft)
      if (!draft.trim() || !Number.isInteger(n) || n < 0 || n > 600) {
        setDraft(String(value))
        warn('时长应为 0 到 600 秒的整数，已保留原值。')
      } else if (n !== value) change(n)
    }} />
}

function emitAppearance(prefs: Preferences) {
  applyAppearance(prefs)
  window.dispatchEvent(new CustomEvent('adolescence-appearance', { detail: prefs }))
}

export function Settings({
  close,
  server,
  mode = 'emby',
  initialTab = 'appearance',
  jump,
  onAppearanceChanged,
}: {
  close: () => void
  server?: string
  mode?: 'emby' | 'local' | 'connect' | 'player'
  initialTab?: SettingsTab
  jump?: SettingsJump
  onAppearanceChanged?: (current: Preferences) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const edits = useRef<PreferenceEdits | null>(null)
  const closing = useRef(false)
  const cache = useQueryClient()
  const sections = buildSections(mode)
  const [tab, select] = useState<SettingsTab>(
    jump ? 'video' : sections.some(([id]) => id === initialTab) ? initialTab : 'appearance',
  )
  const [p, render] = useState<Preferences>(defaults)
  const [ready, loaded] = useState(false)
  const [busy, lock] = useState(false)
  const [saving, markSaving] = useState(false)
  const [notice, notify] = useState('')
  const [error, warn] = useState('')
  const [systemDark, setSystemDark] = useState(() => resolveTheme('system') === 'dark')
  const [subPreviewScene, setSubPreviewScene] = useState<'still' | 'dark' | 'light'>('still')
  const [subPreviewBilingual, setSubPreviewBilingual] = useState(true)


  // Each player-origin request is consumed once. Keep the existing modal and
  // pending autosaves, then navigate after the selected fieldset has mounted
  // and preferences are available (including a quick reopen).
  const pendingJump = useRef<SettingsJump | undefined>(undefined)
  useEffect(() => {
    pendingJump.current = jump
    if (jump) select('video')
  }, [jump])
  useEffect(() => {
    const target = pendingJump.current
    if (!target || tab !== 'video' || !ready || busy) return
    const row = dialog.current?.querySelector<HTMLElement>(`[data-settings-section="${target.section}"]`)
    if (!row) return
    pendingJump.current = undefined
    const control = row.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)')
    row.scrollIntoView({ block: 'center', behavior: 'instant' })
    const focusTarget = control ?? row
    focusTarget.focus({ preventScroll: true })
  }, [jump, tab, ready, busy])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => setSystemDark(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  const resolvedAppTheme = p.theme === 'system' ? (systemDark ? 'dark' : 'light') : p.theme
  const previewHudTheme = p.hudTheme === 'follow' ? resolvedAppTheme : p.hudTheme
  const hudSectionRef = useRef<HTMLHeadingElement>(null)
  const scrollToHudAfterTab = useRef(false)
  useEffect(() => {
    if (tab === 'appearance' && scrollToHudAfterTab.current) {
      scrollToHudAfterTab.current = false
      requestAnimationFrame(() => hudSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
    }
  }, [tab])

  useEffect(() => {
    let mounted = true, received = false
    const node = dialog.current!
    node.showModal()
    const writer = new PreferenceEdits(defaults, (patch) => window.desktop.savePreferences(patch),
      (next, pending) => { if (mounted) { render(next); markSaving(pending) } },
      (message) => { if (mounted) warn(message) })
    edits.current = writer
    const receive = (next: Preferences) => {
      if (!mounted) return
      received = true
      writer.receive(next)
      loaded(true)
    }
    const unsubscribe = window.desktop.onPreferencesChanged(receive)
    void window.desktop.preferences().then((next) => {
      if (!received) receive(next)
    }).catch(() => { if (mounted && !received) warn('无法读取设置，请重新打开。') })
    return () => {
      mounted = false
      unsubscribe()
      edits.current = null
      node.close()
    }
  }, [])

  const { theme, glassClarity, reduceTransparency, accentColor, ambientStrength, cardRadius,
    reduceMotion, homeLayout, shelfArtwork } = p
  useEffect(() => {
    if (!ready) return
    localStorage.setItem('home-layout', homeLayout)
    localStorage.setItem('home-artwork', shelfArtwork)
    emitAppearance(p)
    onAppearanceChanged?.(p)
  }, [ready, theme, glassClarity, reduceTransparency, accentColor, ambientStrength, cardRadius,
    reduceMotion, homeLayout, shelfArtwork])

  const set = (update: Preferences | ((current: Preferences) => Preferences)) => edits.current?.edit(update)
  const flush = async () => await edits.current?.flush() !== false
  async function dismiss() {
    if (busy || closing.current) return
    closing.current = true
    // Escape can close a native dialog before the active text field blurs.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    try {
      const [general, scraper] = await Promise.all([flush(), mode === 'local' ? flushScrapeSettings() : true])
      if (general && scraper) close()
    } finally { closing.current = false }
  }

  const change =
    <K extends keyof Preferences>(key: K) =>
    (value: Preferences[K]) => {
      set((old) => ({ ...old, [key]: value }))
      notify('')
      warn('')
    }

  const changeCacheField =
    <K extends keyof Preferences>(key: K) =>
    (value: Preferences[K]) => {
      set((old) => ({ ...old, [key]: value, cacheProfile: 'custom' }))
      notify('')
      warn('')
    }

  function applyCacheProfile(profile: CacheProfile) {
    if (profile === 'custom') {
      change('cacheProfile')('custom')
      return
    }
    const preset = cacheProfiles[profile]
    set((old) => ({
      ...old,
      cacheProfile: profile,
      cacheMB: preset.cacheMB,
      cacheSeconds: preset.cacheSeconds,
      cachePauseInitial: preset.cachePauseInitial,
      cachePauseWait: preset.cachePauseWait,
      fastProbe: preset.fastProbe,
      cacheOnDisk: preset.cacheOnDisk,
    }))
    notify(`已套用「${preset.label}」缓存策略`)
    warn('')
  }

  function applyScenePreset(presetKey: ScenePreset) {
    const preset = scenePresets[presetKey]
    set((old) => ({
      ...old,
      ...preset.patch,
      scenePreset: presetKey,
    }))
    notify(`已切换至「${preset.label}」预设`)
    warn('')
  }

  function addShader() {
    if (p.glslShaders.length >= maxShaders) {
      warn(`最多支持 ${maxShaders} 个 GLSL 着色器。`)
      return
    }
    void run(async () => {
      const selected = await window.desktop.selectShader()
      if (!selected) return
      if (p.glslShaders.includes(selected)) {
        notify('该着色器已在列表中')
        return
      }
      set((old) => {
        if (old.glslShaders.includes(selected) || old.glslShaders.length >= maxShaders) return old
        return { ...old, glslShaders: [...old.glslShaders, selected] }
      })
      notify('已添加着色器')
    })
  }

  function removeShader(path: string) {
    set((old) => ({ ...old, glslShaders: old.glslShaders.filter((item) => item !== path) }))
    notify('')
    warn('')
  }

  async function run(work: () => Promise<void>) {
    if (busy) return
    lock(true)
    warn('')
    notify('')
    try {
      await work()
    } catch (e) {
      warn(e instanceof Error ? e.message : '操作未完成。')
    } finally {
      lock(false)
    }
  }

  function range(
    key:
      | 'size'
      | 'outline'
      | 'position'
      | 'subShadow'
      | 'subBgOpacity'
      | 'subLineSpacing'
      | 'subScale'
      | 'subOpacity'
      | 'subBlur'
      | 'subRowSpacing'
      | 'subMarginY',
    title: string,
    min: number,
    max: number,
    step = 1,
    unit?: string,
  ) {
    const val = p[key]
    const display =
      key === 'subScale'
        ? `${Math.round(val * 100)}%`
        : unit !== undefined
          ? `${val}${unit}`
          : key === 'position' || key === 'subOpacity' || key === 'subBgOpacity'
            ? `${val}%`
            : `${val}`
    return (
      <Row title={title}>
        <div className="pref-range">
          <input
            aria-label={title}
            type="range"
            min={min}
            max={max}
            step={step}
            value={val}
            onChange={(e) => change(key)(+e.target.value)}
          />
          <output>{display}</output>
        </div>
      </Row>
    )
  }

  return (
    <dialog
      ref={dialog}
      className="pref-dialog"
      aria-label="设置"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) dismiss()
      }}
    >
      <nav className="pref-nav">
        <div>
          <img src={icon} alt="" />
          设置
        </div>
        {sections.map(([id, label, Icon]) => (
          <button
            key={label}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => {
              pendingJump.current = undefined
              select(id)
              notify('')
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
        <button
          type="button"
          className="pref-reset"
          disabled={!ready || busy}
          onClick={() => {
            set(defaults)
            warn('')
            notify('已恢复默认值')
          }}
        >
          <RotateCcw />
          恢复默认设置
        </button>
      </nav>
      <section className="pref-panel">
        <header>
          <h1>{sections.find(([id]) => id === tab)?.[1] ?? sections[0][1]}</h1>
          <button type="button" aria-label="关闭设置" disabled={busy} onClick={dismiss}>
            <X />
          </button>
        </header>
        <fieldset disabled={!ready || busy} className="pref-content" key={tab}>
          {tab === 'appearance' && (
            <>
              <h2>主题与色彩</h2>
              <div className="pref-group">
                <Row title="外观主题" detail="默认跟随 Windows 深浅色设置；更改会立即应用">
                  <div className="pref-modes" role="group" aria-label="外观主题">
                    {(
                      [
                        ['system', '跟随系统'],
                        ['light', '浅色'],
                        ['dark', '深色'],
                      ] as const satisfies readonly (readonly [ThemeMode, string])[]
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={p.theme === mode}
                        onClick={() => change('theme')(mode)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Row>
                <Row title="主题强调色" detail="应用于侧栏选中态、进度条与高亮元素">
                  <div className="pref-colors" role="group" aria-label="主题强调色">
                    {accentColors.map((color: AccentColor) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={accentPalette[color].label}
                        aria-pressed={p.accentColor === color}
                        style={{ backgroundColor: accentPalette[color].main }}
                        onClick={() => change('accentColor')(color)}
                      >
                        {p.accentColor === color && <Check />}
                      </button>
                    ))}
                  </div>
                </Row>
              </div>

              <h2>毛玻璃材质</h2>
              <div className="pref-group">
                <Row title="玻璃质感预设" detail="默认通透水晶，模拟原型页近透明液态玻璃">
                  <div className="pref-modes" role="group" aria-label="玻璃质感预设">
                    <button
                      type="button"
                      aria-pressed={!p.reduceTransparency && p.glassClarity >= 75}
                      onClick={() => {
                        set((old) => ({ ...old, glassClarity: 90, reduceTransparency: false }))
                        notify('')
                        warn('')
                      }}
                    >
                      通透水晶
                    </button>
                    <button
                      type="button"
                      aria-pressed={
                        !p.reduceTransparency && p.glassClarity >= 38 && p.glassClarity < 75
                      }
                      onClick={() => {
                        set((old) => ({ ...old, glassClarity: 55, reduceTransparency: false }))
                        notify('')
                        warn('')
                      }}
                    >
                      平衡柔雾
                    </button>
                    <button
                      type="button"
                      aria-pressed={!p.reduceTransparency && p.glassClarity < 38}
                      onClick={() => {
                        set((old) => ({ ...old, glassClarity: 20, reduceTransparency: false }))
                        notify('')
                        warn('')
                      }}
                    >
                      厚润磨砂
                    </button>
                  </div>
                </Row>
                <Row title="玻璃通透度" detail="数值越高越接近透明液态玻璃">
                  <div className="pref-range">
                    <input
                      aria-label="玻璃通透度"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      disabled={p.reduceTransparency}
                      value={p.glassClarity}
                      onChange={(e) => change('glassClarity')(+e.target.value)}
                    />
                    <output>{p.reduceTransparency ? '关闭' : `${p.glassClarity}%`}</output>
                  </div>
                </Row>
                <Row
                  title="减少透明度"
                  detail="关闭毛玻璃模糊并改用纯色底板，提升文字对比度"
                >
                  <Toggle
                    title="减少透明度"
                    on={p.reduceTransparency}
                    change={() => change('reduceTransparency')(!p.reduceTransparency)}
                  />
                </Row>
                <Row title="背景氛围光强度" detail="调整侧栏后方剧照色彩透出强度">
                  <div className="pref-range">
                    <input
                      aria-label="背景氛围光强度"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={p.ambientStrength}
                      onChange={(e) => change('ambientStrength')(+e.target.value)}
                    />
                    <output>{p.ambientStrength}%</output>
                  </div>
                </Row>
              </div>

              <h2>首页与片库排版</h2>
              <div className="pref-group">
                <Row title="首页布局" detail="与首页右上角布局菜单同步">
                  <div className="pref-modes" role="group" aria-label="首页布局">
                    {(
                      [
                        ['wide', '沉浸大图'],
                        ['split', '图文并排'],
                        ['compact', '仅片架'],
                      ] as const satisfies readonly (readonly [HomeLayoutPref, string])[]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={p.homeLayout === value}
                        onClick={() => change('homeLayout')(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Row>
                <Row title="片架封面" detail="与工具栏封面切换菜单同步">
                  <div className="pref-modes" role="group" aria-label="片架封面">
                    {(
                      [
                        ['poster', '竖版海报'],
                        ['backdrop', '横版剧照'],
                      ] as const satisfies readonly (readonly [ShelfArtworkPref, string])[]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={p.shelfArtwork === value}
                        onClick={() => change('shelfArtwork')(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Row>
                <Row title="卡片圆角" detail="调整海报、剧照与骨架屏圆角风格">
                  <div className="pref-modes" role="group" aria-label="卡片圆角">
                    {(
                      [
                        ['sharp', '利落'],
                        ['standard', '标准'],
                        ['round', '圆润'],
                      ] as const satisfies readonly (readonly [CardRadiusPref, string])[]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={p.cardRadius === value}
                        onClick={() => change('cardRadius')(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Row>
                <Row title="减弱界面动效" detail="关闭页面过渡、缩放与悬停动画">
                  <Toggle
                    title="减弱界面动效"
                    on={p.reduceMotion}
                    change={() => change('reduceMotion')(!p.reduceMotion)}
                  />
                </Row>
              </div>

              <h2 ref={hudSectionRef}>播放器外观</h2>
              <div
                className="hud-pref-preview"
                data-hud-theme={previewHudTheme}
                data-hud-scrim={p.hudScrim ? 'true' : 'false'}
                style={{
                  ['--preview-bar-alpha' as string]: String(p.hudOpacity / 100),
                  ['--preview-panel-alpha' as string]: String(p.hudPanelOpacity / 100),
                }}
                aria-hidden="true"
              >
                <div className="hud-pref-preview-scrim" />
                <div className="hud-pref-preview-title">
                  <strong>巴里·林登</strong>
                  <small>硬解 · 1080p · 内嵌字幕</small>
                </div>
                <div className="hud-pref-preview-panel">
                  <span>画面比例</span>
                  <div className="hud-pref-preview-pills">
                    <i className="is-active">自动</i>
                    <i>16:9</i>
                    <i>21:9</i>
                  </div>
                  <div className="hud-pref-preview-row">
                    <span>亮度</span>
                    <b />
                    <em>0</em>
                  </div>
                </div>
                <div className={`hud-pref-preview-dock ${p.hudStyle === 'minimal' ? 'is-minimal' : ''}`}>
                  <div className="hud-pref-preview-controls">
                    <i className="is-dot" />
                    <i className="is-play" />
                    <i className="is-dot" />
                  </div>
                  <div className="hud-pref-preview-seek">
                    <span>01:23</span>
                    <b />
                    <span>02:15</span>
                  </div>
                </div>
              </div>
              <div className="pref-group">
                <Row title="播放器主题" detail="可跟随应用外观，或单独固定播放器为浅色 / 深色">
                  <div className="pref-modes" role="group" aria-label="播放器主题">
                    {(
                      [
                        ['follow', '跟随应用'],
                        ['light', '浅色'],
                        ['dark', '深色'],
                      ] as const satisfies readonly (readonly [HudThemeMode, string])[]
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={p.hudTheme === mode}
                        onClick={() => change('hudTheme')(mode)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Row>
                <Row title="控制栏风格">
                  <Choice<HudStyle>
                    title="控制栏风格"
                    items={['standard', 'minimal']}
                    labels={['标准', '极简']}
                    value={p.hudStyle}
                    change={change('hudStyle')}
                  />
                </Row>
                <Row title="控制栏不透明度" detail="控制底部进度条、顶部工具栏与提示条的底色不透明度">
                  <div className="pref-range">
                    <input
                      aria-label="控制栏不透明度"
                      type="range"
                      min={15}
                      max={95}
                      step={1}
                      value={p.hudOpacity}
                      onChange={(e) => change('hudOpacity')(+e.target.value)}
                    />
                    <output>{p.hudOpacity}%</output>
                  </div>
                </Row>
                <Row title="菜单与详情不透明度" detail="控制画面与工具、音轨/字幕/队列、右键菜单及播放信息详情的底色不透明度">
                  <div className="pref-range">
                    <input
                      aria-label="菜单与详情不透明度"
                      type="range"
                      min={40}
                      max={98}
                      step={1}
                      value={p.hudPanelOpacity}
                      onChange={(e) => change('hudPanelOpacity')(+e.target.value)}
                    />
                    <output>{p.hudPanelOpacity}%</output>
                  </div>
                </Row>
                <Row title="边缘柔和暗幕" detail="控制栏显示时在顶部与底部叠加柔和暗色渐变，低不透明度下提升可读性">
                  <Toggle
                    title="边缘柔和暗幕"
                    on={p.hudScrim}
                    change={() => change('hudScrim')(!p.hudScrim)}
                  />
                </Row>
              </div>
            </>
          )}

          {tab === 'folders' && (
            <LocalFoldersSettings notify={notify} warn={warn} />
          )}

          {tab === 'scrape' && mode === 'local' && (
            <LocalScrapeSettings notify={notify} warn={warn} />
          )}

          {tab === 'playback' && (
            <>
              <h2>播放习惯</h2>
              <div className="pref-group">
                <Row title="自动连播" detail="本集结束后继续播放队列中的下一项">
                  <Toggle
                    title="默认自动连播"
                    on={p.autoplay}
                    change={() => change('autoplay')(!p.autoplay)}
                  />
                </Row>
                <Row title="同文件夹自动选集" detail="应用内拖放或 Ctrl+O 打开单个视频时自动载入同目录其余视频；从文件管理器打开只播放所选文件">
                  <Toggle
                    title="同文件夹自动选集"
                    on={p.autoFolderPlaylist}
                    change={() => change('autoFolderPlaylist')(!p.autoFolderPlaylist)}
                  />
                </Row>
                <Row title="命令行打开策略" detail="文件管理器或命令行打开视频始终复用主进程、只播放所选文件；以下多开选项仅适用于普通开发版启动">
                  <Choice<InstanceMode>
                    title="命令行打开策略"
                    items={['single', 'multi']}
                    labels={['单实例复用当前窗口', '允许开发版普通多开']}
                    value={p.instanceMode}
                    change={change('instanceMode')}
                  />
                </Row>
                <Row title="默认倍速" detail="立即应用到当前播放，并作为下次起播的默认值">
                  <Choice
                    title="默认倍速"
                    items={speedOptions}
                    value={p.speed}
                    change={change('speed')}
                    labels={speedOptions.map((v) => v + '×')}
                  />
                </Row>
                <Row title="续播回退" detail="继续观看时往前多回放几秒以衔接剧情">
                  <Choice
                    title="续播回退"
                    items={resumeRewindOptions}
                    value={p.resumeRewindSeconds}
                    change={change('resumeRewindSeconds')}
                    labels={resumeRewindOptions.map((n) => (n === 0 ? '不回退' : `${n} 秒`))}
                  />
                </Row>
                <Row title="播完动作">
                  <Choice<EndAction>
                    title="播完动作"
                    items={['next', 'stop', 'close', 'loop']}
                    labels={['下一集', '停止并留在该页', '关闭播放器', '循环播放']}
                    value={p.endAction}
                    change={change('endAction')}
                  />
                </Row>
              </div>

              <h2>播放器快捷键</h2>
              <div className="pref-group">
                <Row title="播放速度" detail="X / C 降低、提高一档；Z 恢复 1×。" />
                <Row title="保存截图" detail="Ctrl+E 保存无字幕原画；Ctrl+Alt+E 保存含字幕截图。" />
                <Row title="画面调色" detail="W / E 亮度、R / T 对比度、Y / U 饱和度：前者减、后者加。Alt+W / Alt+E 调整 Gamma（本应用）；Q 全部还原。" />
                <Row title="画面与声音" detail="Alt+K 旋转；Ctrl+Z 水平镜像；Ctrl+P 垂直翻转。↑ / ↓ 调整音量；M 静音。" />
              </div>

              <h2>跳转与长按</h2>
              <div className="pref-group">
                <Row title="快进秒数">
                  <Choice
                    title="快进秒数"
                    items={seekStepOptions}
                    value={p.seekForwardSeconds}
                    change={change('seekForwardSeconds')}
                    labels={seekStepOptions.map((n) => `${n} 秒`)}
                  />
                </Row>
                <Row title="快退秒数">
                  <Choice
                    title="快退秒数"
                    items={seekStepOptions}
                    value={p.seekBackwardSeconds}
                    change={change('seekBackwardSeconds')}
                    labels={seekStepOptions.map((n) => `${n} 秒`)}
                  />
                </Row>
                <Row title="长按触发延时" detail="按住方向键超过该时长后进入临时倍速">
                  <Choice
                    title="长按触发延时"
                    items={holdDelayOptions}
                    value={p.holdDelayMs}
                    change={change('holdDelayMs')}
                    labels={holdDelayOptions.map((n) => `${n} 毫秒`)}
                  />
                </Row>
                <Row title="长按临时倍速">
                  <Choice
                    title="长按临时倍速"
                    items={holdSpeedOptions}
                    value={p.holdSpeed}
                    change={change('holdSpeed')}
                    labels={holdSpeedOptions.map((v) => `${v}×`)}
                  />
                </Row>
              </div>

              <h2>鼠标与窗口</h2>
              <div className="pref-group">
                <Row title="单击画面">
                  <Choice<ClickAction>
                    title="单击画面"
                    items={['pause', 'toggle-hud', 'none']}
                    labels={['播放 / 暂停', '显示 / 隐藏控制栏', '无操作']}
                    value={p.singleClick}
                    change={change('singleClick')}
                  />
                </Row>
                <Row title="双击画面">
                  <Choice<DoubleClickAction>
                    title="双击画面"
                    items={['fullscreen', 'pause', 'none']}
                    labels={['切换全屏', '播放 / 暂停', '无操作']}
                    value={p.doubleClick}
                    change={change('doubleClick')}
                  />
                </Row>
                <Row title="滚轮操作">
                  <Choice<WheelAction>
                    title="滚轮操作"
                    items={['volume', 'seek', 'speed', 'none']}
                    labels={['调节音量', '快进 / 快退', '调整倍速', '无操作']}
                    value={p.wheelAction}
                    change={change('wheelAction')}
                  />
                </Row>
                <Row title="控制栏隐藏延时" detail="起播、续播时默认隐藏；移动鼠标后显示，并按此延时收起。">
                  <Choice
                    title="控制栏隐藏延时"
                    items={hudHideDelayOptions}
                    value={p.hudHideDelayMs}
                    change={change('hudHideDelayMs')}
                    labels={hudHideDelayOptions.map((n) => `${n / 1000} 秒`)}
                  />
                </Row>
                <Row title="记住窗口大小和位置">
                  <Toggle
                    title="记住窗口大小和位置"
                    on={p.rememberWindow}
                    change={() => change('rememberWindow')(!p.rememberWindow)}
                  />
                </Row>
                <Row title="起播窗口模式">
                  <Choice<StartWindowMode>
                    title="起播窗口模式"
                    items={['last', 'window', 'fullscreen']}
                    labels={['记住上次', '普通窗口', '全屏']}
                    value={p.startWindowMode}
                    change={change('startWindowMode')}
                  />
                </Row>
                <Row title="最小化行为">
                  <Choice<MinimizeBehavior>
                    title="最小化行为"
                    items={['continue', 'pause', 'mini']}
                    labels={['继续播放', '自动暂停', '切换迷你窗']}
                    value={p.minimizeBehavior}
                    change={change('minimizeBehavior')}
                  />
                </Row>
              </div>

              <h2>控制栏行为</h2>
              <div className="pref-group">
                <Row title="播放器主题与透明度" detail="控制深浅色、毛玻璃不透明度与边缘暗幕，实时预览效果">
                  <button
                    type="button"
                    className="pref-action"
                    onClick={() => {
                      scrollToHudAfterTab.current = true
                      select('appearance')
                      notify('')
                    }}
                  >
                    前往外观设置
                  </button>
                </Row>
                <Row title="暂停时自动隐藏控制栏">
                  <Toggle
                    title="暂停时自动隐藏控制栏"
                    on={p.hideControlsOnPause}
                    change={() => change('hideControlsOnPause')(!p.hideControlsOnPause)}
                  />
                </Row>
                <Row title="显示顶部片名">
                  <Toggle
                    title="显示顶部片名"
                    on={p.showTopTitle}
                    change={() => change('showTopTitle')(!p.showTopTitle)}
                  />
                </Row>
                <Row title="控制栏显示时上移字幕" detail="默认关闭，保持字幕原位；需要避让控制栏时可开启。">
                  <Toggle
                    title="控制栏显示时上移字幕"
                    on={p.liftSubtitlesWithHud}
                    change={() => change('liftSubtitlesWithHud')(!p.liftSubtitlesWithHud)}
                  />
                </Row>
              </div>
              <div className="pref-hint">
                <kbd>←</kbd>
                <kbd>→</kbd>点按快退 {p.seekBackwardSeconds} / 快进 {p.seekForwardSeconds} 秒，长按临时切换至 {p.holdSpeed}×
              </div>
            </>
          )}

          {tab === 'video' && (
            <>
              <h2>场景预设</h2>
              <div className="pref-scene-grid" role="group" aria-label="场景预设">
                {sceneKeys.map((key) => {
                  const Icon = { default: SlidersHorizontal, cinema: Clapperboard, anime: Sparkles, night: Moon }[key]
                  const preset = scenePresets[key]
                  const active = p.scenePreset === key
                  return (
                    <button
                      key={key}
                      type="button"
                      className="pref-scene-card"
                      aria-pressed={active}
                      onClick={() => applyScenePreset(key)}
                    >
                      <span className="pref-scene-head">
                        <Icon aria-hidden /><strong>{preset.label}</strong>
                        {active && <Check aria-hidden="true" />}
                      </span>
                      <small>{preset.detail}</small>
                    </button>
                  )
                })}
              </div>

              <h2>解码与渲染</h2>
              <p>解码、GPU 后端、画质、HDR 和着色器会立即保存，重新打开影片后生效（同一播放器进程内切集不会重新加载），不会中断当前播放。</p>
              <div className="pref-group">
                <Row
                  title="硬件解码"
                  jumpTarget="decoder"
                  detail="重新打开影片后生效。遇到花屏或兼容问题时可切换回拷或软解"
                >
                  <Choice<HwdecMode>
                    title="硬件解码"
                    items={['auto-safe', 'd3d11va', 'd3d11va-copy', 'no']}
                    labels={['自动安全', 'D3D11VA 零拷贝', 'D3D11VA 回拷', '关闭 · 软件解码']}
                    value={p.hwdec}
                    change={change('hwdec')}
                  />
                </Row>
                <Row title="GPU 渲染后端" detail="下次起播生效">
                  <Choice<GpuApi>
                    title="GPU 渲染后端"
                    items={['auto', 'd3d11', 'vulkan']}
                    labels={['自动选择', 'Direct3D 11', 'Vulkan']}
                    value={p.gpuApi}
                    change={change('gpuApi')}
                  />
                </Row>
                <Row title="渲染画质预设">
                  <Choice<RenderPreset>
                    title="渲染画质预设"
                    items={['fast', 'balanced', 'high-quality']}
                    labels={['省电核显', '均衡默认', '高画质影院']}
                    value={p.renderPreset}
                    change={change('renderPreset')}
                  />
                </Row>
                <Row
                  title="D 盘着色器磁盘缓存"
                  detail="缓存至 D 盘以减少重复编译 SPIR-V 耗时"
                >
                  <Toggle
                    title="D 盘着色器磁盘缓存"
                    on={p.gpuShaderCache}
                    change={() => change('gpuShaderCache')(!p.gpuShaderCache)}
                  />
                </Row>
              </div>

              <h2>帧同步与画质</h2>
              <div className="pref-group">
                <Row title="帧同步模式" detail="下次起播生效">
                  <Choice<VideoSyncMode>
                    title="帧同步模式"
                    items={['audio', 'display-resample']}
                    labels={['跟随音频', '显示器重采样']}
                    value={p.videoSync}
                    change={(value) => {
                      set((old) => ({
                        ...old,
                        videoSync: value,
                        interpolation: value === 'audio' ? false : old.interpolation,
                      }))
                      notify('')
                      warn('')
                    }}
                  />
                </Row>
                <Row
                  title="轻量补帧"
                  detail={
                    p.videoSync === 'display-resample'
                      ? '减少 24fps 影片在 60Hz/120Hz 屏幕上的抖动'
                      : '仅在「显示器重采样」模式下启用'
                  }
                >
                  <Toggle
                    title="轻量补帧"
                    disabled={p.videoSync !== 'display-resample'}
                    on={p.videoSync === 'display-resample' && p.interpolation}
                    change={() => change('interpolation')(!p.interpolation)}
                  />
                </Row>
                <Row
                  title="去色带"
                  detail={
                    p.renderPreset === 'high-quality'
                      ? '平滑暗部渐变与动画色阶断层（高画质影院预设下自动开启）'
                      : '平滑暗部渐变与动画色阶断层'
                  }
                >
                  <Toggle
                    title="去色带"
                    on={p.deband}
                    change={() => change('deband')(!p.deband)}
                  />
                </Row>
              </div>

              <h2>HDR 与色调映射</h2>
              <div className="pref-group">
                <Row title="HDR 屏幕直通" detail="在支持 HDR 的显示器上原生输出 PQ/HLG 信号">
                  <Toggle
                    title="HDR 屏幕直通"
                    on={p.hdrPassthrough}
                    change={() => change('hdrPassthrough')(!p.hdrPassthrough)}
                  />
                </Row>
                <Row title="色调映射算法" jumpTarget="hdr" detail="HDR 转 SDR 时的亮度压缩曲线；重新打开影片后生效">
                  <Choice<ToneMapping>
                    title="色调映射算法"
                    items={['auto', 'bt.2446a', 'spline', 'st2094-40', 'hable']}
                    labels={['自动', 'BT.2446a', 'Spline', 'ST 2094-40', 'Hable']}
                    value={p.toneMapping}
                    change={change('toneMapping')}
                  />
                </Row>
                <Row title="动态峰值亮度计算" detail="逐帧估算 HDR 峰值，核显可关闭以节省性能">
                  <Toggle
                    title="动态峰值亮度计算"
                    on={p.hdrComputePeak}
                    change={() => change('hdrComputePeak')(!p.hdrComputePeak)}
                  />
                </Row>
              </div>

              <h2>自定义 GLSL 着色器</h2>
              <div className="pref-group">
                <Row
                  title={`着色器列表（${p.glslShaders.length}/${maxShaders}）`}
                  jumpTarget="shaders"
                  detail="支持 .glsl 与 .hook 文件，按顺序加载，重新打开影片后生效"
                >
                  <button
                    type="button"
                    className="pref-action"
                    disabled={p.glslShaders.length >= maxShaders}
                    onClick={addShader}
                  >
                    <Plus />
                    添加着色器
                  </button>
                </Row>
                {p.glslShaders.length > 0 ? (
                  <ul className="pref-shader-list" aria-label="已添加的 GLSL 着色器">
                    {p.glslShaders.map((shaderPath) => {
                      const name = basename(shaderPath)
                      return (
                        <li key={shaderPath} className="pref-shader-item">
                          <span title={shaderPath}>{name}</span>
                          <button
                            type="button"
                            className="pref-shader-remove"
                            aria-label={`移除 ${name}`}
                            onClick={() => removeShader(shaderPath)}
                          >
                            <Trash2 />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <div className="pref-shader-empty">尚未添加自定义着色器</div>
                )}
              </div>
              <h2>画质算法与色彩</h2>
              <div className="pref-group">
                <Row title="独立缩放算法" detail="控制高质量渲染下的升频与色度算法">
                  <Choice<ScaleAlg>
                    title="独立缩放算法"
                    items={['bilinear', 'spline36', 'mitchell', 'ewa_lanczossharp']}
                    labels={['Bilinear（省电）', 'Spline36（均衡）', 'Mitchell（柔和）', 'EWA Lanczos（锐利）']}
                    value={p.scaleAlg}
                    change={change('scaleAlg')}
                  />
                </Row>
                <Row title="反交错（Deinterlace）" jumpTarget="deinterlace" detail="适配老剧、DVD 与隔行录制视频；重新打开影片后生效">
                  <Choice<DeinterlaceMode>
                    title="反交错"
                    items={['no', 'auto', 'yes']}
                    labels={['关闭', '自动检测', '强制开启']}
                    value={p.deinterlace}
                    change={change('deinterlace')}
                  />
                </Row>
                <Row title="ICC 色彩管理自动加载" detail="按显示器色彩配置文件自动校色">
                  <Toggle
                    title="ICC 色彩管理自动加载"
                    on={p.iccProfileAuto}
                    change={() => change('iccProfileAuto')(!p.iccProfileAuto)}
                  />
                </Row>
              </div>
            </>
          )}

          {tab === 'audio' && (
            <>
              <h2>输出与音量</h2>
              <div className="pref-group">
                <Row title="音量上限" detail="提高上限可放大音轨较轻的片源">
                  <Choice
                    title="音量上限"
                    items={volumeMaxOptions}
                    value={p.volumeMax}
                    change={change('volumeMax')}
                    labels={volumeMaxOptions.map((n) => `${n}%`)}
                  />
                </Row>
                <Row
                  title="WASAPI 独占直通"
                  detail="绕过系统混音器以直出源码；开启时将停用响度标准化"
                >
                  <Toggle
                    title="WASAPI 独占直通"
                    on={p.audioExclusive}
                    change={() => {
                      set((old) => {
                        const next = !old.audioExclusive
                        return {
                          ...old,
                          audioExclusive: next,
                          audioNormalize: next ? 'off' : old.audioNormalize,
                        }
                      })
                      notify('')
                      warn('')
                    }}
                  />
                </Row>
                <Row
                  title="响度标准化"
                  detail={
                    p.audioExclusive
                      ? '已开启 WASAPI 独占直通，无法同时启用响度标准化'
                      : '夜间动态压缩可压低爆炸声并突出人声对白'
                  }
                >
                  <Choice<'off' | 'normal' | 'night'>
                    title="响度标准化"
                    items={['off', 'normal', 'night']}
                    labels={['关闭', '标准响度', '夜间动态压缩']}
                    value={p.audioExclusive ? 'off' : p.audioNormalize}
                    disabled={p.audioExclusive}
                    change={change('audioNormalize')}
                  />
                </Row>
              </div>
              <h2>语言偏好</h2>
              <div className="pref-group">
                <Row title="首选音轨语言" detail="起播时优先自动选择匹配的音轨">
                  <Choice<AudioLang>
                    title="首选音轨语言"
                    items={audioLangOptions.map((o) => o.value)}
                    labels={audioLangOptions.map((o) => o.label)}
                    value={p.preferredAudioLang}
                    change={change('preferredAudioLang')}
                  />
                </Row>
                <Row title="源码直通（Passthrough）" detail="透传 AC3 / EAC3 / DTS / TrueHD 给功放或回音壁">
                  <Toggle
                    title="源码直通"
                    on={p.audioPassthrough}
                    change={() => change('audioPassthrough')(!p.audioPassthrough)}
                  />
                </Row>
                <Row title="声道下混" detail="立体声耳机/笔记本可启用 5.1 → 2.0 下混">
                  <Choice<AudioChannelMode>
                    title="声道下混"
                    items={['auto', 'stereo']}
                    labels={['自动（跟随片源）', '强制立体声（2.0）']}
                    value={p.audioChannels}
                    change={change('audioChannels')}
                  />
                </Row>
                <Row title="倍速变调校正" detail="倍速播放时保持人声音调自然">
                  <Toggle
                    title="倍速变调校正"
                    on={p.audioPitchCorrection}
                    change={() => change('audioPitchCorrection')(!p.audioPitchCorrection)}
                  />
                </Row>
              </div>
              <p>音量上限立即生效；音频设备、滤镜、声道和变调校正在下次打开视频时加载。使用源码直通时请将音量保持在 100%。</p>
            </>
          )}

          {tab === 'subtitle' && (() => {
            const boxEnabled = p.subBorderStyle !== 'outline-and-shadow' || p.subBgOpacity > 0
            const effectiveBgOpacity = p.subBgOpacity > 0 ? p.subBgOpacity : 60
            const previewBottom = Math.max(4, Math.min(82, (100 - p.position) * 0.8 + p.subMarginY * 0.16 + 6))
            const previewAlignClass = `is-align-${p.subAlignX}`
            const previewShadow = [
              p.subBlur > 0 ? `0 0 ${p.subBlur * 2.4}px ${hexToRgba(p.subOutlineColor, 0.9)}` : '',
              p.subShadow > 0
                ? `0 ${p.subShadow * 0.9}px ${p.subShadow * 1.9 + p.subBlur * 1.2}px ${hexToRgba(p.subShadowColor, 0.82)}`
                : '',
            ]
              .filter(Boolean)
              .join(', ') || 'none'
            const fontCss =
              p.font === 'sans-serif' || p.font === 'serif' || p.font === 'monospace'
                ? p.font
                : `'${p.font.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}', sans-serif`
            const lineStyle = {
              fontFamily: fontCss,
              fontWeight: p.subBold ? 700 : 400,
              fontStyle: p.subItalic ? 'italic' : 'normal',
              fontSize: Math.max(11, Math.round(p.size * p.subScale * 0.44)),
              color: hexToRgba(p.color, p.subOpacity),
              WebkitTextStroke:
                p.outline > 0 ? `${p.outline * 0.85}px ${p.subOutlineColor}` : '0 transparent',
              textShadow: previewShadow,
              letterSpacing: `${p.subLineSpacing * 0.45}px`,
              lineHeight: `${Math.max(1.05, 1.3 + p.subRowSpacing * 0.025)}`,
              ...(boxEnabled && p.subBorderStyle === 'opaque-box'
                ? {
                    backgroundColor: hexToRgba(p.subBgColor, effectiveBgOpacity),
                    padding: '2px 10px',
                    borderRadius: '4px',
                  }
                : {}),
            } as const
            const boxStyle =
              boxEnabled && p.subBorderStyle !== 'opaque-box'
                ? {
                    backgroundColor: hexToRgba(p.subBgColor, effectiveBgOpacity),
                    padding: '4px 12px',
                    borderRadius: '6px',
                  }
                : undefined
            return (
              <>
                <div className={`pref-preview pref-sub-preview scene-${subPreviewScene}`}>
                  <div className="pref-sub-preview-tools" role="none">
                    <div className="pref-sub-seg" role="group" aria-label="预览背景">
                      {([
                        ['still', '剧照'],
                        ['dark', '暗景'],
                        ['light', '亮景'],
                      ] as const).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          className={subPreviewScene === id ? 'active' : undefined}
                          aria-pressed={subPreviewScene === id}
                          onClick={() => setSubPreviewScene(id)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className={`pref-sub-bilingual${subPreviewBilingual ? ' active' : ''}`}
                      aria-pressed={subPreviewBilingual}
                      onClick={() => setSubPreviewBilingual((v) => !v)}
                    >
                      双语
                    </button>
                  </div>
                  <div
                    className={`pref-sub-stage ${previewAlignClass}`}
                    style={{ bottom: `${previewBottom}%` }}
                  >
                    <div className="pref-sub-block" style={boxStyle}>
                      <span style={lineStyle}>天亮之前，我们还在路上。</span>
                      {subPreviewBilingual && (
                        <span
                          className="pref-sub-secondary"
                          style={{
                            ...lineStyle,
                            fontSize: Math.max(9, Math.round(lineStyle.fontSize * 0.72)),
                          }}
                        >
                          Before dawn, we are still on the road.
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pref-sub-presets" role="group" aria-label="字幕风格预设">
                  {subtitleStylePresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="pref-action pref-sub-preset-btn"
                      onClick={() => {
                        set((old) => ({ ...old, ...preset.patch }))
                        notify(`已套用「${preset.name}」字幕风格`)
                        warn('')
                      }}
                    >
                      {preset.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="pref-action pref-sub-reset-btn"
                    onClick={() => {
                      set((old) => ({ ...old, ...subtitleStyleDefaults }))
                      notify('已恢复默认字幕样式')
                      warn('')
                    }}
                  >
                    <RotateCcw size={13} />
                    恢复默认
                  </button>
                </div>

                <h2>字体与字形</h2>
                <div className="pref-group">
                  <Row title="字体" detail="自动识别本机已安装字体，支持中英文搜索与筛选">
                    <SubtitleFontPicker value={p.font} change={change('font')} />
                  </Row>
                  {range('size', '字号', 16, 96, 1, ' px')}
                  {range('subScale', '缩放比例', 0.5, 2, 0.05)}
                  <Row title="粗体">
                    <Toggle
                      title="粗体"
                      on={p.subBold}
                      change={() => change('subBold')(!p.subBold)}
                    />
                  </Row>
                  <Row title="斜体">
                    <Toggle
                      title="斜体"
                      on={p.subItalic}
                      change={() => change('subItalic')(!p.subItalic)}
                    />
                  </Row>
                </div>

                <h2>颜色与描边</h2>
                <div className="pref-group">
                  <Row title="颜色">
                    <ColorSwatches
                      title="颜色"
                      value={p.color}
                      swatches={colors}
                      labels={colorLabels}
                      onChange={change('color')}
                    />
                  </Row>
                  {range('subOpacity', '文字不透明度', 20, 100, 1)}
                  {range('outline', '描边', 0, 6, 0.5)}
                  <Row title="描边颜色">
                    <ColorSwatches
                      title="描边颜色"
                      value={p.subOutlineColor}
                      swatches={outlineColors}
                      labels={outlineColorLabels}
                      onChange={change('subOutlineColor')}
                    />
                  </Row>
                  {range('subBlur', '边缘柔焦', 0, 5, 0.5)}
                </div>

                <h2>阴影与背景框</h2>
                <div className="pref-group">
                  {range('subShadow', '阴影强度', 0, 6, 0.5)}
                  <Row title="阴影颜色">
                    <ColorSwatches
                      title="阴影颜色"
                      value={p.subShadowColor}
                      swatches={subBgColorOptions}
                      labels={subBgColorLabels}
                      onChange={change('subShadowColor')}
                    />
                  </Row>
                  <Row title="背景框样式" detail="使用底框可显著提升亮画面下的字幕可读性">
                    <Choice<SubBorderStyle>
                      title="背景框样式"
                      items={['outline-and-shadow', 'background-box', 'opaque-box']}
                      labels={['无背景框', '整块柔和底框', '逐行底框']}
                      value={p.subBorderStyle}
                      change={change('subBorderStyle')}
                    />
                  </Row>
                  <Row title="背景颜色">
                    <ColorSwatches
                      title="背景颜色"
                      value={p.subBgColor}
                      swatches={subBgColorOptions}
                      labels={subBgColorLabels}
                      onChange={change('subBgColor')}
                    />
                  </Row>
                  {range('subBgOpacity', '背景不透明度', 0, 100, 1)}
                </div>

                <h2>排版与位置</h2>
                <div className="pref-group">
                  <Row title="水平对齐">
                    <Choice<SubAlignX>
                      title="水平对齐"
                      items={['left', 'center', 'right']}
                      labels={['左对齐', '居中', '右对齐']}
                      value={p.subAlignX}
                      change={change('subAlignX')}
                    />
                  </Row>
                  {range('position', '垂直位置', 5, 100, 1)}
                  {range('subMarginY', '垂直边距', 0, 150, 2, ' px')}
                  {range('subLineSpacing', '字间距', -2, 10, 0.5, ' px')}
                  {range('subRowSpacing', '行间距', -10, 40, 1, ' px')}
                  <Row title="覆盖 ASS 样式">
                    <Toggle
                      title="覆盖 ASS 样式"
                      on={p.overrideAss}
                      change={() => change('overrideAss')(!p.overrideAss)}
                    />
                  </Row>
                </div>

                <h2>语言与记忆</h2>
                <div className="pref-group">
                  <Row title="首选字幕语言" detail="起播时自动匹配对应语言的外挂或内封字幕">
                    <Choice<SubLang>
                      title="首选字幕语言"
                      items={langOptions.map((o) => o.value)}
                      labels={langOptions.map((o) => o.label)}
                      value={p.preferredSubLang}
                      change={change('preferredSubLang')}
                    />
                  </Row>
                  <Row title="外挂字幕模糊搜索" detail="下次打开视频时按所选模式搜索同目录及 sub / subs / subtitles 子目录">
                    <Choice<SubAutoMode>
                      title="外挂字幕搜索"
                      items={['fuzzy', 'exact', 'no']}
                      labels={['模糊匹配（推荐）', '仅同名匹配', '关闭自动加载']}
                      value={p.subAutoMode}
                      change={change('subAutoMode')}
                    />
                  </Row>
                  <Row title="字幕编码自动探测" detail="下次打开视频时使用此编码，解决老旧 SRT 的中文或日文乱码">
                    <Choice<SubCodepage>
                      title="字幕编码"
                      items={['auto', 'utf-8', 'gb18030', 'big5', 'shift_jis']}
                      labels={['自动探测', 'UTF-8', 'GB18030（简体）', 'Big5（繁体）', 'Shift_JIS（日文）']}
                      value={p.subCodepage}
                      change={change('subCodepage')}
                    />
                  </Row>
                  <Row
                    title="跨重启记住单剧轨道与倍速"
                    detail="再次播放同一剧集时自动恢复上次音轨、字幕与倍速"
                  >
                    <Toggle
                      title="跨重启记住单剧轨道与倍速"
                      on={p.rememberPerSeries}
                      change={() => change('rememberPerSeries')(!p.rememberPerSeries)}
                    />
                  </Row>
                </div>
                <p>更改会立即应用到当前文字字幕（含本机字体切换）。图片字幕（PGS/SUP）不支持更改字体或颜色。</p>
              </>
            )
          })()}

          {tab === 'segments' && (
            <>
              <h2>跳过方式</h2>
              <div className="pref-group">
                <Row title="片头跳过">
                  <Mode title="片头跳过" value={p.intro} change={change('intro')} />
                </Row>
                <Row title="片尾跳过">
                  <Mode title="片尾跳过" value={p.credits} change={change('credits')} />
                </Row>
              </div>
              <p>
                {mode === 'local'
                  ? '优先使用视频内嵌章节。选择「提示」可在画面右下角手动跳过。片尾直达结尾时按播完动作与连播设置处理。'
                  : '优先使用 Emby 标记和视频章节。选择「提示」可在画面右下角手动跳过。片尾直达结尾时按播完动作与连播设置处理。'}
              </p>
              <h2>{mode === 'local' ? '无章节标记的本地剧集' : '无章节标记的 Emby 剧集'}</h2>
              <div className="pref-group">
                {(['introSeconds', 'creditsSeconds'] as const).map((key, i) => {
                  const title = i ? '片尾时长' : '片头时长'
                  const ariaLabel = i ? '缺少标记时跳过片尾秒数' : '缺少标记时跳过片头秒数'
                  return (
                    <Row key={key} title={title}>
                      <label className="pref-seconds">
                        <SecondsInput label={ariaLabel} value={p[key]} change={change(key)} warn={warn} />
                        秒
                      </label>
                    </Row>
                  )
                })}
              </div>
              <p>从开头或结尾起算，0 秒表示不推算。为避免误跳，设置的时长须少于单集的一半。</p>
            </>
          )}

          {tab === 'network' && (
            <>
              <h2>缓存策略</h2>
              <div className="pref-group">
                <Row title="缓存策略预设" detail="一键切换适用当前网络与片源的缓冲参数">
                  <Choice<CacheProfile>
                    title="缓存策略预设"
                    items={cacheProfileKeys}
                    labels={cacheProfileLabels}
                    value={p.cacheProfile}
                    change={applyCacheProfile}
                  />
                </Row>
                <Row title="前向缓存上限">
                  <Choice
                    title="前向缓存上限"
                    value={p.cacheMB}
                    items={cacheMBOptions}
                    labels={cacheMBOptions.map((n) => n + ' MiB')}
                    change={changeCacheField('cacheMB')}
                  />
                </Row>
                <Row title="预读秒数">
                  <Choice
                    title="预读秒数"
                    value={p.cacheSeconds}
                    items={cacheSecondsOptions}
                    labels={cacheSecondsOptions.map((n) => n + ' 秒')}
                    change={changeCacheField('cacheSeconds')}
                  />
                </Row>
              </div>
              <h2>高级缓冲与探测</h2>
              <div className="pref-group">
                <Row title="D 盘滚动磁盘缓存" detail="适合高码率原盘与大体积远程流">
                  <Toggle
                    title="D 盘滚动磁盘缓存"
                    on={p.cacheOnDisk}
                    change={() => changeCacheField('cacheOnDisk')(!p.cacheOnDisk)}
                  />
                </Row>
                <Row title="起播稳缓冲" detail="首帧前先积累一定缓冲以降低起播卡顿">
                  <Toggle
                    title="起播稳缓冲"
                    on={p.cachePauseInitial}
                    change={() => changeCacheField('cachePauseInitial')(!p.cachePauseInitial)}
                  />
                </Row>
                <Row
                  title="起播等待秒数"
                  detail={p.cachePauseInitial ? '首播缓冲达到目标时长后开始播放' : '需先开启起播稳缓冲'}
                >
                  <Choice
                    title="起播等待秒数"
                    items={cachePauseWaitOptions}
                    labels={cachePauseWaitOptions.map((n) => (n === 0 ? '不等待' : `${n} 秒`))}
                    value={p.cachePauseWait}
                    disabled={!p.cachePauseInitial}
                    change={changeCacheField('cachePauseWait')}
                  />
                </Row>
                <Row title="网盘快速探测" detail="缩短起播时的流信息扫描耗时，可能影响冷门封装识别">
                  <Toggle
                    title="网盘快速探测"
                    on={p.fastProbe}
                    change={() => changeCacheField('fastProbe')(!p.fastProbe)}
                  />
                </Row>
                {mode !== 'local' && (
                  <Row title="远程悬停缩略图" detail="控制进度条悬停预览的远程取帧策略">
                    <Choice<RemotePreviewMode>
                      title="远程悬停缩略图"
                      items={['auto', 'bif-only', 'off']}
                      labels={['自动', '仅 Emby BIF 索引', '关闭']}
                      value={p.remotePreview}
                      change={change('remotePreview')}
                    />
                  </Row>
                )}
              </div>
              <p>达到任一缓存上限时停止预读。播放器另留约三分之一容量用于回退，下次起播时生效。</p>
              <h2>{mode === 'local' ? '本机缓存' : '本机与服务器'}</h2>
              <div className="pref-group">
                <Row title="图片与网页缓存" detail="保留账号、设置和播放记录">
                  <button
                    type="button"
                    className="pref-action"
                    onClick={() =>
                      run(async () => {
                        await window.desktop.clearCache()
                        cache.removeQueries({ queryKey: ['image'], type: 'inactive' })
                        void cache.resetQueries({ queryKey: ['image'], type: 'active' })
                        notify('缓存已清理')
                      })
                    }
                  >
                    清理缓存
                  </button>
                </Row>
                {mode !== 'local' && mode !== 'player' && (
                  <Row title="Emby 连接" detail={server || '尚未连接服务器'}>
                    <button
                      type="button"
                      className="pref-action"
                      disabled={!server}
                      onClick={() =>
                        run(async () => {
                          if (!(await window.desktop.checkConnection()))
                            throw Error('无法连接服务器，请检查网络或服务状态。')
                          notify('Emby 连接正常')
                        })
                      }
                    >
                      <Wifi />
                      检测连接
                    </button>
                  </Row>
                )}
              </div>
            </>
          )}

          {tab === 'profiles' && (
            <AutoProfilesSettings
              p={p}
              flush={flush}
              setPref={(key, val) => set((cur) => ({ ...cur, [key]: val }))}
              notify={notify}
              warn={warn}
            />
          )}

          {tab === 'about' && <UpdateSettings notify={notify} warn={warn} />}
        </fieldset>
        <footer>
          <span role="status" className={error ? 'pref-error' : ''}>
            {error || notice || (busy ? '正在处理…' : saving ? '正在保存…' : '更改会自动保存')}
          </span>
          <button type="button" disabled={busy} onClick={() => void dismiss()}>关闭</button>
        </footer>
      </section>
    </dialog>
  )
}
