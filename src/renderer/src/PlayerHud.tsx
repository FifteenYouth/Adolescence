import { isSubtitleFile } from '../../shared/subtitles'
import { ChoiceMenu } from './ChoiceMenu'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ChevronDown,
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
  SlidersHorizontal,
  Repeat,
  Camera,
  BookmarkPlus,
  Trash2,
} from 'lucide-react'
import {
  idle,
  type AspectMode,
  type Bookmark,
  type Playback,
  type PlayerMenuFolder,
  type RotateAngle,
  type Track,
  type VideoEq,
  type VideoSettingsSection,
} from '../../shared/types'
import { defaults, speedOptions, type Preferences } from '../../shared/preferences'

import { useTimeline } from './useTimeline'
import { SeekBar } from './SeekBar'
import { clock } from '../../shared/playbackTime'
import { matchPlayerShortcut, playerShortcuts, stepPlaybackSpeed } from '../../shared/playerShortcuts'
import { ConnectionNotice } from './ConnectionNotice'
import { MiniResizeHandles } from './MiniResizeHandles'
import { PlayerContextMenu } from './PlayerContextMenu'
import { Settings } from './Settings'
import { applyAppearance, resolveTheme } from './theme'
import './player-glass.css'

const desktop = window.desktop
const SPEEDS = [...speedOptions]
const ASPECTS: { value: AspectMode; label: string }[] = [
  { value: 'auto', label: '自动' },
  { value: '16:9', label: '16:9' },
  { value: '4:3', label: '4:3' },
  { value: '21:9', label: '21:9' },
]
const EQ_FIELDS: { key: keyof VideoEq; label: string }[] = [
  { key: 'brightness', label: '亮度' },
  { key: 'contrast', label: '对比度' },
  { key: 'saturation', label: '饱和度' },
  { key: 'gamma', label: 'Gamma' },
]

function mbps(bits: number) {
  return (bits / 1e6).toFixed(bits < 1e6 ? 2 : 1) + ' Mbps'
}

function trackLabel(t: Track, index: number) {
  const base = t.title || (t.type === 'sub' ? `字幕 ${index + 1}` : `音轨 ${index + 1}`)
  const extras = [t.lang, t.codec, t.external ? '外挂' : undefined].filter(Boolean)
  return extras.length ? `${base} (${extras.join(' · ')})` : base
}

function formatDelayMs(seconds = 0) {
  const ms = Math.round(seconds * 1000)
  return ms === 0 ? '0ms' : `${ms > 0 ? '+' : ''}${ms}ms`
}

function pressureLabel(pressure: NonNullable<Playback['networkPressure']>) {
  if (pressure === 'good') return '流畅'
  if (pressure === 'tight') return '偏紧'
  return '缓冲中'
}

