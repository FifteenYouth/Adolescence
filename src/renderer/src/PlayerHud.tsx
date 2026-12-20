import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  Info,
  Minus,
  Maximize,
  Minimize,
  X,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Languages,
  Captions,
  Check,
} from 'lucide-react'
import { idle, type Playback, type Track } from '../../shared/types'

const desktop = window.desktop
const SPEEDS = [0.75, 1, 1.25, 1.5, 2]

function clock(n: number) {
  if (!Number.isFinite(n) || n < 0) return '00:00'
  const h = Math.floor(n / 3600)
  const m = Math.floor(n / 60) % 60
  const s = Math.floor(n % 60)
  if (h > 0) return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':')
  return [m, s].map((x) => String(x).padStart(2, '0')).join(':')
}

function trackLabel(t: Track, index: number) {
  const base = t.title || (t.type === 'sub' ? `字幕 ${index + 1}` : `音轨 ${index + 1}`)
  const extras = [t.lang, t.codec, t.external ? '外挂' : undefined].filter(Boolean)
  return extras.length ? `${base} (${extras.join(' · ')})` : base
}

export function PlayerHud() {
  const [p, setPlayback] = useState<Playback>(idle)
  const [dragTime, setDragTime] = useState<number>()
  const [menu, setMenu] = useState<'audio' | 'sub' | 'speed' | null>(null)
  const [showStats, setShowStats] = useState(false)
  const [hovered, setHovered] = useState(false)
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  useEffect(() => {
    document.documentElement.classList.add('player-hud-mode')
    const unsub = desktop.subscribe((next) => setPlayback(next))
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        void desktop.control({ action: 'pause' })
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        void desktop.control({ action: 'seekBy', delta: -10 })
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        void desktop.control({ action: 'seekBy', delta: 10 })
      } else if (e.key === 'f' || e.key === 'F') {
        void desktop.playerWindow({ action: 'fullscreen' })
      } else if (e.key === 'i' || e.key === 'I') {
        setShowStats((v) => !v)
      } else if (e.key === 'Escape') {
        if (menu) setMenu(null)
        else if (p.fullscreen) void desktop.playerWindow({ action: 'fullscreen' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.documentElement.classList.remove('player-hud-mode')
      unsub()
      window.removeEventListener('keydown', onKey)
    }
  }, [menu, p.fullscreen])

  useEffect(() => {
    const pinned = hovered || menu !== null || showStats
    void desktop.playerWindow({ action: 'pin', pinned })
  }, [hovered, menu, showStats])

  const audioTracks = p.tracks.filter((t) => t.type === 'audio')
  const subTracks = p.tracks.filter((t) => t.type === 'sub')
  const current = dragTime ?? p.time
  const duration = p.duration || 0
  const remaining = Math.max(0, duration - current)
  const fillPct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0
  const volPct = p.mute ? 0 : Math.min(100, Math.max(0, p.volume))
  const paused = p.status === 'paused'

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button,input')) return
    dragRef.current = { x: e.screenX, y: e.screenY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    const dx = e.screenX - dragRef.current.x
    const dy = e.screenY - dragRef.current.y
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      dragRef.current.moved = true
      dragRef.current.x = e.screenX
      dragRef.current.y = e.screenY
      void desktop.playerWindow({ action: 'drag', dx, dy })
    }
  }
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      if (e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId)
      dragRef.current = null
    }
  }

  return (
    <div
      className={p.status === 'loading' ? 'hud-root hud-loading' : 'hud-root'}
      data-state={p.status}
      onMouseMove={() => void desktop.playerWindow({ action: 'wake' })}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (menu) setMenu(null)
          else void desktop.control({ action: 'pause' })
        }
      }}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget) void desktop.playerWindow({ action: 'fullscreen' })
      }}
    >
      <div className="hud-scrim" aria-hidden="true" />

      <div
        className="hud-top"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
      >
        <button
          className="hud-circle"
          aria-label="停止并返回"
          title="停止并返回"
          onClick={() => void desktop.playerWindow({ action: 'close' })}
        >
          <ChevronLeft />
        </button>
        <div className="hud-title">
          <strong className="truncate">{p.title || 'Adolescence'}</strong>
          <small className="truncate">
            {[
              p.subTitle,
              p.status === 'loading' ? '正在打开…' : undefined,
              p.decoder,
              p.videoSize,
              p.subtitle,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        <div className="hud-tools">
          <button
            className={showStats ? 'active' : ''}
            aria-label="播放信息"
            title="播放信息 (I)"
            onClick={() => setShowStats((v) => !v)}
          >
            <Info />
          </button>
          <button
            aria-label="最小化"
            title="最小化"
            onClick={() => void desktop.playerWindow({ action: 'minimize' })}
          >
            <Minus />
          </button>
          <button
            aria-label={p.fullscreen ? '退出全屏' : '全屏'}
            title={p.fullscreen ? '退出全屏 (F)' : '全屏 (F)'}
            onClick={() => void desktop.playerWindow({ action: 'fullscreen' })}
          >
            {p.fullscreen ? <Minimize /> : <Maximize />}
          </button>
          <button
            aria-label="关闭播放器"
            title="关闭播放器"
            onClick={() => void desktop.playerWindow({ action: 'close' })}
          >
            <X />
          </button>
        </div>
      </div>

      {showStats && (
        <aside
          className="hud-stats"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          <div>
            <span>硬件解码</span>
            <b>{p.decoder || '软解'}</b>
          </div>
          <div>
            <span>分辨率</span>
            <b>{p.videoSize || '—'}</b>
          </div>
          <div>
            <span>播放速度</span>
            <b>{p.speed}×</b>
          </div>
          <div>
            <span>当前字幕</span>
            <b>{p.subtitle || '无'}</b>
          </div>
          <div>
            <span>进度</span>
            <b>
              {clock(p.time)} / {clock(duration)}
            </b>
          </div>
        </aside>
      )}

      {p.status === 'loading' && (
        <div className="hud-center-badge" aria-live="polite">
          正在缓冲直链…
        </div>
      )}

      <div
        className="hud-dock"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {menu && (
          <div className="hud-menu" role="menu">
            {menu === 'speed' && (
              <>
                <h3>播放速度</h3>
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    role="menuitem"
                    className={p.speed === s ? 'selected' : ''}
                    onClick={() => {
                      void desktop.control({ action: 'speed', value: s })
                      setMenu(null)
                    }}
                  >
                    <span>{s}×</span>
                    {p.speed === s && <Check size={14} />}
                  </button>
                ))}
              </>
            )}
            {menu === 'audio' && (
              <>
                <h3>音轨</h3>
                {audioTracks.length === 0 ? (
                  <p className="hud-menu-empty">未检测到可选音轨</p>
                ) : (
                  audioTracks.map((t, i) => (
                    <button
                      key={t.id}
                      role="menuitem"
                      className={t.selected ? 'selected' : ''}
                      onClick={() => {
                        void desktop.control({ action: 'setAudio', id: t.id })
                        setMenu(null)
                      }}
                    >
                      <span className="truncate">{trackLabel(t, i)}</span>
                      {t.selected && <Check size={14} />}
                    </button>
                  ))
                )}
              </>
            )}
            {menu === 'sub' && (
              <>
                <h3>字幕</h3>
                <button
                  role="menuitem"
                  className={!subTracks.some((t) => t.selected) ? 'selected' : ''}
                  onClick={() => {
                    void desktop.control({ action: 'setSubtitle', id: 0 })
                    setMenu(null)
                  }}
                >
                  <span>关闭字幕</span>
                  {!subTracks.some((t) => t.selected) && <Check size={14} />}
                </button>
                {subTracks.map((t, i) => (
                  <button
                    key={t.id}
                    role="menuitem"
                    className={t.selected ? 'selected' : ''}
                    onClick={() => {
                      void desktop.control({ action: 'setSubtitle', id: t.id })
                      setMenu(null)
                    }}
                  >
                    <span className="truncate">{trackLabel(t, i)}</span>
                    {t.selected && <Check size={14} />}
                  </button>
                ))}
              </>
            )}
          </div>
        )}

        <div className="hud-row">
          <div className="hud-sound">
            <button
              aria-label={p.mute ? '取消静音' : '静音'}
              title={p.mute ? '取消静音' : '静音'}
              onClick={() => void desktop.control({ action: 'mute' })}
            >
              {p.mute || p.volume === 0 ? <VolumeX /> : <Volume2 />}
            </button>
            <input
              className="hud-slider hud-vol"
              type="range"
              aria-label="音量"
              min={0}
              max={100}
              value={volPct}
              style={{ ['--fill' as string]: `${volPct}%` }}
              onChange={(e) => void desktop.control({ action: 'volume', value: +e.target.value })}
            />
          </div>

          <div className="hud-center">
            <button
              aria-label="后退 10 秒"
              title="后退 10 秒"
              onClick={() => void desktop.control({ action: 'seekBy', delta: -10 })}
            >
              <RotateCcw />
            </button>
            <button
              className="hud-play-btn"
              aria-label={paused ? '继续' : '暂停'}
              title={paused ? '继续 (Space)' : '暂停 (Space)'}
              onClick={() => void desktop.control({ action: 'pause' })}
            >
              {paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
            </button>
            <button
              aria-label="前进 10 秒"
              title="前进 10 秒"
              onClick={() => void desktop.control({ action: 'seekBy', delta: 10 })}
            >
              <RotateCw />
            </button>
          </div>

          <div className="hud-options">
            <button
              className={`hud-speed ${menu === 'speed' ? 'active' : ''}`}
              aria-label="播放速度"
              title="播放速度"
              onClick={() => setMenu(menu === 'speed' ? null : 'speed')}
            >
              {p.speed}×
            </button>
            <button
              className={menu === 'audio' ? 'active' : ''}
              aria-label="音轨"
              title="音轨"
              onClick={() => setMenu(menu === 'audio' ? null : 'audio')}
            >
              <Languages />
            </button>
            <button
              className={menu === 'sub' ? 'active' : ''}
              aria-label="字幕"
              title="字幕"
              onClick={() => setMenu(menu === 'sub' ? null : 'sub')}
            >
              <Captions />
            </button>
          </div>
        </div>

        <div className="hud-seek-row">
          <time>{clock(current)}</time>
          <input
            className="hud-slider hud-seek"
            type="range"
            aria-label="进度"
            min={0}
            max={duration || 1}
            step="0.1"
            value={Math.min(current, duration || 1)}
            style={{ ['--fill' as string]: `${fillPct}%` }}
            onChange={(e) => setDragTime(+e.target.value)}
            onPointerUp={(e) => {
              void desktop.control({ action: 'seek', time: +e.currentTarget.value })
              setDragTime(undefined)
            }}
            onKeyUp={(e) => {
              void desktop.control({ action: 'seek', time: +e.currentTarget.value })
              setDragTime(undefined)
            }}
          />
          <time>-{clock(remaining)}</time>
        </div>
      </div>
    </div>
  )
}
