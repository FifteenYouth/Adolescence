import { useEffect, useRef, useState } from 'react'
import {
  PictureInPicture2,
  Square,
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
  SkipBack,
  SkipForward,
  FastForward,
  ListVideo,
  Layers,
  AudioLines,
} from 'lucide-react'
import { idle, type Playback, type Track } from '../../shared/types'

import { useTimeline } from './useTimeline'
import { ConnectionNotice } from './ConnectionNotice'

const desktop = window.desktop
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2]

function mbps(bits: number) {
  return (bits / 1e6).toFixed(bits < 1e6 ? 2 : 1) + ' Mbps'
}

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
  const { slider, position: current, dragging } = useTimeline(p)
  const [menu, setMenu] = useState<'audio' | 'sub' | 'speed' | 'queue' | 'variant' | null>(null)
  const [entries, setEntries] = useState<string[]>([])
  const nowPlaying = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (menu !== 'queue') return
    let disposed = false
    void desktop
      .queue()
      .then((items) => {
        if (!disposed) setEntries(items)
      })
      .catch(() => {
        if (!disposed) setMenu(null)
      })
    return () => {
      disposed = true
    }
  }, [menu, p.queueRevision, p.queueSize])
  useEffect(() => {
    if (menu === 'queue') nowPlaying.current?.scrollIntoView({ block: 'nearest' })
  }, [menu, entries, p.queueIndex])
  useEffect(() => {
    setMenu(null)
  }, [p.queueIndex, p.itemId])
  const [showStats, setShowStats] = useState(false)
  const [hovered, setHovered] = useState(false)
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    document.documentElement.classList.add('player-hud-mode')
    const unsub = desktop.subscribe((next) => setPlayback(next))
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (!e.altKey && !e.metaKey && !e.shiftKey) e.preventDefault()
        return
      }
      if (!e.repeat) void desktop.playerWindow({ action: 'wake' })
      if (e.target instanceof HTMLInputElement && e.key.startsWith('Arrow') && !e.ctrlKey) return
      if (e.ctrlKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault()
        if (!e.repeat) void desktop.control({ action: e.key === 'ArrowRight' ? 'next' : 'previous' })
      } else if (e.code === 'Space') {
        e.preventDefault()
        void desktop.control({ action: 'pause' })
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
    const pinned = hovered || menu !== null || showStats || dragging
    void desktop.playerWindow({ action: 'pin', pinned })
  }, [hovered, menu, showStats, dragging])

  const audioTracks = p.tracks.filter((t) => t.type === 'audio')
  const subTracks = p.tracks.filter((t) => t.type === 'sub')
  const duration = p.duration || 0
  const remaining = Math.max(0, duration - current)
  const fillPct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0
  const volPct = p.mute ? 0 : Math.min(100, Math.max(0, p.volume))
  const paused = p.status === 'paused'
  const opening = p.status === 'loading' || p.status === 'idle'
  const decoder = opening ? undefined : p.decoder && p.decoder !== 'no' ? '硬解' : '软解'
  const actual = !p.remote
    ? '本地文件'
    : p.cacheIdle && !p.buffering
      ? p.lastNetworkBitrate
        ? '上次 ' + mbps(p.lastNetworkBitrate)
        : '缓存充足'
      : p.networkBitrate == null
        ? '采样中…'
        : mbps(p.networkBitrate)
  const wait = opening ? 'loading' : p.buffering ? 'buffering' : p.seeking ? 'seeking' : undefined
  const label = opening ? p.loadingText || '正在加载视频' : p.buffering ? '正在缓冲' : '正在跳转'
  const percentage = p.buffering ? p.bufferPercent : undefined

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return
    suppressClick.current = false
    if (
      p.fullscreen ||
      (e.target as Element).closest('button,input,.hud-dock,.hud-stats,.network-notice,.hud-skip')
    )
      return
    suppressClick.current = e.target !== e.currentTarget
    dragRef.current = { id: e.pointerId, x: e.screenX, y: e.screenY }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.id !== e.pointerId || p.fullscreen) return
    const dx = e.screenX - dragRef.current.x
    const dy = e.screenY - dragRef.current.y
    if (Math.hypot(dx, dy) >= (suppressClick.current ? 1 : 4)) {
      suppressClick.current = true
      dragRef.current.x = e.screenX
      dragRef.current.y = e.screenY
      void desktop.playerWindow({ action: 'drag', dx, dy })
    }
  }
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.id === e.pointerId) {
      if (e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId)
      dragRef.current = null
    }
  }

  return (
    <div
      className={
        'hud-root' + (opening || !p.videoReady ? ' hud-black' : '') + (opening ? ' hud-loading' : '')
      }
      data-wait={wait}
      data-state={p.status}
      data-controls={p.controlsHidden || p.boosting ? 'hidden' : 'visible'}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onMouseMove={() => void desktop.playerWindow({ action: 'wake' })}
      onClick={(e) => {
        if (e.target === e.currentTarget && !suppressClick.current) {
          if (menu) setMenu(null)
          else void desktop.control({ action: 'pause' })
        }
      }}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget && !suppressClick.current)
          void desktop.playerWindow({ action: 'fullscreen' })
      }}
    >
      <div className="hud-scrim" aria-hidden="true" />
      {p.remote && <ConnectionNotice urgent={!!(wait || p.syncFailed)} />}
      {p.segment && !wait && !p.boosting && !menu && !showStats && (
        <div className="hud-skip">
          <button onClick={() => desktop.control({ action: 'skipSegment' })}>
            <SkipForward />
            跳过{p.segment.kind === 'intro' ? '片头' : '片尾'}
          </button>
          <button
            aria-label="忽略本次跳过"
            onClick={() => desktop.control({ action: 'dismissSegment' })}
          >
            <X />
          </button>
        </div>
      )}
      {p.boosting && (
        <div className="hud-boost" role="status" aria-label="临时二倍速">
          <FastForward size={15} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />
          2×
        </div>
      )}

      <div
        className="hud-top"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <div className="lights flex">
          <button
            aria-label="关闭播放器"
            title="停止并返回"
            onClick={() => desktop.playerWindow({ action: 'close' })}
          >
            <X />
          </button>
          <button
            aria-label="最小化"
            title="最小化"
            onClick={() => desktop.playerWindow({ action: 'minimize' })}
          >
            <Minus />
          </button>
          <button
            aria-label="最大化或还原"
            title="最大化或还原"
            onClick={() => desktop.playerWindow({ action: 'maximize' })}
          >
            <Maximize />
          </button>
        </div>
        <div className="hud-title">
          <strong className="truncate">{p.title || 'Adolescence'}</strong>
          <small className="truncate">
            {[p.subTitle, p.syncFailed ? '进度未同步' : undefined, decoder, p.videoSize, p.subtitle]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        <div className="hud-tools">
          {p.variants.length > 1 && (
            <button
              aria-label="播放版本"
              title="切换播放版本"
              className={menu === 'variant' ? 'active' : ''}
              onClick={() => setMenu(menu === 'variant' ? null : 'variant')}
            >
              <Layers />
            </button>
          )}
          <button
            className={showStats ? 'active' : ''}
            aria-label="播放信息"
            title="播放信息 (I)"
            onClick={() => setShowStats((v) => !v)}
          >
            <Info />
          </button>
          <button
            aria-label={p.mini ? '退出小窗' : '小窗播放'}
            title={p.mini ? '退出小窗' : '小窗播放并置顶'}
            aria-pressed={!!p.mini}
            className={p.mini ? 'active' : ''}
            onClick={() => void desktop.playerWindow({ action: 'mini' })}
          >
            <PictureInPicture2 />
          </button>
          <button
            aria-label={p.fullscreen ? '退出全屏' : '全屏'}
            title={p.fullscreen ? '退出全屏 (F)' : '全屏 (F)'}
            onClick={() => void desktop.playerWindow({ action: 'fullscreen' })}
          >
            {p.fullscreen ? <Minimize /> : <Maximize />}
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
            <span>解码方式</span>
            <b>{decoder ?? '初始化中'}</b>
          </div>
          <div>
            <span>分辨率</span>
            <b>{p.videoSize || '—'}</b>
          </div>
          <div>
            <span>播放速度</span>
            <b>{p.speed}×</b>
          </div>
          <div title="优先显示视频流码率，缺失时用片源总码率估算">
            <span>视频码率</span>
            <b>
              {p.videoBitrate
                ? mbps(p.videoBitrate)
                : p.sourceBitrate
                  ? '约 ' + mbps(p.sourceBitrate)
                  : '—'}
            </b>
          </div>
          <div title="最近一秒的网络读取速率。缓存充足时暂停下载，显示上次有数据时的速率。">
            <span>实际码率</span>
            <b>{actual}</b>
          </div>
          <div>
            <span>已缓冲</span>
            <b>{p.cacheSeconds != null ? p.cacheSeconds.toFixed(1) + ' 秒' : '—'}</b>
          </div>
          <div>
            <span>掉帧</span>
            <b>{p.droppedFrames ?? '—'}</b>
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

      {wait && (
        <div className="hud-wait" role="status">
          <span>
            {label}
            {percentage != null ? ' · ' + percentage + '%' : ''}
          </span>
          <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentage}
          >
            <i style={percentage != null ? { width: percentage + '%' } : undefined} />
          </div>
        </div>
      )}

      <div
        className="hud-dock"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {menu && (
          <div className={'hud-menu ' + (menu === 'queue' ? 'hud-queue' : '')} role="menu">
            {menu === 'queue' && (
              <>
                <div className="queue-head">
                  <h3>
                    播放队列{' '}
                    <small>
                      {p.queueIndex + 1} / {p.queueSize}
                    </small>
                  </h3>
                  <button
                    role="switch"
                    aria-label="自动连播"
                    aria-checked={p.autoplay}
                    onClick={() => desktop.control({ action: 'toggleAutoplay' })}
                  >
                    自动连播
                    <i />
                  </button>
                </div>
                <div className="queue-items">
                  {entries.map((title, index) => (
                    <div
                      key={index}
                      ref={p.queueIndex === index ? nowPlaying : null}
                      className={p.queueIndex === index ? 'queue-row current' : 'queue-row'}
                    >
                      <button
                        role="menuitem"
                        aria-current={p.queueIndex === index}
                        title={title}
                        disabled={p.status === 'loading'}
                        onClick={() => {
                          void desktop.control({ action: 'jump', index })
                          setMenu(null)
                        }}
                      >
                        {p.queueIndex === index ? (
                          <AudioLines />
                        ) : (
                          <span className="queue-num">{index + 1}</span>
                        )}
                        <span className="truncate">{title}</span>
                      </button>
                      {p.queueIndex !== index && (
                        <button
                          className="remove-entry"
                          title="从队列移除"
                          aria-label={'移除 ' + title}
                          disabled={p.status === 'loading'}
                          onClick={() => desktop.control({ action: 'remove', index })}
                        >
                          <X />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
            {menu === 'variant' && (
              <>
                <h3>播放版本</h3>
                {p.variants.map((label, index) => (
                  <button
                    key={index}
                    role="menuitem"
                    className={index === p.variant ? 'selected' : ''}
                    disabled={p.status === 'loading'}
                    onClick={() => {
                      void desktop.control({ action: 'variant', index })
                      setMenu(null)
                    }}
                  >
                    {label}
                    {index === p.variant && <Check />}
                  </button>
                ))}
              </>
            )}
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
              aria-label="停止"
              title="停止播放"
              onClick={() => desktop.control({ action: 'stop' })}
            >
              <Square />
            </button>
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
            {p.queueSize > 1 && (
              <button
                aria-label="上一集"
                title="上一集 (Ctrl ←)"
                disabled={p.queueIndex === 0 || p.status === 'loading'}
                onClick={() => desktop.control({ action: 'previous' })}
              >
                <SkipBack fill="currentColor" />
              </button>
            )}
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
            {p.queueSize > 1 && (
              <button
                aria-label="下一集"
                title="下一集 (Ctrl →)"
                disabled={p.queueIndex + 1 >= p.queueSize || p.status === 'loading'}
                onClick={() => desktop.control({ action: 'next' })}
              >
                <SkipForward fill="currentColor" />
              </button>
            )}
          </div>

          <div className="hud-options">
            <button
              aria-label="播放队列"
              title="播放队列"
              aria-expanded={menu === 'queue'}
              className={menu === 'queue' ? 'active' : ''}
              onClick={() => setMenu(menu === 'queue' ? null : 'queue')}
            >
              <ListVideo />
            </button>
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
            {...slider}
            className="hud-slider hud-seek"
            title="按住 Shift 精确定位"
            style={{ ['--fill' as string]: `${fillPct}%` }}
          />
          <time>-{clock(remaining)}</time>
        </div>
      </div>
    </div>
  )
}
