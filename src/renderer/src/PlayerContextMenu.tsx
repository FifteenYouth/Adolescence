import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bookmark,
  Camera,
  Captions,
  Check,
  ChevronRight,
  Film,
  FolderOpen,
  ListVideo,
  Monitor,
  Play,
  Settings,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react'
import type {
  Bookmark as SavedBookmark,
  Controls,
  Playback,
  Track,
  VideoEq,
  VideoSettingsSection,
  PlayerMenuFolder,
} from '../../shared/types'
import { speedOptions, type Preferences } from '../../shared/preferences'
import { clock } from '../../shared/playbackTime'

type Entry = {
  id: string
  label: string
  icon?: ReactNode
  shortcut?: string
  detail?: string
  descriptionRow?: boolean
  selected?: boolean
  disabled?: boolean
  children?: Entry[]
  invoke?: () => void | Promise<void>
}
type Props = {
  x: number
  y: number
  p: Playback
  prefs: Preferences
  entries: string[]
  folders: PlayerMenuFolder[]
  foldersLoading: boolean
  bookmarks: SavedBookmark[]
  onClose: () => void
  onAddBookmark: () => void
  onLoadSub: () => void
  onToggleStats: () => void
  onOpenSettings: (section?: VideoSettingsSection) => void
  onError: (message: string) => void
}
function item(
  id: string,
  label: string,
  invoke: Entry['invoke'],
  options: Partial<Entry> = {},
): Entry {
  return { id, label, invoke, ...options }
}
function submenu(id: string, label: string, children: Entry[], icon?: ReactNode): Entry {
  return { id, label, children, icon }
}
function delayText(seconds = 0) {
  return (seconds > 0 ? '+' : '') + Math.round(seconds * 1000) + 'ms'
}
function trackText(t: Track, i: number) {
  return [
    t.title || (t.type === 'audio' ? '音轨 ' : '字幕 ') + (i + 1),
    t.lang,
    t.codec,
    t.external && '外挂',
  ]
    .filter(Boolean)
    .join(' · ')
}
function makeMenu(props: Props): Entry[] {
  const { p, prefs, entries, folders, foldersLoading, bookmarks, onAddBookmark, onLoadSub, onToggleStats, onOpenSettings } = props
  const desktop = window.desktop
  const control = (id: string, label: string, value: Controls, options: Partial<Entry> = {}) =>
    item(id, label, () => desktop.control(value), options)
  const choose = (id: string, label: string, value: Controls, selected: boolean) =>
    control(id, label, value, { selected })
  const windowAction = (
    id: string,
    label: string,
    action: 'fullscreen' | 'mini' | 'maximize' | 'minimize' | 'close',
    options: Partial<Entry> = {},
  ) => item(id, label, () => desktop.playerWindow({ action }), options)
  const host = (
    id: string,
    label: string,
    action: 'openFile' | 'openFolder' | 'openUrl' | 'settings',
  ) => item(id, label, () => desktop.playerMenuAction({ action }))
  // These options are persisted immediately by Settings but this mpv process
  // only consumes them at initial launch. Display configured values, not a
  // claim that the running video pipeline already changed.
  const videoSetting = (
    id: string,
    label: string,
    section: VideoSettingsSection,
    configured: string,
  ) => item(id, label, () => onOpenSettings(section), {
    detail: configured + ' · 重新打开影片后生效',
    descriptionRow: true,
  })
  const hwdecLabel = {
    'auto-safe': '自动安全',
    d3d11va: '零拷贝',
    'd3d11va-copy': '回拷',
    no: '软解',
  }[prefs.hwdec] ?? '自动安全'
  const deinterlaceLabel = { no: '关闭', auto: '自动检测', yes: '强制开启' }[prefs.deinterlace] ?? '关闭'
  const toneMappingLabel = {
    auto: '自动',
    'bt.2446a': 'BT.2446a',
    spline: 'Spline',
    'st2094-40': 'ST 2094-40',
    hable: 'Hable',
  }[prefs.toneMapping] ?? '自动'
  const shortcuts = (
    id: string,
    label: string,
    key: Extract<Controls, { action: 'shortcut' }>['key'],
    shortcut: string,
  ) => control(id, label, { action: 'shortcut', key }, { shortcut })
  const tracks = p.tracks.filter((t) => t.type === 'audio')
  const subs = p.tracks.filter((t) => t.type === 'sub')
  const eqFields = [
    ['brightness', '亮度', 'w', 'e', 'W', 'E'],
    ['contrast', '对比度', 'r', 't', 'R', 'T'],
    ['saturation', '饱和度', 'y', 'u', 'Y', 'U'],
    ['gamma', 'Gamma', 'Alt+w', 'Alt+e', 'Alt+W', 'Alt+E'],
  ] as const
  const eqList = eqFields.map(([key, label, less, more, lessHint, moreHint]) => ({
    ...submenu(key, label, [
      shortcuts(key + '-down', '降低 1', less, lessHint),
      shortcuts(key + '-up', '提高 1', more, moreHint),
    ]),
    detail: String(p.eq?.[key as keyof VideoEq] ?? 0),
  }))
  const abLabel =
    p.abLoop?.a == null ? '设置 A 点' : p.abLoop.b == null ? '设置 B 点' : '清除 A-B 循环'
  const queueItems = entries.map((label, index) =>
    choose('entry-' + index, label, { action: 'jump', index }, index === p.queueIndex),
  )
  return [
    submenu(
      'open',
      '打开',
      [
        ...(p.sourceKind === 'local' ? [host('open-file', '打开本地文件…', 'openFile')] : []),
        host('open-url', '打开网络地址…', 'openUrl'),
      ],
      <FolderOpen />,
    ),
    ...(p.sourceKind === 'local' ? [
      submenu('open-folder', '本地文件夹', [
        ...(foldersLoading
          ? [{ id: 'folder-loading', label: '正在读取…', disabled: true }]
          : folders.length
            ? folders.map(folder => item(
                'folder-' + folder.id, folder.label,
                () => desktop.playerMenuAction({ action: 'openLibraryFolder', folderId: folder.id }),
                { disabled: !folder.online, detail: folder.online ? undefined : '离线' },
              ))
            : [{ id: 'folder-empty', label: '暂无已添加文件夹', disabled: true }]),
        host('folder-browse', '选择其他文件夹…', 'openFolder'),
      ], <FolderOpen />),
    ] : []),
    submenu(
      'playback',
      '播放控制',
      [
        control(
          'pause',
          p.status === 'paused' ? '继续播放' : '暂停',
          { action: 'pause' },
          { shortcut: 'Space' },
        ),
        control('stop', '停止播放', { action: 'stop' }),
        control('start', '跳到开头', { action: 'seek', time: 0 }),
        control(
          'back',
          '快退 ' + prefs.seekBackwardSeconds + ' 秒',
          { action: 'seekBy', delta: -prefs.seekBackwardSeconds },
          { shortcut: '←' },
        ),
        control(
          'forward',
          '快进 ' + prefs.seekForwardSeconds + ' 秒',
          { action: 'seekBy', delta: prefs.seekForwardSeconds },
          { shortcut: '→' },
        ),
        control('frame-back', '上一帧', { action: 'frameBackStep' }, { shortcut: ',' }),
        control('frame-next', '下一帧', { action: 'frameStep' }, { shortcut: '.' }),
        control(
          'previous',
          '上一集',
          { action: 'previous' },
          { disabled: p.queueIndex <= 0, shortcut: 'Ctrl+←' },
        ),
        control(
          'next',
          '下一集',
          { action: 'next' },
          { disabled: p.queueIndex + 1 >= p.queueSize, shortcut: 'Ctrl+→' },
        ),
        submenu('speed', '播放速度', [
          shortcuts('speed-down', '降低倍速', 'x', 'X'),
          shortcuts('speed-up', '提高倍速', 'c', 'C'),
          shortcuts('speed-reset', '恢复 1×', 'z', 'Z'),
          ...speedOptions.map((s) =>
            choose('rate-' + s, s + '×', { action: 'speed', value: s }, p.speed === s),
          ),
        ]),
        ...(p.segment
          ? [
              control('skip', p.segment.kind === 'intro' ? '跳过片头' : '跳过片尾', {
                action: 'skipSegment',
              }),
            ]
          : []),
      ],
      <Play />,
    ),
    submenu(
      'queue',
      '播放列表',
      [
        control('autoplay', '自动连播', { action: 'toggleAutoplay' }, { selected: p.autoplay }),
        submenu(
          'jump',
          '跳到队列条目',
          queueItems.length
            ? queueItems
            : [{ id: 'queue-empty', label: '暂无队列', disabled: true }],
        ),
        {
          ...submenu(
            'variants',
            '播放版本',
            p.variants.map((label, index) =>
              choose('variant-' + index, label, { action: 'variant', index }, p.variant === index),
            ),
          ),
          disabled: !p.variants.length,
        },
      ],
      <ListVideo />,
    ),
    submenu(
      'bookmarks',
      '书签',
      [
        item('bookmark-add', '添加时间点书签', onAddBookmark),
        submenu(
          'bookmark-jump',
          '跳到书签',
          bookmarks.length
            ? bookmarks.map((b) =>
                control(
                  'bookmark-' + b.id,
                  b.note || '书签',
                  { action: 'seek', time: b.time },
                  { detail: clock(b.time) },
                ),
              )
            : [{ id: 'no-bookmark', label: '暂无书签', disabled: true }],
        ),
      ],
      <Bookmark />,
    ),
    submenu(
      'video',
      '视频',
      [
        submenu(
          'aspect',
          '画面比例',
          (['auto', '16:9', '4:3', '21:9'] as const).map((value) =>
            choose(
              'aspect-' + value,
              value === 'auto' ? '自动' : value,
              { action: 'setAspect', aspect: value },
              (p.aspect ?? 'auto') === value,
            ),
          ),
        ),
        submenu('fit', '显示方式', [
          choose(
            'contain',
            '适应窗口',
            { action: 'setFit', mode: 'contain' },
            (p.fit ?? 'contain') === 'contain',
          ),
          choose('cover', '填充裁剪', { action: 'setFit', mode: 'cover' }, p.fit === 'cover'),
        ]),
        submenu(
          'rotate',
          '旋转画面',
          ([0, 90, 180, 270] as const).map((angle) =>
            choose(
              'rotate-' + angle,
              angle + '°',
              { action: 'rotate', angle },
              (p.rotate ?? 0) === angle,
            ),
          ),
        ),
        control(
          'hflip',
          '水平镜像',
          { action: 'toggleHflip' },
          { selected: !!p.hflip, shortcut: 'Ctrl+Z' },
        ),
        control(
          'vflip',
          '垂直翻转',
          { action: 'toggleVflip' },
          { selected: !!p.vflip, shortcut: 'Ctrl+P' },
        ),
        submenu('zoom', '画面缩放', [
          choose('zoom-reset', '恢复正常', { action: 'setZoom', value: 0 }, (p.zoom ?? 0) === 0),
          control('zoom-out', '缩小', {
            action: 'setZoom',
            value: Math.max(-1, (p.zoom ?? 0) - 0.1),
          }),
          control('zoom-in', '放大', {
            action: 'setZoom',
            value: Math.min(2, (p.zoom ?? 0) + 0.1),
          }),
        ]),
        submenu('eq', '画面调色', [
          ...eqList,
          control('eq-reset', '还原画面调色', { action: 'resetEq' }, { shortcut: 'Q' }),
        ]),
        videoSetting('pixel-shaders', '像素着色器（GLSL）…', 'shaders', (prefs.glslShaders?.length ?? 0) + ' 个'),
        videoSetting('hdr-tone-mapping', 'HDR / 色调映射…', 'hdr', prefs.hdrPassthrough ? '直通' : toneMappingLabel),
        videoSetting('hardware-decode', '硬件解码…', 'decoder', hwdecLabel),
        videoSetting('deinterlace', '反交错（去隔行）…', 'deinterlace', deinterlaceLabel),
      ],
      <Film />,
    ),
    submenu(
      'audio',
      '音频',
      [
        submenu(
          'audio-track',
          '音轨',
          tracks.length
            ? tracks.map((t, i) =>
                choose(
                  'audio-' + t.id,
                  trackText(t, i),
                  { action: 'setAudio', id: t.id },
                  t.selected,
                ),
              )
            : [{ id: 'no-audio', label: '暂无音轨', disabled: true }],
        ),
        submenu(
          'audio-device',
          '音频输出设备',
          p.audioDevices?.length
            ? p.audioDevices.map((d) =>
                choose(
                  'device-' + d.name,
                  d.description || d.name,
                  { action: 'setAudioDevice', name: d.name },
                  d.name === p.audioDevice,
                ),
              )
            : [{ id: 'no-device', label: '暂无设备信息', disabled: true }],
        ),
        shortcuts('vol-up', '增大音量', 'UP', '↑'),
        shortcuts('vol-down', '减小音量', 'DOWN', '↓'),
        control('mute', '静音', { action: 'mute' }, { selected: p.mute, shortcut: 'M' }),
        {
          ...submenu('audio-delay', '音频延迟', [
            control('audio-delay-less', '减少 50ms', { action: 'adjustAudioDelay', delta: -0.05 }),
            control('audio-delay-more', '增加 50ms', { action: 'adjustAudioDelay', delta: 0.05 }),
            control('audio-delay-zero', '归零', { action: 'setAudioDelay', value: 0 }),
          ]),
          detail: delayText(p.audioDelay),
        },
      ],
      <Volume2 />,
    ),
    submenu(
      'subtitle',
      '字幕',
      [
        submenu('subtitle-track', '主字幕', [
          choose(
            'sub-off',
            '关闭字幕',
            { action: 'setSubtitle', id: 0 },
            !subs.some((t) => t.selected),
          ),
          ...subs.map((t, i) =>
            choose('sub-' + t.id, trackText(t, i), { action: 'setSubtitle', id: t.id }, t.selected),
          ),
        ]),
        submenu('secondary-track', '副字幕', [
          choose(
            'second-off',
            '关闭副字幕',
            { action: 'setSecondarySubtitle', id: 0 },
            !p.secondarySubId,
          ),
          ...subs.map((t, i) =>
            choose(
              'second-' + t.id,
              trackText(t, i),
              { action: 'setSecondarySubtitle', id: t.id },
              p.secondarySubId === t.id,
            ),
          ),
        ]),
        item('load-sub', '加载本地字幕…', onLoadSub),
        {
          ...submenu('sub-delay', '字幕延迟', [
            control('sub-delay-less', '减少 50ms', { action: 'adjustSubDelay', delta: -0.05 }),
            control('sub-delay-more', '增加 50ms', { action: 'adjustSubDelay', delta: 0.05 }),
            control('sub-delay-zero', '归零', { action: 'setSubDelay', value: 0 }),
          ]),
          detail: delayText(p.subDelay),
        },
      ],
      <Captions />,
    ),
    submenu(
      'capture',
      '截图',
      [
        control(
          'shot-raw',
          '保存原画截图（无字幕）',
          { action: 'screenshot', withSub: false },
          { shortcut: 'Ctrl+E' },
        ),
        control(
          'shot-sub',
          '保存含字幕截图',
          { action: 'screenshot', withSub: true },
          { shortcut: 'Ctrl+Alt+E' },
        ),
      ],
      <Camera />,
    ),
    submenu(
      'tools',
      '工具',
      [
        control('ab', abLabel, { action: 'abLoop' }),
        submenu('sleep', '定时关闭', [
          choose(
            'sleep-off',
            '关闭定时',
            { action: 'setSleepTimer', mode: 'off' },
            (p.sleepTimer?.mode ?? 'off') === 'off',
          ),
          choose(
            'sleep-end',
            '本集结束',
            { action: 'setSleepTimer', mode: 'end-of-file' },
            p.sleepTimer?.mode === 'end-of-file',
          ),
          control(
            'sleep-30',
            '30 分钟',
            { action: 'setSleepTimer', mode: 'minutes', minutes: 30 },
            { detail: p.sleepTimer?.mode === 'minutes' ? '定时中' : undefined },
          ),
          control('sleep-60', '60 分钟', { action: 'setSleepTimer', mode: 'minutes', minutes: 60 }),
        ]),
        item('stats', '播放信息', onToggleStats, { shortcut: 'I' }),
      ],
      <SlidersHorizontal />,
    ),
    submenu(
      'window',
      '窗口',
      [
        windowAction('full', p.fullscreen ? '退出全屏' : '全屏', 'fullscreen', { shortcut: 'F' }),
        windowAction('mini', p.mini ? '退出小窗' : '置顶小窗', 'mini'),
        windowAction('maximize', '最大化 / 还原', 'maximize'),
        windowAction('minimize', '最小化', 'minimize'),
      ],
      <Monitor />,
    ),
    { ...item('settings', '选项 / 设置…', () => onOpenSettings()), icon: <Settings /> },
    windowAction('close', '关闭播放器', 'close', { icon: <X /> }),
  ]
}

