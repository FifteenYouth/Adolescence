import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  BookmarkPlus,
  Camera,
  Captions,
  Info,
  Maximize,
  Minimize,
  PictureInPicture2,
  Repeat,
  RotateCcw,
  RotateCw,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { AspectMode, Playback, RotateAngle } from '../../shared/types'

const ASPECTS: { value: AspectMode; label: string }[] = [
  { value: 'auto', label: '自动' },
  { value: '16:9', label: '16:9' },
  { value: '4:3', label: '4:3' },
  { value: '21:9', label: '21:9' },
]

function formatDelayMs(seconds = 0) {
  const ms = Math.round(seconds * 1000)
  return ms === 0 ? '0ms' : `${ms > 0 ? '+' : ''}${ms}ms`
}

export function PlayerContextMenu({
  x,
  y,
  p,
  onClose,
  onAddBookmark,
  onLoadSub,
  onToggleStats,
}: {
  x: number
  y: number
  p: Playback
  onClose: () => void
  onAddBookmark: () => void
  onLoadSub: () => void
  onToggleStats: () => void
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const margin = 8
    const width = el.offsetWidth
    const height = el.offsetHeight
    const left = Math.max(margin, Math.min(x, window.innerWidth - width - margin))
    const top = Math.max(margin, Math.min(y, window.innerHeight - height - margin))
    setPos({ left, top })
  }, [x, y])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [onClose])

  const act = (fn: () => void) => {
    fn()
    onClose()
  }

  const aspect = p.aspect ?? 'auto'
  const fit = p.fit ?? 'contain'
  const rotate = p.rotate ?? 0
  const nextRotate = (((rotate + 90) % 360) as RotateAngle)
  const sleepMode = p.sleepTimer?.mode ?? 'off'
  const abLabel =
    p.abLoop?.a != null && p.abLoop?.b != null
      ? '清除 A-B 循环'
      : p.abLoop?.a != null
        ? '设定 B 点'
        : '设定 A 点'

  return (
    <div
      ref={menuRef}
      className="hud-context"
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      onWheel={(e) => e.stopPropagation()}
    >
      <section className="hud-context-group">
        <header>画面</header>
        <div className="hud-context-pills">
          {ASPECTS.map((item) => (
            <button
              key={item.value}
              role="menuitem"
              className={aspect === item.value ? 'active' : ''}
              onClick={() => act(() => void window.desktop.control({ action: 'setAspect', aspect: item.value }))}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="hud-context-pills">
          <button
            role="menuitem"
            className={fit === 'contain' ? 'active' : ''}
            onClick={() => act(() => void window.desktop.control({ action: 'setFit', mode: 'contain' }))}
          >
            适应窗口
          </button>
          <button
            role="menuitem"
            className={fit === 'cover' ? 'active' : ''}
            onClick={() => act(() => void window.desktop.control({ action: 'setFit', mode: 'cover' }))}
          >
            填充裁剪
          </button>
        </div>
        <button
          role="menuitem"
          onClick={() => act(() => void window.desktop.control({ action: 'rotate', angle: nextRotate }))}
        >
          <RotateCw size={14} />
          <span>旋转 90°</span>
          {rotate !== 0 && <small>{rotate}°</small>}
        </button>
        <button
          role="menuitem"
          onClick={() => act(() => void window.desktop.control({ action: 'resetEq' }))}
        >
          <RotateCcw size={14} />
          <span>还原画面调色</span><small>Q</small>
        </button>
      </section>

      <section className="hud-context-group">
        <header>音频</header>
        <div className="hud-context-inline">
          <span className="hud-context-label">延迟 {formatDelayMs(p.audioDelay)}</span>
          <div className="hud-context-mini">
            <button
              role="menuitem"
              onClick={() => act(() => void window.desktop.control({ action: 'adjustAudioDelay', delta: -0.05 }))}
            >
              -50ms
            </button>
            <button
              role="menuitem"
              onClick={() => act(() => void window.desktop.control({ action: 'adjustAudioDelay', delta: 0.05 }))}
            >
              +50ms
            </button>
            <button
              role="menuitem"
              onClick={() => act(() => void window.desktop.control({ action: 'setAudioDelay', value: 0 }))}
            >
              归零
            </button>
          </div>
        </div>
        <button
          role="menuitem"
          onClick={() => act(() => void window.desktop.control({ action: 'mute' }))}
        >
          {p.mute ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span>{p.mute ? '取消静音' : '静音'}</span>
        </button>
      </section>

      <section className="hud-context-group">
        <header>字幕</header>
        <div className="hud-context-inline">
          <span className="hud-context-label">延迟 {formatDelayMs(p.subDelay)}</span>
          <div className="hud-context-mini">
            <button
              role="menuitem"
              onClick={() => act(() => void window.desktop.control({ action: 'adjustSubDelay', delta: -0.05 }))}
            >
              -50ms
            </button>
            <button
              role="menuitem"
              onClick={() => act(() => void window.desktop.control({ action: 'adjustSubDelay', delta: 0.05 }))}
            >
              +50ms
            </button>
            <button
              role="menuitem"
              onClick={() => act(() => void window.desktop.control({ action: 'setSubDelay', value: 0 }))}
            >
              归零
            </button>
          </div>
        </div>
        <button role="menuitem" onClick={() => act(onLoadSub)}>
          <Captions size={14} />
          <span>加载本地字幕…</span>
        </button>
      </section>

      <section className="hud-context-group">
        <header>观影工具</header>
        <button
          role="menuitem"
          className={p.abLoop?.a != null ? 'active' : ''}
          onClick={() => act(() => void window.desktop.control({ action: 'abLoop' }))}
        >
          <Repeat size={14} />
          <span>{abLabel}</span>
        </button>
        <div className="hud-context-pills">
          <button
            role="menuitem"
            title="保存含字幕截图 (Ctrl+Alt+E)"
            onClick={() => act(() => void window.desktop.control({ action: 'screenshot', withSub: true }))}
          >
            <Camera size={14} />
            <span>截图（含字幕）</span>
          </button>
          <button
            role="menuitem"
            title="保存原画截图 (Ctrl+E)"
            onClick={() => act(() => void window.desktop.control({ action: 'screenshot', withSub: false }))}
          >
            <Camera size={14} />
            <span>截图（无字幕）</span>
          </button>
        </div>
        <button role="menuitem" onClick={() => act(onAddBookmark)}>
          <BookmarkPlus size={14} />
          <span>添加书签</span>
        </button>
        <div className="hud-context-pills">
          <button
            role="menuitem"
            className={sleepMode === 'off' ? 'active' : ''}
            onClick={() => act(() => void window.desktop.control({ action: 'setSleepTimer', mode: 'off' }))}
          >
            <Timer size={13} />
            <span>关闭</span>
          </button>
          <button
            role="menuitem"
            className={sleepMode === 'end-of-file' ? 'active' : ''}
            onClick={() =>
              act(() => void window.desktop.control({ action: 'setSleepTimer', mode: 'end-of-file' }))
            }
          >
            本集结束
          </button>
          <button
            role="menuitem"
            className={sleepMode === 'minutes' ? 'active' : ''}
            onClick={() =>
              act(() =>
                void window.desktop.control({ action: 'setSleepTimer', mode: 'minutes', minutes: 30 }),
              )
            }
          >
            30 分钟
          </button>
        </div>
      </section>

      <section className="hud-context-group">
        <header>窗口</header>
        <button
          role="menuitem"
          className={p.mini ? 'active' : ''}
          onClick={() => act(() => void window.desktop.playerWindow({ action: 'mini' }))}
        >
          <PictureInPicture2 size={14} />
          <span>{p.mini ? '退出小窗' : '置顶小窗'}</span>
        </button>
        <button
          role="menuitem"
          onClick={() => act(() => void window.desktop.playerWindow({ action: 'fullscreen' }))}
        >
          {p.fullscreen ? <Minimize size={14} /> : <Maximize size={14} />}
          <span>{p.fullscreen ? '退出全屏' : '全屏'}</span>
        </button>
        <button role="menuitem" onClick={() => act(onToggleStats)}>
          <Info size={14} />
          <span>播放信息</span>
        </button>
      </section>
    </div>
  )
}