export function PlayerHud() {
  const [p, setPlayback] = useState<Playback>(idle)
  const latestPlayback = useRef<Playback>(idle)
  const [prefs, setPrefs] = useState<Preferences>(defaults)
  const [systemDark, setSystemDark] = useState(() => resolveTheme('system') === 'dark')
  const prefsRevision = useRef(0)
  const { slider, position: current, dragging } = useTimeline(p)
  const [menu, setMenu] = useState<'audio' | 'sub' | 'speed' | 'queue' | 'variant' | 'tools' | null>(
    null,
  )
  const [toolsTab, setToolsTab] = useState<'video' | 'tracks' | 'tools'>('video')
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; serial: number } | null>(null)
  const [settingsModal, setSettingsModal] = useState<{ section?: VideoSettingsSection; id: number } | null>(null)
  const settingsSerial = useRef(0)
  const openSettings = useCallback((section?: VideoSettingsSection) => {
    setMenu(null)
    setContextMenu(null)
    setHovered(false)
    setSettingsModal({ section, id: ++settingsSerial.current })
  }, [])
  const menuSerial = useRef(0)
  const lastContextRequest = useRef<{x:number;y:number;at:number}|undefined>(undefined)
  const openContextMenu = useCallback(({x,y}:{x:number;y:number}) => {
    const last=lastContextRequest.current
    const at=performance.now()
    if(last && at-last.at<120 && Math.hypot(last.x-x,last.y-y)<3) return
    lastContextRequest.current={x,y,at}
    setMenu(null)
    setHovered(false)
    setContextMenu({x,y,serial:++menuSerial.current})
  }, [])
  useEffect(() => desktop.onPlayerContextMenu?.(openContextMenu), [openContextMenu])
  const heldArrowKeys = useRef(new Set<string>())
  const [entries, setEntries] = useState<string[]>([])
  const [folderSnapshot, setFolderSnapshot] = useState<{ serial: number; timelineId?: string; folders: PlayerMenuFolder[] }>()
  useEffect(() => {
    if (!contextMenu || p.sourceKind !== 'local') return
    let disposed = false
    const finish = (folders: PlayerMenuFolder[]) => {
      if (!disposed) setFolderSnapshot({ serial: contextMenu.serial, timelineId: p.timelineId, folders })
    }
    void desktop.playerMenuFolders().then(finish).catch(() => finish([]))
    return () => { disposed = true }
  }, [contextMenu?.serial, p.sourceKind, p.timelineId])
  const foldersCurrent = p.sourceKind === 'local' && folderSnapshot?.serial === contextMenu?.serial &&
    folderSnapshot?.timelineId === p.timelineId
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [bookmarkNote, setBookmarkNote] = useState('')
  const [toastText, setToastText] = useState<string | null>(null)
  const menuErrorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(menuErrorTimer.current), [])
  const [showStats, setShowStats] = useState(false)
  const [hovered, setHovered] = useState(false)
  const lastPointer = useRef<{ x: number; y: number } | undefined>(undefined)
  const [manualPin, setManualPin] = useState(false)
  const nowPlaying = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null)
  const suppressClick = useRef(false)
  const lastLiftRef = useRef<boolean | null>(null)

  const itemKey = p.itemId || p.title || 'local'

  const loadPrefs = useCallback(() => {
    const revision = ++prefsRevision.current
    void desktop
      .preferences()
      .then((next) => {
        if (next && revision === prefsRevision.current) setPrefs(next)
      })
      .catch(() => {})
  }, [])

  const loadBookmarks = useCallback(() => {
    void desktop
      .bookmarks(itemKey)
      .then((list) => {
        setBookmarks(Array.isArray(list) ? list : [])
      })
      .catch(() => {
        setBookmarks([])
      })
  }, [itemKey])

  useEffect(() => {
    const stop = desktop.onPreferencesChanged?.((next) => {
      ++prefsRevision.current
      setPrefs(next)
    })
    loadPrefs()
    window.addEventListener('focus', loadPrefs)
    return () => {
      ++prefsRevision.current
      stop?.()
      window.removeEventListener('focus', loadPrefs)
    }
  }, [loadPrefs])

  useEffect(() => {
    applyAppearance(prefs)
  }, [
    prefs.theme,
    prefs.glassClarity,
    prefs.reduceTransparency,
    prefs.accentColor,
    prefs.ambientStrength,
    prefs.cardRadius,
    prefs.reduceMotion,
  ])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (p.status === 'loading') loadPrefs()
  }, [p.status, loadPrefs])

  useEffect(() => {
    loadBookmarks()
  }, [loadBookmarks])

  useEffect(() => {
    if (menu === 'tools') loadBookmarks()
  }, [menu, loadBookmarks])

  useEffect(() => {
    if (menu !== 'queue' && !contextMenu) return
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
  }, [menu, !!contextMenu, p.queueRevision, p.queueSize])

  useEffect(() => {
    if (menu === 'queue') nowPlaying.current?.scrollIntoView({ block: 'nearest' })
  }, [menu, entries, p.queueIndex])

  useEffect(() => {
    setMenu(null)
    setContextMenu(null)
  }, [p.queueIndex, p.itemId])

  // Electron clones the toast object with every playback snapshot. Only a new
  // toast event should start a timer, not a clock tick carrying the same one.
  const toastId = p.toast?.id
  const toastMessage = p.toast?.text
  useEffect(() => {
    setToastText(toastMessage ?? null)
    if (toastMessage === undefined) return
    const timer = setTimeout(() => setToastText(null), 2200)
    return () => clearTimeout(timer)
  }, [toastId, toastMessage])

  const hudActive = p.status !== 'idle' && !p.controlsHidden && p.boostSpeed === undefined
  useEffect(() => {
    if (prefs.liftSubtitlesWithHud) {
      if (lastLiftRef.current !== hudActive) {
        lastLiftRef.current = hudActive
        void desktop.control({ action: 'hudLift', active: hudActive }).catch(() => {})
      }
    } else if (lastLiftRef.current) {
      lastLiftRef.current = false
      void desktop.control({ action: 'hudLift', active: false }).catch(() => {})
    }
  }, [hudActive, prefs.liftSubtitlesWithHud])

  useEffect(() => {
    document.documentElement.classList.add('player-hud-mode')
    const unsub = desktop.subscribe(next => {
      const previous = latestPlayback.current
      latestPlayback.current = next
      if (previous.sourceKind !== next.sourceKind || previous.timelineId !== next.timelineId) {
        // Reset synchronously with the IPC snapshot, so a native right-click
        // arriving immediately after a source change is not closed by a later effect.
        lastContextRequest.current = undefined
        setContextMenu(null)
      }
      setPlayback(next)
    })
    // The first native snapshot can precede React's effect on a fast open/reload.
    void desktop.playerWindow({ action: 'sync' })
    return () => {
      unsub()
      document.documentElement.classList.remove('player-hud-mode')
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (contextMenu || settingsModal || e.defaultPrevented || e.isComposing || document.querySelector(':popover-open')) return
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key === ',') {
        e.preventDefault()
        if (!e.repeat) openSettings()
        return
      }
      const target = e.target
      if (target instanceof HTMLElement && (
        target.isContentEditable || target.closest('textarea,select,[role="textbox"]') ||
        (target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button'].includes(target.type))
      )) {
        if (e.key === 'Escape') {
          setMenu(null)
          setContextMenu(null)
          target.blur()
        }
        return
      }
      if (e.key === 'Tab') void desktop.playerWindow({ action: 'wake' })
      if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        if (!e.repeat) {
          heldArrowKeys.current.add(e.key)
          void desktop.playerWindow({ action: 'arrow', key: e.key, phase: 'down' })
        }
        return
      }
      if (target instanceof HTMLInputElement && e.key.startsWith('Arrow') && !e.ctrlKey) return
      const shortcut = matchPlayerShortcut(e.key, e.ctrlKey, e.altKey, e.shiftKey, e.metaKey)
      if (shortcut) {
        e.preventDefault()
        if (!e.repeat || playerShortcuts[shortcut].repeat) void desktop.control({ action: 'shortcut', key: shortcut })
        return
      }
      if (e.altKey || e.metaKey || e.shiftKey) return
      if (e.ctrlKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault()
        if (!e.repeat) void desktop.control({ action: e.key === 'ArrowRight' ? 'next' : 'previous' })
      } else if (e.ctrlKey) return
      else if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) void desktop.control({ action: 'pause' })
      } else if (e.key === 'f' || e.key === 'F') {
        if (!e.repeat) void desktop.playerWindow({ action: 'fullscreen' })
      } else if (e.key === 'i' || e.key === 'I') {
        if (!e.repeat) setShowStats((v) => !v)
      } else if (e.key === 'Escape') {
        if (contextMenu) setContextMenu(null)
        else if (menu) setMenu(null)
        else if (p.fullscreen) void desktop.playerWindow({ action: 'fullscreen' })
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && heldArrowKeys.current.delete(e.key))
        void desktop.playerWindow({ action: 'arrow', key: e.key, phase: 'up' })
    }
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu, contextMenu, settingsModal, p.fullscreen, openSettings])

  useEffect(() => {
    if (p.controlsHidden || p.boostSpeed !== undefined || p.status === 'playing') setHovered(false)
  }, [p.controlsHidden, p.boostSpeed, p.timelineId, p.status])

  useEffect(() => {
    const pinned =
      (!p.controlsHidden && hovered) ||
      menu !== null ||
      contextMenu !== null ||
      settingsModal !== null ||
      showStats ||
      dragging ||
      manualPin
    void desktop.playerWindow({ action: 'pin', pinned })
  }, [p.controlsHidden, hovered, menu, contextMenu, settingsModal, showStats, dragging, manualPin])

  const audioTracks = p.tracks.filter((t) => t.type === 'audio')
  const subTracks = p.tracks.filter((t) => t.type === 'sub')
  const secondaryTracks = [
    { value: '0', content: '关闭' },
    ...subTracks.map((t, i) => ({ value: String(t.id), content: trackLabel(t, i) })),
  ]
  const duration = p.duration || 0
  const volMax = p.volumeMax ?? prefs.volumeMax ?? 100
  const volDisplay = p.mute ? 0 : Math.min(volMax, Math.max(0, p.volume))
  const volFillPct = volMax > 0 ? (volDisplay / volMax) * 100 : 0
  const paused = p.status === 'paused'
  const opening = p.status === 'loading' || p.status === 'idle'
  const decoder = opening ? undefined : p.decoder && p.decoder !== 'no' ? '硬解' : '软解'
  const decoderDetail = opening
    ? '初始化中'
    : !p.decoder || p.decoder === 'no'
      ? '软解'
      : `硬解 ${p.hwdecCopy ? '回拷' : '零拷贝'}`
  const codecLine = [p.videoCodec?.split(' / ')[0], p.fps ? p.fps.toFixed(2) + ' fps' : undefined]
    .filter(Boolean)
    .join(' · ')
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

  const handleLoadSub = useCallback(() => {
    void desktop
      .selectSubtitleFile()
      .then((subPath) => {
        if (subPath) return desktop.control({ action: 'loadSubtitle', path: subPath })
      })
      .catch(() => {})
  }, [])

  const handleAddBookmark = useCallback(
    (note = '') => {
      const time = Math.max(0, p.time || 0)
      void desktop
        .addBookmark({ itemKey, time, note: note.trim() })
        .then(() => {
          setBookmarkNote('')
          loadBookmarks()
        })
        .catch(() => {})
    },
    [itemKey, p.time, loadBookmarks],
  )

  const handleDeleteBookmark = useCallback(
    (id: string) => {
      void desktop
        .deleteBookmark(id)
        .then(() => loadBookmarks())
        .catch(() => {})
    },
    [loadBookmarks],
  )

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return
    suppressClick.current = false
    if (
      p.fullscreen ||
      (e.target as Element).closest(
        'button,input,select,.hud-dock,.hud-menu,.hud-context,.hud-stats,.network-notice,.hud-skip',
      )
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

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY === 0) return
    if (
      (e.target as Element).closest(
        '.hud-menu,.hud-context,.hud-context-layer,.hud-stats,.network-notice,.hud-skip',
      )
    )
      return
    const action = prefs.wheelAction ?? 'volume'
    if (action === 'none') return
    void desktop.playerWindow({ action: 'wake' })
    const dir = e.deltaY < 0 ? 1 : -1
    if (action === 'volume') {
      const next = Math.max(0, Math.min(volMax, Math.round(p.volume + dir * 5)))
      void desktop.control({ action: 'volume', value: next })
    } else if (action === 'seek') {
      void desktop.control({ action: 'seekBy', delta: dir * 5 })
    } else if (action === 'speed') {
      const next = stepPlaybackSpeed(p.speed, dir)
      if (next !== p.speed) void desktop.control({ action: 'speed', value: next })
    }
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    const files = Array.from(e.dataTransfer.files)
    const subFile = files.find((f) => isSubtitleFile(f.name))
    if (!subFile) return
    const filePath = desktop.pathForFile?.(subFile)
    if (typeof filePath === 'string' && filePath.trim()) {
      void desktop.control({ action: 'loadSubtitle', path: filePath }).catch(() => {})
    }
  }

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
    e.preventDefault()
    openContextMenu({x:e.clientX,y:e.clientY})
  }

  const hudAlpha = Math.max(0.15, Math.min(0.95, (prefs.hudOpacity ?? defaults.hudOpacity) / 100))
  const hudPanelAlpha = Math.max(0.4, Math.min(0.98, (prefs.hudPanelOpacity ?? defaults.hudPanelOpacity) / 100))
  const appTheme = prefs.theme === 'system' ? (systemDark ? 'dark' : 'light') : prefs.theme
  const hudTheme = prefs.hudTheme === 'follow' || !prefs.hudTheme ? appTheme : prefs.hudTheme
  const aspect = p.aspect ?? 'auto'
  const fit = p.fit ?? 'contain'
  const rotate = p.rotate ?? 0
  const eq = p.eq ?? { brightness: 0, contrast: 0, saturation: 0, gamma: 0 }
  const sleepMode = p.sleepTimer?.mode ?? 'off'
  const abState =
    p.abLoop?.a != null && p.abLoop?.b != null
      ? `${clock(p.abLoop.a)} – ${clock(p.abLoop.b)}（点击清除）`
      : p.abLoop?.a != null
        ? `A: ${clock(p.abLoop.a)}（点击设定 B）`
        : '未设置（点击设定 A）'

  return (
    <>
    <div
      className={
        'hud-root' +
        (opening || !p.videoReady ? ' hud-black' : '') +
        (opening ? ' hud-loading' : '') +
        (prefs.hudStyle === 'minimal' ? ' hud-minimal' : '')
      }
      style={{
        ['--hud-alpha' as string]: String(hudAlpha),
        ['--hud-panel-alpha' as string]: String(hudPanelAlpha),
      } as CSSProperties}
      data-hud-theme={hudTheme}
      data-hud-scrim={prefs.hudScrim ? 'true' : 'false'}
      data-wait={wait}
      data-state={p.status}
      data-source-kind={p.sourceKind}
      data-fullscreen={p.fullscreen ? 'true' : 'false'}
      data-controls={hudActive ? 'visible' : 'hidden'}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onMouseMove={(e) => {
        const last = lastPointer.current
        lastPointer.current = { x: e.screenX, y: e.screenY }
        // Showing a window under a stationary mouse can synthesize enter/move events.
        // The native screen-coordinate watcher also handles the very first real move.
        if (last && (last.x !== e.screenX || last.y !== e.screenY) && (e.movementX || e.movementY)) {
          void desktop.playerWindow({ action: 'wake' })
        }
      }}
      onWheel={handleWheel}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={handleDrop}
      onContextMenu={handleContextMenu}
      onClick={(e) => {
        if (e.target === e.currentTarget && !suppressClick.current) {
          if (contextMenu) setContextMenu(null)
          else if (menu) setMenu(null)
          else if (prefs.singleClick === 'pause') void desktop.control({ action: 'pause' })
          else if (prefs.singleClick === 'toggle-hud') {
            if (p.controlsHidden) void desktop.playerWindow({ action: 'wake' })
            else setManualPin((v) => !v)
          }
        }
      }}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget && !suppressClick.current) {
          if (prefs.doubleClick === 'fullscreen') void desktop.playerWindow({ action: 'fullscreen' })
          else if (prefs.doubleClick === 'pause') void desktop.control({ action: 'pause' })
        }
      }}
    >
      <div className="hud-scrim" aria-hidden="true" />
      {p.remote && <ConnectionNotice urgent={!!(wait || p.syncFailed)} />}
      {toastText && (
        <div className="hud-toast" role="status" aria-live="polite">
          {toastText}
        </div>
      )}
      {p.segment && !wait && p.boostSpeed === undefined && !menu && !showStats && (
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
      {p.boostSpeed !== undefined && (
        <div className="hud-boost" role="status" aria-label={`临时倍速 ${p.boostSpeed}×`}>
          <FastForward size={15} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />
          {p.boostSpeed}×
        </div>
      )}

      <div
        className="hud-top"
        onMouseEnter={() => { if (!p.controlsHidden) setHovered(true) }}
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
        {prefs.showTopTitle !== false && (
          <div className="hud-title">
            <strong className="truncate">{p.title || 'Adolescence'}</strong>
            <small className="truncate">
              {[p.subTitle, p.syncFailed ? '进度未同步' : undefined, decoder, p.videoSize, p.subtitle]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
        )}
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
          onMouseEnter={() => { if (!p.controlsHidden) setHovered(true) }}
          onMouseLeave={() => setHovered(false)}
        >
          <div>
            <span>解码方式</span>
            <b title={p.decoder}>{decoderDetail}</b>
          </div>
          <div>
            <span>分辨率</span>
            <b>{p.videoSize || '—'}</b>
          </div>
          <div>
            <span>视频编码</span>
            <b title={p.videoCodec}>{codecLine || '—'}</b>
          </div>
          <div>
            <span>渲染预设</span>
            <b>{p.renderPreset === 'balanced' ? '均衡默认' : p.renderPreset === 'fast' ? '省电核显' : p.renderPreset === 'high-quality' ? '高画质影院' : '—'}</b>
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
            <span>掉帧 / 延迟帧</span>
            <b>
              {p.droppedFrames ?? '—'} / {p.delayedFrames ?? '—'}
            </b>
          </div>
          {p.remote && p.networkPressure && (
            <div>
              <span>网络压力</span>
              <b>{pressureLabel(p.networkPressure)}</b>
            </div>
          )}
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
        onMouseEnter={() => { if (!p.controlsHidden) setHovered(true) }}
        onMouseLeave={() => setHovered(false)}
      >
        {menu && (
          <div
            key={menu}
            className={
              'hud-menu ' +
              (menu === 'queue' ? 'hud-queue' : menu === 'tools' ? 'hud-tools-menu' : '')
            }
            role={menu === 'tools' ? 'dialog' : 'menu'}
            aria-label={menu === 'tools' ? '画面与工具' : undefined}
          >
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
                {p.variants.map((variantLabel, index) => (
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
                    {variantLabel}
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
            {menu === 'tools' && (
              <>
                <button type="button" className="hud-tools-dismiss" aria-label="关闭画面与工具" onClick={() => setMenu(null)}><X size={16} /></button>
                <div className="hud-tools-tabs" role="tablist" aria-label="画面与工具标签">
                  <button
                    role="tab"
                    aria-selected={toolsTab === 'video'}
                    className={toolsTab === 'video' ? 'active' : ''}
                    onClick={() => setToolsTab('video')}
                  >
                    画面
                  </button>
                  <button
                    role="tab"
                    aria-selected={toolsTab === 'tracks'}
                    className={toolsTab === 'tracks' ? 'active' : ''}
                    onClick={() => setToolsTab('tracks')}
                  >
                    轨道
                  </button>
                  <button
                    role="tab"
                    aria-selected={toolsTab === 'tools'}
                    className={toolsTab === 'tools' ? 'active' : ''}
                    onClick={() => setToolsTab('tools')}
                  >
                    工具
                  </button>
                </div>

                {toolsTab === 'video' && (
                  <div className="hud-tools-body">
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">画面比例</span>
                      <div className="hud-tools-pills">
                        {ASPECTS.map((item) => (
                          <button
                            key={item.value}
                            className={aspect === item.value ? 'active' : ''}
                            onClick={() =>
                              void desktop.control({ action: 'setAspect', aspect: item.value })
                            }
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">缩放与旋转</span>
                      <div className="hud-tools-pills">
                        <button
                          className={fit === 'contain' ? 'active' : ''}
                          onClick={() =>
                            void desktop.control({ action: 'setFit', mode: 'contain' })
                          }
                        >
                          适应
                        </button>
                        <button
                          className={fit === 'cover' ? 'active' : ''}
                          onClick={() => void desktop.control({ action: 'setFit', mode: 'cover' })}
                        >
                          填充
                        </button>
                        <button
                          onClick={() =>
                            void desktop.control({
                              action: 'rotate',
                              angle: (((rotate + 90) % 360) as RotateAngle),
                            })
                          }
                        >
                          旋转 90°{rotate ? ` (${rotate}°)` : ''}
                        </button>
                      </div>
                    </div>
                    <div className="hud-tools-section">
                      <div className="hud-tools-head-row">
                        <span className="hud-tools-label">画面调色</span>
                        <button
                          className="hud-tools-link"
                          title="还原画面调色 (Q)"
                          onClick={() => void desktop.control({ action: 'resetEq' })}
                        >
                          一键还原
                        </button>
                      </div>
                      <div className="hud-eq-list">
                        {EQ_FIELDS.map((field) => {
                          const value = eq[field.key] ?? 0
                          const pct = ((value + 50) / 100) * 100
                          return (
                            <label key={field.key} className="hud-eq-row" title={{ brightness: 'W / E', contrast: 'R / T', saturation: 'Y / U', gamma: 'Alt+W / Alt+E' }[field.key]}>
                              <span>{field.label}</span>
                              <input
                                type="range"
                                className="hud-slider"
                                aria-label={field.label}
                                min={-50}
                                max={50}
                                value={value}
                                style={{ ['--fill' as string]: `${pct}%` }}
                                onChange={(e) =>
                                  void desktop.control({
                                    action: 'setEq',
                                    eq: { [field.key]: +e.target.value },
                                  })
                                }
                              />
                              <b>{value > 0 ? `+${value}` : value}</b>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {toolsTab === 'tracks' && (
                  <div className="hud-tools-body">
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">音频延迟</span>
                      <div className="hud-delay-row">
                        <button
                          onClick={() =>
                            void desktop.control({ action: 'adjustAudioDelay', delta: -0.05 })
                          }
                        >
                          -50ms
                        </button>
                        <b>{formatDelayMs(p.audioDelay)}</b>
                        <button
                          onClick={() =>
                            void desktop.control({ action: 'adjustAudioDelay', delta: 0.05 })
                          }
                        >
                          +50ms
                        </button>
                        <button
                          onClick={() => void desktop.control({ action: 'setAudioDelay', value: 0 })}
                        >
                          归零
                        </button>
                      </div>
                    </div>
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">字幕延迟</span>
                      <div className="hud-delay-row">
                        <button
                          onClick={() =>
                            void desktop.control({ action: 'adjustSubDelay', delta: -0.05 })
                          }
                        >
                          -50ms
                        </button>
                        <b>{formatDelayMs(p.subDelay)}</b>
                        <button
                          onClick={() =>
                            void desktop.control({ action: 'adjustSubDelay', delta: 0.05 })
                          }
                        >
                          +50ms
                        </button>
                        <button
                          onClick={() => void desktop.control({ action: 'setSubDelay', value: 0 })}
                        >
                          归零
                        </button>
                      </div>
                    </div>
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">副字幕轨道</span>
                      <ChoiceMenu
                        name="secondary-track"
                        label="副字幕轨道"
                        value={String(p.secondarySubId ?? 0)}
                        options={secondaryTracks}
                        change={id => void desktop.control({ action: 'setSecondarySubtitle', id: Number(id) })}
                      >
                        <span className="truncate">{secondaryTracks.find(t => t.value === String(p.secondarySubId))?.content ?? '关闭'}</span>
                        <ChevronDown />
                      </ChoiceMenu>
                    </div>
                    <button className="hud-tools-action" onClick={handleLoadSub}>
                      <Captions size={15} />
                      <span>加载本地字幕</span>
                    </button>
                  </div>
                )}

                {toolsTab === 'tools' && (
                  <div className="hud-tools-body">
                    <div className="hud-tools-section">
                      <button
                        className={'hud-tools-action ' + (p.abLoop?.a != null ? 'active' : '')}
                        onClick={() => void desktop.control({ action: 'abLoop' })}
                      >
                        <Repeat size={15} />
                        <span>A-B 循环：{abState}</span>
                      </button>
                    </div>
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">截图</span>
                      <div className="hud-tools-pills">
                        <button
                          onClick={() =>
                            void desktop.control({ action: 'screenshot', withSub: true })
                          }
                          title="保存含字幕截图 (Ctrl+Alt+E)"
                        >
                          <Camera size={14} />
                          <span>含字幕</span>
                        </button>
                        <button
                          onClick={() =>
                            void desktop.control({ action: 'screenshot', withSub: false })
                          }
                          title="保存原画截图 (Ctrl+E)"
                        >
                          <Camera size={14} />
                          <span>原画</span>
                        </button>
                      </div>
                    </div>
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">定时停止</span>
                      <div className="hud-tools-pills">
                        <button
                          className={sleepMode === 'off' ? 'active' : ''}
                          onClick={() =>
                            void desktop.control({ action: 'setSleepTimer', mode: 'off' })
                          }
                        >
                          关闭
                        </button>
                        <button
                          className={sleepMode === 'end-of-file' ? 'active' : ''}
                          onClick={() =>
                            void desktop.control({ action: 'setSleepTimer', mode: 'end-of-file' })
                          }
                        >
                          本集结束
                        </button>
                        {[15, 30, 60].map((minutes) => (
                          <button
                            key={minutes}
                            className={sleepMode === 'minutes' ? 'active' : ''}
                            onClick={() =>
                              void desktop.control({
                                action: 'setSleepTimer',
                                mode: 'minutes',
                                minutes,
                              })
                            }
                          >
                            {minutes} 分
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="hud-tools-section">
                      <span className="hud-tools-label">时间书签</span>
                      <form
                        className="hud-bookmark-form"
                        onSubmit={(e) => {
                          e.preventDefault()
                          handleAddBookmark(bookmarkNote)
                        }}
                      >
                        <input
                          type="text"
                          placeholder={`备注 (${clock(p.time)})`}
                          value={bookmarkNote}
                          onChange={(e) => setBookmarkNote(e.target.value)}
                        />
                        <button type="submit">
                          <BookmarkPlus size={14} />
                          <span>添加书签</span>
                        </button>
                      </form>
                      <div className="hud-bookmark-list">
                        {bookmarks.length === 0 ? (
                          <p className="hud-menu-empty">暂无书签</p>
                        ) : (
                          bookmarks.map((b) => (
                            <div className="hud-bookmark-row" key={b.id}>
                              <button
                                onClick={() =>
                                  void desktop.control({ action: 'seek', time: b.time })
                                }
                              >
                                <time>{clock(b.time)}</time>
                                <span className="truncate">{b.note || '书签'}</span>
                              </button>
                              <button
                                className="hud-bookmark-del"
                                aria-label={`删除书签 ${clock(b.time)}`}
                                title="删除书签"
                                onClick={() => handleDeleteBookmark(b.id)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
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
              max={volMax}
              value={volDisplay}
              style={{ ['--fill' as string]: `${volFillPct}%` }}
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
              onClick={() => {
                if (paused) setHovered(false)
                void desktop.control({ action: 'pause' })
              }}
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
              title="播放速度：X 减速 / C 加速 / Z 恢复 1×"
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
            <button
              className={menu === 'tools' ? 'active' : ''}
              aria-label="画面与工具"
              title="画面与工具"
              aria-expanded={menu === 'tools'}
              onClick={() => setMenu(menu === 'tools' ? null : 'tools')}
            >
              <SlidersHorizontal />
            </button>
          </div>
        </div>

        <SeekBar p={p} current={current} slider={slider} menuOpen={!!menu} bookmarks={bookmarks} />
      </div>

      {contextMenu && (
        <PlayerContextMenu
          key={contextMenu.serial}
          x={contextMenu.x}
          y={contextMenu.y}
          p={p}
          prefs={prefs}
          entries={entries}
          folders={foldersCurrent ? folderSnapshot?.folders ?? [] : []}
          foldersLoading={!foldersCurrent}
          bookmarks={bookmarks}
          onClose={() => { setContextMenu(null); setHovered(false); lastContextRequest.current=undefined }}
          onError={message => {
            clearTimeout(menuErrorTimer.current)
            setToastText(message)
            menuErrorTimer.current=setTimeout(() => setToastText(null),2200)
          }}
          onAddBookmark={() => handleAddBookmark('')}
          onLoadSub={handleLoadSub}
          onToggleStats={() => setShowStats((v) => !v)}
          onOpenSettings={openSettings}
        />
      )}
    </div>
    {p.mini && !p.fullscreen && !settingsModal && !contextMenu && !menu && <MiniResizeHandles />}
    {settingsModal && (
      <Settings
        mode="player"
        initialTab={settingsModal.section ? 'video' : 'appearance'}
        jump={settingsModal.section ? { section: settingsModal.section, id: settingsModal.id } : undefined}
        close={() => setSettingsModal(null)}
      />
    )}
    </>
  )
}
