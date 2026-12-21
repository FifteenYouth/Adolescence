import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Captions,
  Check,
  ChevronDown,
  FastForward,
  HardDrive,
  MonitorPlay,
  RotateCcw,
  Wifi,
  X,
} from 'lucide-react'
import { ChoiceMenu } from './ChoiceMenu'
import { colors, defaults, fonts, type Preferences, type SkipMode } from '../../shared/preferences'
import icon from '../../../prototype/assets/adolescence-128.png'
import './settings.css'

const sections = [
  ['播放', MonitorPlay],
  ['片头与片尾', FastForward],
  ['字幕外观', Captions],
  ['缓存与网络', HardDrive],
] as const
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
}: {
  title: string
  value: T
  items: readonly T[]
  change: (v: T) => void
  labels?: string[]
}) {
  const options = items.map((item, i) => ({
    value: String(i),
    content: <span>{labels?.[i] ?? item}</span>,
  }))
  return (
    <div className="pref-choice pref-glass-choice">
      <ChoiceMenu
        name={'pref-' + title.replace(/[^a-z0-9]+/gi, '-')}
        label={title}
        value={String(items.indexOf(value))}
        options={options}
        change={(index) => change(items[Number(index)])}
      >
        <span>{labels?.[items.indexOf(value)] ?? value}</span>
      </ChoiceMenu>
      <ChevronDown />
    </div>
  )
}
function Toggle({ title, on, change }: { title: string; on: boolean; change: () => void }) {
  return (
    <button
      type="button"
      className="pref-switch"
      role="switch"
      aria-checked={on}
      aria-label={title}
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
        <button key={m} aria-pressed={value === m} onClick={() => change(m)}>
          {['关闭', '提示', '自动'][i]}
        </button>
      ))}
    </div>
  )
}
const sizes = [64, 150, 256, 512, 1024]
const times = [15, 30, 60, 120, 300, 600]
const speeds = [0.75, 1, 1.25, 1.5, 1.75, 2]
export function Settings({ close, server }: { close: () => void; server?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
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
        set(data)
        loaded(true)
      })
      .catch(() => warn('无法读取设置，请重新打开。'))
    return () => node.close()
  }, [])
  const change =
    <K extends keyof Preferences>(key: K) =>
    (value: Preferences[K]) => {
      set((old) => ({ ...old, [key]: value }))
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
      select(1)
      warn('时长应为 0 到 600 秒的整数。')
      return
    }
    void run(async () => {
      await window.desktop.savePreferences(p)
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
        if (!busy) close()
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
          <button aria-label="关闭设置" disabled={busy} onClick={close}>
            <X />
          </button>
        </header>
        <fieldset disabled={!ready || busy} className="pref-content" key={tab}>
          {tab === 0 && (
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
                <Row title="默认倍速">
                  <Choice
                    title="默认倍速"
                    items={speeds}
                    value={p.speed}
                    change={change('speed')}
                    labels={speeds.map((v) => v + '×')}
                  />
                </Row>
              </div>
              <h2>视频解码</h2>
              <div className="pref-group">
                <Row title="硬件加速">
                  <Choice
                    title="硬件加速"
                    items={['auto-safe', 'd3d11va', 'no'] as const}
                    labels={['自动选择', 'Direct3D 11', '关闭 · 软件解码']}
                    value={p.hwdec}
                    change={change('hwdec')}
                  />
                </Row>
              </div>
              <p>默认倍速和硬件加速在下次打开播放器时生效。遇到花屏或驱动兼容问题时，可尝试软件解码。</p>
              <div className="pref-hint">
                <kbd>←</kbd>
                <kbd>→</kbd>点按跳转 10 秒，长按临时切换至 2×
              </div>
            </>
          )}
          {tab === 1 && (
            <>
              <h2>跳过方式</h2>
              <div className="pref-group">
                <Row title="片头">
                  <Mode title="片头" value={p.intro} change={change('intro')} />
                </Row>
                <Row title="片尾">
                  <Mode title="片尾" value={p.credits} change={change('credits')} />
                </Row>
              </div>
              <p>
                优先使用 Emby
                标记和视频章节。选择「提示」可在画面右下角手动跳过。片尾直达结尾时按连播设置处理。
              </p>
              <h2>无章节标记的 Emby 剧集</h2>
              <div className="pref-group">
                {(['introSeconds', 'creditsSeconds'] as const).map((key, i) => {
                  const title = i ? '片尾时长' : '片头时长'
                  return (
                    <Row key={key} title={title}>
                      <label className="pref-seconds">
                        <input
                          aria-label={title}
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
          {tab === 2 && (
            <>
              <div className="pref-preview">
                <span
                  style={{
                    fontFamily: p.font,
                    fontSize: p.size * 0.48,
                    color: p.color,
                    WebkitTextStroke: p.outline * 0.85 + 'px #000',
                    bottom: 106 - p.position + '%',
                  }}
                >
                  天亮之前，我们还在路上。
                </span>
              </div>
              <div className="pref-group">
                <Row title="字体">
                  <Choice
                    title="字幕字体"
                    items={fonts}
                    labels={['微软雅黑', '黑体', '宋体', 'Arial', '系统默认']}
                    value={p.font}
                    change={change('font')}
                  />
                </Row>
                <Row title="颜色">
                  <div className="pref-colors">
                    {colors.map((color, i) => (
                      <button
                        key={color}
                        aria-label={['白色', '浅黄', '天蓝', '薄荷绿', '浅粉'][i]}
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
                <Row title="覆盖 ASS 原有样式">
                  <Toggle
                    title="覆盖 ASS 原有样式"
                    on={p.overrideAss}
                    change={() => change('overrideAss')(!p.overrideAss)}
                  />
                </Row>
              </div>
              <p>保存后应用到当前文字字幕。图片字幕不支持更改字体或颜色。</p>
            </>
          )}
          {tab === 3 && (
            <>
              <h2>播放缓存</h2>
              <div className="pref-group">
                <Row title="前向缓存上限">
                  <Choice
                    title="前向缓存上限"
                    value={p.cacheMB}
                    items={sizes}
                    labels={sizes.map((n) => n + ' MiB')}
                    change={change('cacheMB')}
                  />
                </Row>
                <Row title="预读时长">
                  <Choice
                    title="预读时长"
                    value={p.cacheSeconds}
                    items={times}
                    labels={times.map((n) => n + ' 秒')}
                    change={change('cacheSeconds')}
                  />
                </Row>
              </div>
              <p>达到任一上限时停止预读。播放器另留约三分之一容量用于回退。下次打开播放器时生效。</p>
              <h2>本机与服务器</h2>
              <div className="pref-group">
                <Row title="图片与网页缓存" detail="保留账号、设置和播放记录">
                  <button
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
          <button disabled={busy} onClick={close}>
            取消
          </button>
          <button className="pref-save" disabled={!ready || busy} onClick={save}>
            保存
          </button>
        </footer>
      </section>
    </dialog>
  )
}
