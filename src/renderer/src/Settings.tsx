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
  RotateCcw,
  Trash2,
  Volume2,
  Wifi,
  X,
} from 'lucide-react'
import { ChoiceMenu } from './ChoiceMenu'
import {
  accentColors,
  audioLangOptions,
  cacheMBOptions,
  cachePauseWaitOptions,
  cacheProfiles,
  cacheSecondsOptions,
  colors,
  defaults,
  fonts,
  holdDelayOptions,
  holdSpeedOptions,
  hudHideDelayOptions,
  hudOpacityOptions,
  langOptions,
  resumeRewindOptions,
  scenePresets,
  seekStepOptions,
  speedOptions,
  subBgOpacityOptions,
  subLineSpacingOptions,
  subScaleOptions,
  subShadowOptions,
  volumeMaxOptions,
  type AccentColor,
  type AudioLang,
  type CacheProfile,
  type CardRadiusPref,
  type ClickAction,
  type DoubleClickAction,
  type EndAction,
  type GpuApi,
  type HomeLayoutPref,
  type HudStyle,
  type HwdecMode,
  type MinimizeBehavior,
  type Preferences,
  type RemotePreviewMode,
  type RenderPreset,
  type ScenePreset,
  type ShelfArtworkPref,
  type SkipMode,
  type StartWindowMode,
  type SubLang,
  type ThemeMode,
  type ToneMapping,
  type VideoSyncMode,
  type WheelAction,
} from '../../shared/preferences'
import { accentPalette, applyAppearance } from './theme'
import icon from '../../../prototype/assets/adolescence-128.png'
import './settings.css'

const sections = [
  ['外观', Palette],
  ['播放与操作', MonitorPlay],
  ['视频与性能', Cpu],
  ['音频', Volume2],
  ['字幕', Captions],
  ['片头与片尾', FastForward],
  ['网络与缓存', HardDrive],
] as const

const sceneKeys = ['default', 'cinema', 'anime', 'night'] as const
const cacheProfileKeys = [
  'fast-start',
  'balanced',
  'high-bitrate',
  'weak-network',
  'custom',
] as const
const cacheProfileLabels = ['极速启动', '均衡默认', '高码率原盘', '弱网络防卡', '自定义']
const fontLabels = ['微软雅黑', '黑体', '宋体', 'Arial', '系统默认']
const colorLabels = ['白色', '浅黄', '天蓝', '薄荷绿', '浅粉']
const subShadowLabels = ['无', '柔和', '中等', '加深']
const maxShaders = 8

function basename(path: string) {
  return path.split(/[\\/]/).pop() || path
}