type Panel = { items: Entry[]; label: string }

/** Root and all flyouts remain siblings in HUD-local coordinates, not native/screen coordinates. */
export function PlayerContextMenu(props: Props) {
  const { x, y, onClose, onError } = props
  const rootItems = makeMenu(props)
  const [path, setPath] = useState<string[]>([])
  const layer = useRef<HTMLDivElement>(null)
  const panelRefs = useRef<(HTMLDivElement | null)[]>([])
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const focusTarget = useRef<{ depth: number; id?: string } | undefined>({ depth: 0 })
  const panels: Panel[] = [{ items: rootItems, label: '播放器菜单' }]
  for (const id of path) {
    const parent = panels[panels.length - 1].items.find((i) => i.id === id && !i.disabled)
    if (!parent?.children?.length) break
    panels.push({ items: parent.children, label: parent.label })
  }
  const cancelHover = () => clearTimeout(hoverTimer.current)
  function row(depth: number, id: string) {
    return Array.from(
      panelRefs.current[depth]?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    ).find((el) => el.dataset.entry === id)
  }
  function focusRow(depth: number, id?: string) {
    const el = id
      ? row(depth, id)
      : panelRefs.current[depth]?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    if (el) {
      el.focus({ preventScroll: true })
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    } else panelRefs.current[depth]?.focus({ preventScroll: true })
  }
  function reveal(depth: number, item: Entry, keyboard = false) {
    cancelHover()
    if (item.disabled) return
    if (item.children?.length) {
      if (keyboard) focusTarget.current = { depth: depth + 1 }
      setPath((old) => [...old.slice(0, depth), item.id])
    } else setPath((old) => old.slice(0, depth))
  }
  function chooseEntry(depth: number, entry: Entry) {
    if (entry.disabled) return
    if (entry.children?.length) {
      reveal(depth, entry, true)
      return
    }
    if (!entry.invoke) return
    cancelHover()
    onClose()
    try {
      void Promise.resolve(entry.invoke()).catch((e: unknown) =>
        onError(e instanceof Error ? e.message : '操作失败。'),
      )
    } catch (e) {
      onError(e instanceof Error ? e.message : '操作失败。')
    }
  }

  // All positioning uses the current panel geometry and viewport. Reposition on
  // resize/scroll and changing data (track lists, queue, DPI/window transitions).
  useLayoutEffect(() => {
    const place = () => {
      const margin = 8
      const vw = window.innerWidth
      const vh = window.innerHeight
      let direction: 1 | -1 = 1
      for (let depth = 0; depth < panels.length; depth++) {
        const el = panelRefs.current[depth]
        if (!el) continue
        const width = el.offsetWidth,
          height = el.offsetHeight
        const anchor = depth ? row(depth - 1, path[depth - 1])?.getBoundingClientRect() : undefined
        const parent = depth ? panelRefs.current[depth - 1]?.getBoundingClientRect() : undefined
        let left = x,
          top = y
        if (anchor && parent) {
          const leftward = parent.left - width - 3
          const rightward = parent.right + 3
          const fitsLeft = leftward >= margin
          const fitsRight = rightward + width <= vw - margin
          // Continue in the direction chosen by the previous flyout; otherwise
          // a third panel near the right edge would cover the first one.
          if (direction === 1 && !fitsRight && fitsLeft) direction = -1
          else if (direction === -1 && !fitsLeft && fitsRight) direction = 1
          else if (!fitsLeft && !fitsRight) {
            direction = parent.left - margin > vw - margin - parent.right ? -1 : 1
          }
          left = direction === -1 ? leftward : rightward
          // Narrow/short windows still have usable, scrollable panels.
          top = anchor.top
        }
        el.style.left = Math.max(margin, Math.min(left, vw - width - margin)) + 'px'
        el.style.top = Math.max(margin, Math.min(top, vh - height - margin)) + 'px'
      }
    }
    place()
    if (focusTarget.current) {
      const target = focusTarget.current
      focusTarget.current = undefined
      focusRow(target.depth, target.id)
    }
    const observer = new ResizeObserver(place)
    panelRefs.current.slice(0, panels.length).forEach((el) => el && observer.observe(el))
    window.addEventListener('resize', place)
    const surface = layer.current
    surface?.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      surface?.removeEventListener('scroll', place, true)
    }
  })
  useEffect(() => () => cancelHover(), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // The transport shortcuts must not leak out of this open menu.
      if (e.isComposing) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat && !['ArrowDown', 'ArrowUp'].includes(e.key)) return
      const focused = document.activeElement as HTMLElement | null
      const depth = Math.max(
        0,
        Math.min(
          panels.length - 1,
          Number(
            focused?.closest<HTMLElement>('[data-menu-depth]')?.dataset.menuDepth ??
              panels.length - 1,
          ),
        ),
      )
      const items = panels[depth].items.filter((i) => !i.disabled)
      const i = items.findIndex((item) => item.id === focused?.dataset.entry)
      const entry = items[i]
      cancelHover()
      if (e.key === 'Escape') {
        if (path.length > 0) {
          const parentDepth = path.length - 1
          focusTarget.current = { depth: parentDepth, id: path[parentDepth] }
          setPath((old) => old.slice(0, parentDepth))
        } else {
          onClose()
        }
        return
      }
      if (e.key === 'ArrowLeft' && depth > 0) {
        focusTarget.current = { depth: depth - 1, id: path[depth - 1] }
        setPath((old) => old.slice(0, depth - 1))
        return
      }
      if (e.key === 'ArrowRight' && entry?.children?.length) {
        reveal(depth, entry, true)
        return
      }
      if (e.key === 'Enter' || e.key === ' ') {
        if (entry) chooseEntry(depth, entry)
        return
      }
      if (!items.length) return
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)
              ? (i + 1) % items.length
              : e.key === 'ArrowUp' || e.key === 'Tab'
                ? i < 0
                  ? items.length - 1
                  : (i - 1 + items.length) % items.length
                : -1
      if (next >= 0) {
        setPath((old) => old.slice(0, depth))
        focusRow(depth, items[next].id)
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  return (
    <div
      className="hud-context-layer"
      ref={layer}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
      onWheel={(e) => e.stopPropagation()}
    >
      {panels.map((panel, depth) => (
        <div
          key={depth + ':' + (path[depth - 1] ?? 'root')}
          ref={(el) => {
            panelRefs.current[depth] = el
          }}
          className="hud-context"
          role="menu"
          aria-label={panel.label}
          data-menu-depth={depth}
          tabIndex={-1}
          onMouseEnter={cancelHover}
        >
          {panel.items.map((entry) => (
            <button
              key={entry.id}
              data-entry={entry.id}
              data-description={entry.descriptionRow ? true : undefined}
              type="button"
              role={entry.selected === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={entry.selected}
              aria-haspopup={entry.children?.length ? 'menu' : undefined}
              aria-expanded={entry.children?.length ? path[depth] === entry.id : undefined}
              disabled={entry.disabled}
              className={path[depth] === entry.id ? 'cascade-open' : ''}
              tabIndex={-1}
              title={[entry.label, entry.detail, entry.shortcut].filter(Boolean).join(' · ')}
              onMouseEnter={() => {
                cancelHover()
                if (!entry.disabled) {
                  row(depth, entry.id)?.focus({ preventScroll: true })
                  hoverTimer.current = setTimeout(() => reveal(depth, entry), 140)
                }
              }}
              onClick={() => chooseEntry(depth, entry)}
            >
              <span className="cascade-icon" aria-hidden="true">
                {entry.selected ? <Check /> : entry.icon}
              </span>
              <span className="cascade-label">{entry.label}</span>
              {(entry.shortcut || entry.detail) && <small>{entry.shortcut || entry.detail}</small>}
              <span className="cascade-arrow" aria-hidden="true">
                {entry.children?.length ? <ChevronRight /> : null}
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