function Row({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <div className="pref-row">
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
        value={String(index >= 0 ? index : 0)}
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

function emitAppearance(prefs: Preferences) {
  applyAppearance(prefs)
  window.dispatchEvent(new CustomEvent('adolescence-appearance', { detail: prefs }))
}

export function Settings({
  close,
  server,
  onAppearanceSaved,
}: {
  close: () => void
  server?: string
  onAppearanceSaved?: (saved: Preferences) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const initialPrefsRef = useRef<Preferences | null>(null)
  const savedRef = useRef(false)
  const cache = useQueryClient()
  const [tab, select] = useState(0)
  const [p, set] = useState<Preferences>(defaults)
  const [ready, loaded] = useState(false)
  const [busy, lock] = useState(false)
  const [notice, notify] = useState('')
  const [error, warn] = useState('')

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    void window.desktop
      .preferences()
      .then((data) => {
        initialPrefsRef.current = data
        set(data)
        loaded(true)
        emitAppearance(data)
      })
      .catch(() => warn('无法读取设置，请重新打开。'))
    return () => {
      if (!savedRef.current && initialPrefsRef.current) {
        emitAppearance(initialPrefsRef.current)
      }
      node.close()
    }
  }, [])

  const {
    theme,
    glassClarity,
    reduceTransparency,
    accentColor,
    ambientStrength,
    cardRadius,
    reduceMotion,
    homeLayout,
    shelfArtwork,
    showLocalVideoEntry,
  } = p

  useEffect(() => {
    if (!ready) return
    applyAppearance({
      theme,
      glassClarity,
      reduceTransparency,
      accentColor,
      ambientStrength,
      cardRadius,
      reduceMotion,
    })
    window.dispatchEvent(
      new CustomEvent('adolescence-appearance', {
        detail: {
          theme,
          glassClarity,
          reduceTransparency,
          accentColor,
          ambientStrength,
          cardRadius,
          reduceMotion,
          homeLayout,
          shelfArtwork,
          showLocalVideoEntry,
        },
      }),
    )
  }, [
    ready,
    theme,
    glassClarity,
    reduceTransparency,
    accentColor,
    ambientStrength,
    cardRadius,
    reduceMotion,
    homeLayout,
    shelfArtwork,
    showLocalVideoEntry,
  ])

  function dismiss() {
    if (initialPrefsRef.current) emitAppearance(initialPrefsRef.current)
    close()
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
    notify(`已套用「${preset.label}」缓存策略，保存后生效`)
    warn('')
  }

  function applyScenePreset(presetKey: ScenePreset) {
    const preset = scenePresets[presetKey]
    set((old) => ({
      ...old,
      ...preset.patch,
      scenePreset: presetKey,
    }))
    notify(`已切换至「${preset.label}」预设，保存后生效`)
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
      notify('已添加着色器，保存后生效')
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

  function save() {
    if (![p.introSeconds, p.creditsSeconds].every((n) => Number.isInteger(n) && n >= 0 && n <= 600)) {
      select(5)
      warn('时长应为 0 到 600 秒的整数。')
      return
    }
    void run(async () => {
      const saved = await window.desktop.savePreferences(p)
      localStorage.setItem('home-layout', saved.homeLayout)
      localStorage.setItem('home-artwork', saved.shelfArtwork)
      initialPrefsRef.current = saved
      savedRef.current = true
      emitAppearance(saved)
      onAppearanceSaved?.(saved)
      close()
    })
  }

  function range(
    key: 'size' | 'outline' | 'position',
    title: string,
    min: number,
    max: number,
    step = 1,
  ) {
    return (
      <Row title={title}>
        <div className="pref-range">
          <input
            aria-label={title}
            type="range"
            min={min}
            max={max}
            step={step}
            value={p[key]}
            onChange={(e) => change(key)(+e.target.value)}
          />
          <output>
            {p[key]}
            {key === 'position' ? '%' : ''}
          </output>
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
        {sections.map(([label, Icon], i) => (
          <button
            key={label}
            type="button"
            aria-current={tab === i ? 'page' : undefined}
            onClick={() => {
              select(i)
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
            notify('已恢复默认值，保存后生效')
          }}
        >
          <RotateCcw />
          恢复默认设置
        </button>
      </nav>
      <section className="pref-panel">
        <header>
          <h1>{sections[tab][0]}</h1>
          <button type="button" aria-label="关闭设置" disabled={busy} onClick={dismiss}>
            <X />
          </button>
        </header>
        <fieldset disabled={!ready || busy} className="pref-content" key={tab}>
          {tab === 0 && (
            <>
              <h2>主题与色彩</h2>
              <div className="pref-group">
                <Row title="外观主题" detail="默认跟随 Windows 深浅色设置，切换即时预览">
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
                <Row
                  title="侧边栏显示「打开本地视频」"
                  detail="关闭时侧边栏保持精简，可随时在此开启或从下方直接打开"
                >
                  <Toggle
                    title="侧边栏显示「打开本地视频」"
                    on={p.showLocalVideoEntry}
                    change={() => change('showLocalVideoEntry')(!p.showLocalVideoEntry)}
                  />
                </Row>
                <Row
                  title="打开本地视频"
                  detail="直接选择本机视频文件播放，支持多选建立临时播放队列"
                >
                  <button
                    type="button"
                    className="pill"
                    onClick={() => {
                      close()
                      void window.desktop.local().catch(() => {})
                    }}
                  >
                    <FolderOpen size={15} />
                    打开本地视频
                  </button>
                </Row>
              </div>
            </>
          )}

          {tab === 1 && (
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
                <Row title="默认倍速" detail="下次打开播放器时生效">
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
                <Row title="控制栏隐藏延时">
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

              <h2>控制栏外观</h2>
              <div className="pref-group">
                <Row title="控制栏风格">
                  <Choice<HudStyle>
                    title="控制栏风格"
                    items={['standard', 'minimal']}
                    labels={['标准', '极简']}
                    value={p.hudStyle}
                    change={change('hudStyle')}
                  />
                </Row>
                <Row title="控制栏不透明度">
                  <Choice
                    title="控制栏不透明度"
                    items={hudOpacityOptions}
                    value={p.hudOpacity}
                    change={change('hudOpacity')}
                    labels={hudOpacityOptions.map((n) => `${n}%`)}
                  />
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
                <Row title="控制栏显示时上移字幕" detail="防止底部控制条遮挡字幕文字">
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

          {tab === 2 && (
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
              <div className="pref-group">
                <Row
                  title="硬件解码"
                  detail="下次起播生效。遇到花屏或兼容问题时可切换回拷或软解"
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
                <Row title="色调映射算法" detail="HDR 转 SDR 时的亮度压缩曲线">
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
                  detail="支持 .glsl 与 .hook 文件，按顺序加载，下次起播生效"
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
            </>
          )}

          {tab === 3 && (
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
              </div>
              <p>音频输出设备与响度滤镜在下次起播时生效。使用源码直通时请将音量保持在 100%。</p>
            </>
          )}

          {tab === 4 && (
            <>
              <div className="pref-preview">
                <span
                  style={{
                    fontFamily: p.font,
                    fontSize: Math.round(p.size * p.subScale * 0.44),
                    color: p.color,
                    WebkitTextStroke: `${p.outline * 0.85}px #000`,
                    textShadow:
                      p.subShadow > 0
                        ? `0 ${p.subShadow}px ${p.subShadow * 2.2}px rgba(0, 0, 0, 0.85)`
                        : 'none',
                    backgroundColor:
                      p.subBgOpacity > 0 ? `rgba(0, 0, 0, ${p.subBgOpacity / 100})` : 'transparent',
                    padding: p.subBgOpacity > 0 ? '2px 10px' : '0',
                    borderRadius: p.subBgOpacity > 0 ? '6px' : '0',
                    letterSpacing: `${p.subLineSpacing * 0.5}px`,
                    bottom: `${106 - p.position}%`,
                  }}
                >
                  天亮之前，我们还在路上。
                </span>
              </div>
              <h2>外观样式</h2>
              <div className="pref-group">
                <Row title="字体">
                  <Choice
                    title="字体"
                    items={fonts}
                    labels={fontLabels}
                    value={p.font}
                    change={change('font')}
                  />
                </Row>
                <Row title="颜色">
                  <div className="pref-colors" role="group" aria-label="颜色">
                    {colors.map((color, i) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={colorLabels[i]}
                        aria-pressed={p.color === color}
                        style={{ backgroundColor: color }}
                        onClick={() => change('color')(color)}
                      >
                        {p.color === color && <Check />}
                      </button>
                    ))}
                  </div>
                </Row>
                {range('size', '字号', 20, 72)}
                {range('outline', '描边', 0, 5, 0.5)}
                {range('position', '垂直位置', 65, 100)}
                <Row title="阴影强度">
                  <Choice
                    title="阴影强度"
                    items={subShadowOptions}
                    labels={subShadowLabels}
                    value={p.subShadow}
                    change={change('subShadow')}
                  />
                </Row>
                <Row title="背景不透明度">
                  <Choice
                    title="背景不透明度"
                    items={subBgOpacityOptions}
                    labels={subBgOpacityOptions.map((n) => (n === 0 ? '无背景' : `${n}%`))}
                    value={p.subBgOpacity}
                    change={change('subBgOpacity')}
                  />
                </Row>
                <Row title="字间距">
                  <Choice
                    title="字间距"
                    items={subLineSpacingOptions}
                    labels={subLineSpacingOptions.map((n) => (n === 0 ? '默认' : `${n} px`))}
                    value={p.subLineSpacing}
                    change={change('subLineSpacing')}
                  />
                </Row>
                <Row title="缩放比例">
                  <Choice
                    title="缩放比例"
                    items={subScaleOptions}
                    labels={subScaleOptions.map((n) => `${Math.round(n * 100)}%`)}
                    value={p.subScale}
                    change={change('subScale')}
                  />
                </Row>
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
              <p>保存后应用到当前文字字幕。图片字幕（PGS/SUP）不支持更改字体或颜色。</p>
            </>
          )}

          {tab === 5 && (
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
                优先使用 Emby
                标记和视频章节。选择「提示」可在画面右下角手动跳过。片尾直达结尾时按播完动作与连播设置处理。
              </p>
              <h2>无章节标记的 Emby 剧集</h2>
              <div className="pref-group">
                {(['introSeconds', 'creditsSeconds'] as const).map((key, i) => {
                  const title = i ? '片尾时长' : '片头时长'
                  const ariaLabel = i ? '缺少标记时跳过片尾秒数' : '缺少标记时跳过片头秒数'
                  return (
                    <Row key={key} title={title}>
                      <label className="pref-seconds">
                        <input
                          aria-label={ariaLabel}
                          type="number"
                          min="0"
                          max="600"
                          step="1"
                          value={Number.isFinite(p[key]) ? p[key] : ''}
                          onChange={(e) => change(key)(e.target.valueAsNumber)}
                        />
                        秒
                      </label>
                    </Row>
                  )
                })}
              </div>
              <p>从开头或结尾起算，0 秒表示不推算。为避免误跳，设置的时长须少于单集的一半。</p>
            </>
          )}

          {tab === 6 && (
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
                <Row title="远程悬停缩略图" detail="控制进度条悬停预览的远程取帧策略">
                  <Choice<RemotePreviewMode>
                    title="远程悬停缩略图"
                    items={['auto', 'bif-only', 'off']}
                    labels={['自动', '仅 Emby BIF 索引', '关闭']}
                    value={p.remotePreview}
                    change={change('remotePreview')}
                  />
                </Row>
              </div>
              <p>达到任一缓存上限时停止预读。播放器另留约三分之一容量用于回退，下次起播时生效。</p>
              <h2>本机与服务器</h2>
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
              </div>
            </>
          )}
        </fieldset>
        <footer>
          <span role="status" className={error ? 'pref-error' : ''}>
            {error || notice || (busy ? '正在处理…' : '')}
          </span>
          <button type="button" disabled={busy} onClick={dismiss}>
            取消
          </button>
          <button type="button" className="pref-save" disabled={!ready || busy} onClick={save}>
            保存
          </button>
        </footer>
      </section>
    </dialog>
  )
}
