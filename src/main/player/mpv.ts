import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createConnection, type Socket } from 'node:net'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { findSidecarSubtitles, resolveSubtitleFile } from './subtitles'
import {
  type AspectMode,
  type FitMode,
  type Playback,
  type Controls,
  type RotateAngle,
  type SleepTimerState,
  type Track,
  type VideoEq,
  idle,
} from '../../shared/types'
import { UserError } from '../utils'
import { isPlayerShortcut, playerShortcuts, shortcutKeys } from '../../shared/playerShortcuts'
import { encode, Lines, Progress, seekMode, type Message } from './protocol'
import { initialTrack, matchTrack } from './tracks'
import { defaults, type Preferences, type Segment } from '../../shared/preferences'
import { type PlayerDirs, playerOptions, subtitleOptions } from '../preferences'
import { chapters, segments, timelineChapters, type Chapter } from './segments'
import { PreviewFrames } from './preview'
import { type PlaybackMemoryStore, pickLanguageTrack } from './memory'
import { assessNetworkPressure, isCopyBackDecoder, parseCacheRanges } from './diagnostics'

import { Lineup, recoveryTarget, type QueueEntry, type MediaSource, type LoadOptions } from './queue'

export type Diagnostic =
  | 'playback-failed'
  | 'progress-failed'
  | 'refresh-stream'
  | 'alternate-source'
  | 'queue-unavailable'
  | 'http-403'
  | 'http-410'
  | 'premature-eof'
  | 'open-timeout'
  | 'prepare-failed'
type Source = MediaSource & {
  contextKey?: string
  wid?: string
  fullscreen?: boolean
  onClientMessage?: (args: string[]) => void
}

const defaultEq: VideoEq = { brightness: 0, contrast: 0, saturation: 0, gamma: 0 }

function clampRound(value: number, min: number, max: number, step = 0.05) {
  const clamped = Math.max(min, Math.min(max, value))
  return Math.round(clamped / step) * step
}

function parseTracks(raw: unknown[]): Track[] {
  const result: Track[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const t = entry as Record<string, unknown>
    if (t.type !== 'audio' && t.type !== 'sub') continue
    if (typeof t.id !== 'number') continue
    result.push({
      id: t.id,
      streamIndex: typeof t['ff-index'] === 'number' ? t['ff-index'] : undefined,
      type: t.type,
      title:
        typeof t.title === 'string' && t.title && !/https?:|api_key|token=/i.test(t.title)
          ? t.title
          : undefined,
      lang: typeof t.lang === 'string' && t.lang ? t.lang : undefined,
      codec: typeof t.codec === 'string' && t.codec ? t.codec.toUpperCase() : undefined,
      external: Boolean(t.external),
      selected: Boolean(t.selected),
    })
  }
  return result
}

export class Player {
  private held?: { key: string; timer: NodeJS.Timeout; speed?: number }
  arrow(key: string, phase: string) {
    if (phase === 'cancel') {
      this.releaseArrow()
      return
    }
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return
    if (phase === 'released') {
      // Ignore a delayed native release if a new tap is already pending.
      if (this.held?.key === key && this.held.speed !== undefined) this.releaseArrow()
      return
    }
    if (phase === 'up') {
      if (this.held?.key !== key) return
      const tap = this.held.speed === undefined
      this.releaseArrow()
      if (tap) {
        const delta =
          key === 'ArrowRight'
            ? this.preferences.seekForwardSeconds
            : -this.preferences.seekBackwardSeconds
        this.control({ action: 'seekBy', delta })
      }
      return
    }
    if (phase !== 'down' || this.held || !['playing', 'paused'].includes(this.state.status)) return
    const timer = setTimeout(() => {
      if (!this.held || this.held.timer !== timer || this.state.status !== 'playing') return
      this.held.speed = this.state.speed
      const boostSpeed = this.preferences.holdSpeed
      this.current?.setSpeed(boostSpeed, false)
      this.current?.watchArrow(key)
      this.notify((this.state = { ...this.state, boostSpeed }))
    }, this.preferences.holdDelayMs)
    this.held = { key, timer }
  }
  private releaseArrow() {
    const held = this.held
    if (!held) return
    this.held = undefined
    clearTimeout(held.timer)
    if (held.speed !== undefined) {
      this.current?.watchArrow('')
      this.current?.setSpeed(held.speed, false)
      this.notify((this.state = { ...this.state, speed: held.speed, boostSpeed: undefined }))
    }
  }
  private current?: {
    apply: (next: Preferences) => void
    setSpeed: (value: number, persist: boolean) => void
    watchArrow: (key: string) => void
    lineup: Lineup
    append: (entry: QueueEntry) => void
    stop: () => void
    control: (input: Controls) => void
  }
  private pending = new Set<Promise<void>>()
  private frames?: PreviewFrames
  async preview(timelineId: string, time: number | null) {
    if (timelineId !== this.state.timelineId || !this.frames) return ''
    if (time === null || this.state.buffering || this.state.seeking) return this.frames.get(null)
    if (this.state.duration <= 0 || time > this.state.duration) return ''
    const allowRemoteDecode =
      !this.state.buffering &&
      !this.state.seeking &&
      (this.state.cacheSeconds === undefined || this.state.cacheSeconds >= 3) &&
      this.state.networkPressure !== 'tight'
    return this.frames.get(
      Math.min(time, Math.max(0, this.state.duration - 0.1)),
      allowRemoteDecode,
    )
  }
  state: Playback = idle
  constructor(
    private executable: string,
    private notify: (p: Playback) => void,
    private log: (event: Diagnostic) => void = () => {},
    private preferences: Preferences = defaults,
    private dirs?: PlayerDirs,
    private memory?: PlaybackMemoryStore,
  ) {}
  configure(next: Preferences) {
    this.frames?.configure(next.remotePreview)
    this.current?.apply(next)
    this.preferences = next
  }
  queue() {
    return this.current?.lineup.entries.map((e) => e.label) ?? []
  }
  append(entry: QueueEntry) {
    if (!this.current) throw new UserError('请先播放一部影片。')
    this.current.append(entry)
  }
  async shutdown() {
    this.current?.stop()
    await Promise.all(this.pending)
  }
  setFullscreen(fullscreen: boolean) {
    if (this.state.status !== 'idle' && this.state.fullscreen !== fullscreen) {
      this.state = { ...this.state, fullscreen }
      this.notify(this.state)
    }
  }
  control(input: Controls) {
    this.current?.control(input)
    if (input.action === 'stop' && !this.current) this.notify((this.state = idle))
  }
  open(initial: Source) {
    if (!existsSync(this.executable)) throw new UserError('未安装 mpv，请运行 scripts/setup.ps1。')
    this.current?.stop()
    let source: MediaSource = initial
    const lineup = new Lineup(
      initial.entry ?? {
        key: initial.url,
        label: initial.title,
        load: async (options) =>
          options?.fromStart || options?.resume !== undefined
            ? { ...initial, resume: options.fromStart ? 0 : options.resume }
            : initial,
      },
    )
    lineup.autoplay = this.preferences.autoplay
    const pipe = '\\\\.\\pipe\\adolescence-' + randomUUID()
    const packagedArrows = process.resourcesPath ? join(process.resourcesPath, 'arrows.lua') : ''
    const arrowsScript =
      packagedArrows && existsSync(packagedArrows)
        ? packagedArrows
        : join(__dirname, '../../resources/arrows.lua')
    const args = [
      '--no-config',
      ...(existsSync(arrowsScript) ? ['--script=' + arrowsScript] : []),
      '--idle=yes',
      '--no-terminal',
      '--no-ytdl',
      '--osc=no',
      '--osd-level=0',
      '--vo=gpu-next',
      ...playerOptions(this.preferences, this.dirs),
      '--tls-verify=yes',
      '--sub-auto=no',
      '--cache=yes',
      '--cache-pause=yes',
      '--stop-screensaver=yes',
      '--title=Adolescence',
      '--input-ipc-server=' + pipe,
    ]
    if (initial.wid) args.push('--wid=' + initial.wid)
    else args.push('--border=no')

    const effectiveResume = (raw?: number) => {
      if (!raw || raw <= 0) return 0
      return Math.max(0, raw - this.preferences.resumeRewindSeconds)
    }

    const child = spawn(this.executable, args, { windowsHide: true, stdio: 'ignore' })
    let socket: Socket | undefined
    let ended = false,
      loaded = false,
      paused = false,
      pendingResume = effectiveResume(source.resume),
      awaitingSeek = false,
      tracksInitialized = false,
      hudLifted = false,
      toastSeq = 0
    let sleepTimer: SleepTimerState = { mode: 'off' }
    let sleepTimeout: NodeJS.Timeout | undefined
    const update = (patch: Partial<Playback>) => {
      this.state = { ...this.state, ...patch }
      this.notify(this.state)
    }
    const toast = (text: string) => update({ toast: { id: ++toastSeq, text } })
    const clearSleepTimer = () => {
      if (sleepTimeout) {
        clearTimeout(sleepTimeout)
        sleepTimeout = undefined
      }
      sleepTimer = { mode: 'off' }
    }
    const memoryKey = () =>
      initial.contextKey ?? (source.itemId ? source.itemId : 'local:' + basename(source.url))
    const remember = (patch: {
      audioLang?: string
      audioTitle?: string
      subLang?: string
      subTitle?: string
      subOff?: boolean
      speed?: number
      audioDelay?: number
      subDelay?: number
    }) => {
      if (!this.preferences.rememberPerSeries || !this.memory) return
      const key = memoryKey()
      if (!key) return
      try {
        this.memory.save(key, patch)
      } catch {
        /* Ignore storage errors during playback. */
      }
    }
    const send = (cmd: unknown[], id?: number) => socket?.write(encode(cmd, id))
    let changing = true,
      started = false,
      failures = 0,
      pausedAfterLoad = false,
      rejected = false
    let lastStats = 0
    let lastClock = 0
    let nextRequestId = 200
    let seekId = 0
    const screenshots = new Map<number, boolean>()
    const subtitleRequests = new Set<number>()
    let positionRequest: number | undefined
    let voReady = false
    let audioChoice: Track | undefined, subtitleChoice: Track | 'off' | undefined
    if (initial.subtitleHint === 'off') subtitleChoice = 'off'
    let stats: Partial<Playback> = {}
    const createProgress = () => {
      const reporter = new Progress(
        source.report,
        () => this.state,
        (failed) => {
          if (failed) this.log('progress-failed')
          if (!ended && reporter === progress && Boolean(this.state.syncFailed) !== failed)
            update({ syncFailed: failed })
        },
      )
      return reporter
    }
    let progress: Progress = createProgress()
    let pendingEntry: QueueEntry | undefined
    let embedded: Chapter[] | undefined
    let spans: Segment[] = []
    const ignored = new Set<Segment['kind']>()
    const refreshSpans = (prefs = this.preferences) => {
      // Wait for chapter-list before considering fallback durations or skipping over an epilogue.
      if (!embedded) return
      const combined = [...(source.chapters ?? []), ...embedded].sort((a, b) => a.time - b.time)
      update({ chapters: timelineChapters(combined, this.state.duration) })
      spans = segments(combined, this.state.duration, !!source.episode, prefs)
    }
    const armTimeout = () =>
      setTimeout(() => {
        this.log('open-timeout')
        finish('起播超时，请检查媒体源和网络设置。')
      }, 45_000)
    let timeout = armTimeout()
    const exited = new Promise<void>((resolve) => child.once('close', () => resolve()))
    const computePressure = (
      overrides: Partial<{
        buffering: boolean
        cacheSeconds: number
        networkBitrate: number
        videoBitrate: number
        cacheIdle: boolean
      }> = {},
    ) =>
      assessNetworkPressure({
        remote: !!source.itemId,
        buffering: overrides.buffering ?? this.state.buffering,
        cacheSeconds: overrides.cacheSeconds ?? stats.cacheSeconds ?? this.state.cacheSeconds,
        networkBitrate: overrides.networkBitrate ?? this.state.networkBitrate,
        videoBitrate: overrides.videoBitrate ?? this.state.videoBitrate,
        cacheIdle: overrides.cacheIdle ?? this.state.cacheIdle,
      })
    const flushStats = () => {
      if (Date.now() - lastStats >= 600) {
        lastStats = Date.now()
        update({ ...stats, networkPressure: computePressure() })
      }
    }
    const applyInitialMemoryAndLanguage = (tracks: Track[]) => {
      const saved =
        this.preferences.rememberPerSeries && this.memory ? this.memory.get(memoryKey()) : undefined
      if (!audioChoice && !source.audioHint) {
        let picked: Track | 'off' | undefined
        if (saved?.audioTitle) {
          picked = tracks.find((t) => t.type === 'audio' && t.title === saved.audioTitle)
        }
        if (!picked && saved?.audioLang) {
          picked = pickLanguageTrack(tracks, 'audio', saved.audioLang)
        }
        if (!picked && this.preferences.preferredAudioLang) {
          picked = pickLanguageTrack(tracks, 'audio', this.preferences.preferredAudioLang)
        }
        if (picked && picked !== 'off' && !picked.selected) {
          send(['set_property', 'aid', picked.id])
        }
      }
      if (!subtitleChoice && !source.subtitleHint) {
        let picked: Track | 'off' | undefined
        if (saved?.subOff) {
          picked = 'off'
        } else {
          if (saved?.subTitle) {
            picked = tracks.find((t) => t.type === 'sub' && t.title === saved.subTitle)
          }
          if (!picked && saved?.subLang) {
            picked = pickLanguageTrack(tracks, 'sub', saved.subLang)
          }
          if (!picked && this.preferences.preferredSubLang) {
            picked = pickLanguageTrack(tracks, 'sub', this.preferences.preferredSubLang)
          }
        }
        if (picked === 'off') {
          send(['set_property', 'sid', 'no'])
        } else if (picked && !picked.selected) {
          send(['set_property', 'sid', picked.id])
        }
      }
      if (saved) {
        if (typeof saved.audioDelay === 'number' && saved.audioDelay !== 0) {
          const delay = clampRound(saved.audioDelay, -30, 30)
          send(['set_property', 'audio-delay', delay])
          update({ audioDelay: delay })
        }
        if (typeof saved.subDelay === 'number' && saved.subDelay !== 0) {
          const delay = clampRound(saved.subDelay, -60, 60)
          send(['set_property', 'sub-delay', delay])
          update({ subDelay: delay })
        }
        if (typeof saved.speed === 'number' && saved.speed > 0) {
          send(['set_property', 'speed', saved.speed])
          update({ speed: saved.speed })
        }
      }
    }
    const finish = (message?: string) => {
      if (ended) return
      this.releaseArrow()
      clearSleepTimer()
      ended = true
      this.frames?.dispose()
      this.frames = undefined
      if (message) this.log('playback-failed')
      clearTimeout(timeout)
      const task = Promise.all([progress.stop(), exited]).then(() => {})
      this.pending.add(task)
      void task.finally(() => this.pending.delete(task))
      this.current = undefined
      if (socket?.writable) {
        send(['quit'])
        socket.end()
      }
      const kill = setTimeout(() => {
        if (child.exitCode === null) child.kill()
      }, 1200)
      void exited.then(() => {
        clearTimeout(kill)
        socket?.destroy()
      })
      const retry = pendingEntry
        ? pendingEntry.itemId
          ? { id: pendingEntry.itemId }
          : undefined
        : source.itemId
          ? { id: source.itemId, resume: this.state.seekTarget ?? this.state.time }
          : undefined
      this.notify((this.state = message ? { ...idle, status: 'failed', message, retry } : idle))
    }
    // After replacing a file, ignore the outgoing end-file until the next start-file.
    const load = () => {
      this.frames?.dispose()
      this.frames = new PreviewFrames(
        this.executable,
        source,
        this.preferences.remotePreview,
        this.dirs?.diskCacheDir,
      )
      stats = {}
      screenshots.clear()
      subtitleRequests.clear()
      lastStats = 0
      pendingEntry = undefined
      embedded = undefined
      spans = []
      started = false
      rejected = false
      loaded = false
      tracksInitialized = false
      awaitingSeek = false
      positionRequest = undefined
      pendingResume = effectiveResume(source.resume)
      clearTimeout(timeout)
      timeout = armTimeout()
      update({
        ...lineup.snapshot,
        title: source.title,
        timelineId: randomUUID(),
        chapters: [],
        subTitle: source.subTitle,
        itemId: source.itemId,
        sourceKind: source.sourceKind,
        segment: undefined,
        remote: !!source.itemId,
        variants: source.variants?.map((v) => v.label) ?? [],
        variant: source.variants?.findIndex((v) => v.id === source.sourceId) ?? 0,
        time: pendingResume,
        videoReady: false,
        buffering: false,
        bufferPercent: undefined,
        seeking: false,
        seekTarget: undefined,
        duration: 0,
        tracks: [],
        decoder: undefined,
        hwdecCopy: undefined,
        videoCodec: undefined,
        audioCodec: undefined,
        fps: undefined,
        subtitle: undefined,
        videoSize: undefined,
        displayAspect: undefined,
        cacheSeconds: undefined,
        cacheRanges: undefined,
        droppedFrames: undefined,
        delayedFrames: undefined,
        networkPressure: undefined,
        audioDelay: 0,
        subDelay: 0,
        secondarySubId: 0,
        aspect: 'auto' as AspectMode,
        fit: 'contain' as FitMode,
        rotate: 0 as RotateAngle,
        eq: { ...defaultEq },
        abLoop: undefined,
        sleepTimer: { ...sleepTimer },
        renderPreset: this.preferences.renderPreset,
        volumeMax: this.preferences.volumeMax,
        videoBitrate: source.videoBitrate,
        sourceBitrate: source.sourceBitrate,
        networkBitrate: undefined,
        lastNetworkBitrate: undefined,
        cacheIdle: undefined,
        syncFailed: false,
      })
      send(['set_property', 'force-media-title', source.title], 1)
      send(['set_property', 'user-agent', source.userAgent || 'Adolescence/0.1.0'], 2)
      send(['set_property', 'referrer', source.referer || ''], 3)
      send(['set_property', 'start', '+' + pendingResume], 4)
      // Pick embedded tracks before decoding starts, then verify against mpv's actual track list.
      send(['set_property', 'aid', source.audioHint ? source.audioHint.ordinal + 1 : 'auto'])
      const sub = source.subtitleHint
      send([
        'set_property',
        'sid',
        subtitleChoice === 'off' || sub === 'off'
          ? 'no'
          : sub && !sub.external
            ? sub.ordinal + 1
            : 'auto',
      ])
      send(['set_property', 'pause', false])
      send(['loadfile', source.url, 'replace'], 5)
    }
    const switchTo = async (
      index: number,
      options: LoadOptions = {},
      reason: 'switch' | 'refresh' | 'variant' | 'alternate' = 'switch',
    ) => {
      const entry = lineup.entries[index]
      if (ended || !entry || changing) return
      this.releaseArrow()
      const inPlace = reason !== 'switch'
      pausedAfterLoad = inPlace && paused
      changing = true
      const hadFile = started
      this.frames?.dispose()
      this.frames = undefined
      started = false
      loaded = false
      clearTimeout(timeout)
      timeout = armTimeout()
      const stopped = progress.stop()
      this.pending.add(stopped)
      void stopped.finally(() => this.pending.delete(stopped))
      if (!inPlace) {
        failures = 0
        ignored.clear()
        pendingEntry = entry
      }
      if (hadFile) send(['stop'])
      lineup.index = index
      update({
        ...lineup.snapshot,
        status: 'loading',
        timelineId: undefined,
        chapters: [],
        segment: undefined,
        sourceKind: undefined,
        remote: !!entry.itemId,
        videoBitrate: undefined,
        sourceBitrate: undefined,
        networkBitrate: undefined,
        lastNetworkBitrate: undefined,
        cacheIdle: undefined,
        decoder: undefined,
        buffering: false,
        bufferPercent: undefined,
        seeking: false,
        seekTarget: undefined,
        videoReady: false,
        loadingText:
          reason === 'refresh'
            ? '正在恢复播放…'
            : reason === 'alternate'
              ? '正在尝试备用版本…'
              : reason === 'variant'
                ? '正在切换版本…'
                : '正在切换…',
      })
      try {
        // Capture the previous stop position before preparing a different Emby session.
        const [fresh] = await Promise.all([entry.load({ ...options, cancelled: () => ended }), stopped])
        if (ended) return
        source = fresh
        progress = createProgress()
        load()
      } catch {
        if (!ended) {
          this.log('prepare-failed')
          finish('无法取得播放地址，请检查服务器连接和片源。')
        }
      }
    }
    const complete = () => {
      if (this.state.duration > 0) update({ time: this.state.duration, segment: undefined })
      if (sleepTimer.mode === 'end-of-file') {
        clearSleepTimer()
        finish()
        return
      }
      const action = this.preferences.endAction
      if (action === 'loop') {
        void switchTo(lineup.index, { resume: 0, fromStart: true }, 'refresh')
        return
      }
      if (action === 'stop' || action === 'close') {
        finish()
        return
      }
      if (lineup.autoplay && lineup.entries[lineup.index + 1]) void switchTo(lineup.index + 1)
      else finish()
    }
    const skip = (span: Segment) => {
      ignored.add(span.kind)
      update({ segment: undefined })
      if (span.kind === 'credits' && span.end >= this.state.duration) complete()
      else this.control({ action: 'seek', time: span.end })
    }
    const checkSegment = () => {
      if (!loaded || changing || ended || awaitingSeek) return
      const { time, segment } = this.state
      const span = spans.find((s) => time >= s.start && time < s.end && !ignored.has(s.kind))
      if (span && this.preferences[span.kind] === 'auto' && !paused && !this.state.buffering) {
        skip(span)
      } else if (span !== segment) update({ segment: span })
    }
    const recover = () => {
      const target = recoveryTarget(source, failures)
      if (!target) {
        finish('播放失败，已停止重试。请检查媒体权限、网络设置或片源。')
        return
      }
      failures++
      this.log(target.alternate ? 'alternate-source' : 'refresh-stream')
      changing = false
      void switchTo(
        lineup.index,
        { sourceId: target.sourceId, resume: this.state.seekTarget ?? this.state.time },
        target.alternate ? 'alternate' : 'refresh',
      )
    }
    const settleSeek = (position?: number) => {
      positionRequest = undefined
      awaitingSeek = false
      update({ seeking: false, seekTarget: undefined, time: position ?? this.state.time })
      if (position !== undefined) progress.update('seek')
      checkSegment()
    }
    const onMessage = (m: Message) => {
      if (ended) return
      if (m.request_id !== undefined && subtitleRequests.delete(m.request_id)) {
        toast(m.error === 'success' ? '已加载外挂字幕' : '字幕加载失败：格式或内容无法识别')
        return
      }
      if (m.request_id !== undefined && screenshots.has(m.request_id)) {
        const withSub = screenshots.get(m.request_id)
        screenshots.delete(m.request_id)
        toast(m.error === 'success' ? (withSub ? '已保存含字幕截图' : '已保存原画截图') : '截图失败，未保存')
        return
      }
      if (m.request_id && m.request_id <= 5 && m.error !== 'success') {
        finish('播放器未接受网络设置或媒体地址。')
        return
      }
      if (m.event === 'log-message') {
        const code = m.text?.match(
          /(?:HTTP(?: error)?|Server returned|HTTP\/\d\.\d)\s*[: ]?\s*(403|410)\b/i,
        )?.[1]
        if (code && started && !rejected) {
          rejected = true
          this.log(code === '410' ? 'http-410' : 'http-403')
        }
        return
      }
      if (m.event === 'start-file') {
        started = true
        return
      }
      if (m.request_id === 101 && loaded && typeof m.data === 'number') {
        update({ duration: m.data })
        if (!source.isCloudMount && !/^https?:\/\//i.test(source.url) && m.data > 0) this.frames?.warm(m.data)
        if (!source.sourceBitrate) send(['get_property', 'file-size'], 104)
        refreshSpans()
      }
      if (m.request_id && loaded && !changing) {
        if (m.request_id === positionRequest) settleSeek(typeof m.data === 'number' ? m.data : undefined)
        else if (m.request_id === seekId && m.error !== 'success') settleSeek()
      }
      if (m.request_id === 102 && loaded && Array.isArray(m.data)) {
        const tracks = parseTracks(m.data)
        if (source.audioHint) audioChoice = initialTrack(source.audioHint, 'audio', tracks)
        if (source.subtitleHint && source.subtitleHint !== 'off')
          subtitleChoice = initialTrack(source.subtitleHint, 'sub', tracks)
        const audio = audioChoice && (source.audioHint ? audioChoice : matchTrack(audioChoice, tracks))
        const sub =
          subtitleChoice &&
          subtitleChoice !== 'off' &&
          (source.subtitleHint ? subtitleChoice : matchTrack(subtitleChoice, tracks))
        if (audio && !audio.selected) send(['set_property', 'aid', audio.id])
        if (sub && !sub.selected) send(['set_property', 'sid', sub.id])
        if (subtitleChoice === 'off') send(['set_property', 'sid', 'no'])
      }
      if (m.event === 'end-file') {
        if (!started || m.reason === 'redirect') return
        started = false
        const { time, duration } = this.state
        const early = loaded && duration > 0 && duration - time > Math.max(5, duration * 0.01)
        if (
          m.reason === 'error' ||
          (m.reason === 'eof' && source.itemId && (early || !loaded || (!duration && rejected)))
        ) {
          if (early) this.log('premature-eof')
          recover()
        } else if (m.reason === 'eof' && loaded) {
          complete()
        } else finish()
      } else if (m.event === 'file-loaded' && started) {
        // Tracks are available here, but the decoder may still be hundreds of ms from its first frame.
        loaded = true
        if (pausedAfterLoad) {
          paused = true
          send(['set_property', 'pause', true])
        }
        const hint = source.subtitleHint
        source.subtitles?.forEach(({ url, language, title, index }, i) =>
          send([
            'sub-add',
            url,
            (
              hint
                ? hint !== 'off' && hint.external && hint.index === index
                : !i && subtitleChoice !== 'off'
            )
              ? 'select'
              : 'auto',
            ['外挂字幕 ' + (i + 1), title].filter(Boolean).join(' · '),
            language ?? '',
          ]),
        )
        if (!source.isCloudMount && !/^https?:\/\//i.test(source.url) && existsSync(source.url)) {
          const saved =
            this.preferences.rememberPerSeries && this.memory
              ? this.memory.get(memoryKey())
              : undefined
          const subShouldStayOff =
            subtitleChoice === 'off' ||
            Boolean(saved?.subOff) ||
            this.preferences.preferredSubLang === 'off'
          findSidecarSubtitles(source.url, this.preferences.subAutoMode).forEach((subPath, i) =>
            send([
              'sub-add',
              subPath,
              i === 0 && !source.subtitles?.length && !subShouldStayOff ? 'select' : 'auto',
              basename(subPath),
            ]),
          )
        }
        if (!source.isCloudMount && !/^https?:\/\//i.test(source.url)) this.frames?.warm()
        send(['get_property', 'track-list'], 102)
        send(['get_property', 'duration'], 101)
        send(['get_property', 'chapter-list'], 103)
      } else if (m.event === 'seek' && loaded && !changing) {
        awaitingSeek = true
        if (!this.state.seeking) update({ seeking: true })
      } else if (m.event === 'playback-restart' && loaded && started) {
        if (changing) {
          clearTimeout(timeout)
          send(['get_property', 'hwdec-current'], 105)
          changing = false
          update({
            status: paused ? 'paused' : 'playing',
            loadingText: undefined,
            videoReady: voReady,
            time: effectiveResume(source.resume),
          })
          if (!tracksInitialized && this.state.tracks.length > 0) {
            tracksInitialized = true
            applyInitialMemoryAndLanguage(this.state.tracks)
          }
          progress.start()
          refreshSpans()
          checkSegment()
        } else if (awaitingSeek) {
          // Ask for the actual landed frame. The request time may differ on a keyframe jump.
          positionRequest = ++nextRequestId
          send(['get_property', 'time-pos'], positionRequest)
        }
      } else if (m.request_id === 104 && loaded && typeof m.data === 'number') {
        if (!source.sourceBitrate && m.data > 0 && this.state.duration > 0)
          update({ sourceBitrate: (m.data * 8) / this.state.duration })
      } else if (m.request_id === 105 && loaded && typeof m.data === 'string') {
        update({ decoder: m.data, hwdecCopy: isCopyBackDecoder(m.data) })
      } else if (m.request_id === 103 && loaded) {
        embedded = chapters(m.data)
        refreshSpans()
        checkSegment()
      } else if (m.event === 'client-message' && Array.isArray(m.args)) {
        if (m.args[0] === 'player-arrow') this.arrow(m.args[1], m.args[2])
        else if (m.args[0] === 'player-shortcut' && isPlayerShortcut(m.args[1]))
          this.control({ action: 'shortcut', key: m.args[1] })
        else if (m.args[0] === 'next' || m.args[0] === 'previous') this.control({ action: m.args[0] })
        else initial.onClientMessage?.(m.args)
      } else if (m.event === 'property-change') {
        const v = m.data
        if (m.name === 'vo-configured') {
          voReady = v === true
          if (loaded && !changing) update({ videoReady: voReady })
          return
        }
        if (m.name === 'paused-for-cache') {
          if (started) {
            const buffering = v === true
            update({ buffering, networkPressure: computePressure({ buffering }) })
          }
          return
        }
        if (m.name === 'cache-buffering-state') {
          if (started)
            update({
              bufferPercent: typeof v === 'number' && v >= 1 && v < 100 ? Math.floor(v) : undefined,
            })
          return
        }
        if (m.name === 'cache-speed' && started && source.itemId) {
          const networkBitrate = typeof v === 'number' && v >= 0 ? v * 8 : undefined
          update({
            networkBitrate,
            lastNetworkBitrate: networkBitrate || this.state.lastNetworkBitrate,
            networkPressure: computePressure({ networkBitrate }),
          })
          return
        }
        if (m.name === 'demuxer-cache-idle' && started && source.itemId) {
          const cacheIdle = v === true
          update({ cacheIdle, networkPressure: computePressure({ cacheIdle }) })
          return
        }
        if (m.name === 'video-bitrate') {
          if (started && typeof v === 'number' && v > 0)
            update({ videoBitrate: v, networkPressure: computePressure({ videoBitrate: v }) })
          return
        }
        if (
          m.name === 'demuxer-cache-duration' ||
          m.name === 'frame-drop-count' ||
          m.name === 'vo-delayed-frame-count' ||
          m.name === 'demuxer-cache-state'
        ) {
          if (m.name === 'demuxer-cache-duration')
            stats.cacheSeconds = typeof v === 'number' ? v : undefined
          else if (m.name === 'frame-drop-count')
            stats.droppedFrames = typeof v === 'number' ? v : undefined
          else if (m.name === 'vo-delayed-frame-count')
            stats.delayedFrames = typeof v === 'number' ? v : undefined
          else stats.cacheRanges = parseCacheRanges(v)
          flushStats()
          return
        }
        if (m.name === 'pause' && typeof v === 'boolean' && v !== paused) {
          paused = v
          if (paused) this.releaseArrow()
          if (loaded && !changing) {
            update({ status: paused ? 'paused' : 'playing' })
            progress.update(paused ? 'pause' : 'unpause')
          }
        } else if (
          m.name === 'time-pos' &&
          typeof v === 'number' &&
          loaded &&
          !changing &&
          !awaitingSeek
        ) {
          // Guard against mpv reporting initial 0s before start-position seek settles (P0 #1)
          if (pendingResume > 1) {
            if (v >= pendingResume - 2) pendingResume = 0
            else return
          }
          // Keep the report clock accurate without re-rendering both Electron windows for every frame.
          const now = Date.now()
          if (!paused && now - lastClock < 100) this.state = { ...this.state, time: v }
          else {
            lastClock = now
            update({ time: v })
            checkSegment()
          }
        } else if (m.name === 'duration' && typeof v === 'number') {
          update({ duration: v })
          refreshSpans()
        } else if (m.name === 'chapter-list' && loaded) {
          embedded = chapters(v)
          refreshSpans()
          checkSegment()
        } else if (m.name === 'hwdec-current' && typeof v === 'string') {
          update({ decoder: v, hwdecCopy: isCopyBackDecoder(v) })
        } else if (m.name === 'volume' && typeof v === 'number') {
          update({ volume: Math.round(v) })
        } else if (m.name === 'mute' && typeof v === 'boolean') {
          update({ mute: v })
        } else if (m.name === 'speed' && typeof v === 'number') {
          update({ speed: v })
        } else if (m.name === 'audio-device' && typeof v === 'string') {
          update({ audioDevice: v })
        } else if (m.name === 'audio-device-list' && Array.isArray(v)) {
          const devs = v
            .filter((d): d is { name: string; description?: string } => !!d && typeof d === 'object' && typeof (d as Record<string, unknown>).name === 'string')
            .map((d) => ({ name: d.name, description: d.description || d.name }))
          update({ audioDevices: devs })
        } else if (m.name === 'audio-delay' && typeof v === 'number') {
          update({ audioDelay: Math.round(v * 100) / 100 })
        } else if (m.name === 'sub-delay' && typeof v === 'number') {
          update({ subDelay: Math.round(v * 100) / 100 })
        } else if (m.name === 'secondary-sid') {
          update({ secondarySubId: typeof v === 'number' ? v : 0 })
        } else if (m.name === 'video-codec' && typeof v === 'string') {
          update({ videoCodec: v.toUpperCase() })
        } else if (m.name === 'audio-codec-name' && typeof v === 'string') {
          update({ audioCodec: v.toUpperCase() })
        } else if (m.name === 'estimated-vf-fps' && typeof v === 'number' && v > 0) {
          update({ fps: Math.round(v * 1000) / 1000 })
        } else if (m.name === 'ab-loop-a' || m.name === 'ab-loop-b') {
          const prev = this.state.abLoop ?? {}
          const next = {
            ...prev,
            [m.name === 'ab-loop-a' ? 'a' : 'b']: typeof v === 'number' ? v : undefined,
          }
          update({
            abLoop: next.a === undefined && next.b === undefined ? undefined : next,
          })
        } else if (m.name === 'video-params' && v && typeof v === 'object') {
          const params = v as Record<string, unknown>
          if (
            typeof params.w === 'number' &&
            typeof params.h === 'number' &&
            params.w > 0 &&
            params.h > 0
          ) {
            const display = typeof params.aspect === 'number' && Number.isFinite(params.aspect) && params.aspect > 0
              ? params.aspect : params.w / params.h
            update({
              videoSize: `${params.w}×${params.h}`,
              displayAspect: params.rotate === 90 || params.rotate === 270 ? 1 / display : display,
            })
          }
        } else if (m.name === 'track-list' && Array.isArray(v)) {
          const tracks = parseTracks(v)
          const sub = tracks.find((t) => t.type === 'sub' && t.selected)
          update({
            tracks,
            subtitle: sub ? (sub.external ? '外挂字幕' : '内嵌字幕') : undefined,
          })
          if (loaded && !changing && !tracksInitialized) {
            tracksInitialized = true
            applyInitialMemoryAndLanguage(tracks)
          }
        }
      }
    }
    const connect = (attempt: number) => {
      if (ended) return
      const next = createConnection(pipe)
      next.once('error', () => {
        if (ended) return
        if (socket || attempt >= 100) finish('无法连接 mpv 控制管道。')
        else setTimeout(() => connect(attempt + 1), 60)
      })
      next.once('connect', () => {
        if (ended) return next.destroy()
        socket = next
        const lines = new Lines()
        next.setEncoding('utf8')
        next.on('data', (chunk) => {
          try {
            lines.read(String(chunk), onMessage)
          } catch {
            finish('播放器返回了无效状态。')
          }
        })
        next.once('close', () => {
          if (!ended) finish(loaded ? undefined : '播放器在起播前退出。')
        })
        const names = [
          'time-pos',
          'duration',
          'pause',
          'vo-configured',
          'paused-for-cache',
          'cache-buffering-state',
          'hwdec-current',
          'track-list',
          'volume',
          'mute',
          'speed',
          'video-params',
          'demuxer-cache-duration',
          'frame-drop-count',
          'video-bitrate',
          'cache-speed',
          'demuxer-cache-idle',
          'demuxer-cache-state',
          'vo-delayed-frame-count',
          'audio-delay',
          'sub-delay',
          'secondary-sid',
          'video-codec',
          'audio-codec-name',
          'estimated-vf-fps',
          'ab-loop-a',
          'ab-loop-b',
          'audio-device',
          'audio-device-list',
          'chapter-list',
        ]
        names.forEach((key, i) => send(['observe_property', i + 1, key]))
        send(['request_log_messages', 'warn'])
        for (const key of shortcutKeys) {
          const mode = playerShortcuts[key].repeat ? 'repeatable' : 'nonrepeatable'
          send(['keybind', key, `${mode} script-message player-shortcut ${key}`])
        }
        send(['keybind', 'f', 'script-message toggle-fullscreen'])
        send(['keybind', 'F', 'script-message toggle-fullscreen'])
        send(['keybind', 'ESC', 'script-message exit-fullscreen'])
        send(['keybind', 'MBTN_LEFT_DBL', 'script-message toggle-fullscreen'])
        send(['keybind', 'MBTN_LEFT', 'cycle pause'])
        send(['keybind', 'MBTN_RIGHT', 'nonrepeatable script-message player-context-menu'])
        send(['keybind', 'Ctrl+RIGHT', 'script-message next'])
        send(['keybind', 'Ctrl+LEFT', 'script-message previous'])
        load()
      })
    }
    child.once('error', () => finish('无法启动 mpv，请检查安装。'))
    child.once('close', (code) => finish(code === 0 && loaded ? undefined : 'mpv 意外退出。'))
    const setSpeed = (value: number, persist: boolean) => {
      send(['set_property', 'speed', value])
      if (persist) remember({ speed: value })
    }
    this.current = {
      lineup,
      setSpeed,
      apply: (next) => {
        const previous = this.preferences
        const before = subtitleOptions(previous)
        const after = subtitleOptions(next)
        if (hudLifted && previous.liftSubtitlesWithHud) before['sub-pos'] = Math.min(previous.position, 88)
        if (hudLifted && next.liftSubtitlesWithHud) after['sub-pos'] = Math.min(next.position, 88)
        for (const name of Object.keys(after) as (keyof typeof after)[]) {
          if (after[name] !== before[name]) send(['set_property', name, after[name]])
        }
        if (next.speed !== previous.speed) {
          if (this.held?.speed !== undefined) this.held.speed = next.speed
          else {
            setSpeed(next.speed, false)
            update({ speed: next.speed })
          }
        }
        if (next.volumeMax !== previous.volumeMax) {
          send(['set_property', 'volume-max', next.volumeMax])
          update({ volumeMax: next.volumeMax })
        }
        if (next.renderPreset !== previous.renderPreset) update({ renderPreset: next.renderPreset })
        if (next.autoplay !== previous.autoplay) {
          lineup.autoplay = next.autoplay
          update(lineup.snapshot)
        }
        if (next.intro !== previous.intro || next.credits !== previous.credits ||
            next.introSeconds !== previous.introSeconds || next.creditsSeconds !== previous.creditsSeconds) {
          ignored.clear()
          refreshSpans(next)
          queueMicrotask(checkSegment)
        }
      },
      watchArrow: (key) => send(['script-message-to', 'arrows', 'watch-arrow', key]),
      append: (entry) => {
        lineup.append(entry)
        update(lineup.snapshot)
      },
      stop: () => finish(),
      control: (input) => {
        if (input.action === 'stop') {
          finish()
        } else if (input.action === 'toggleAutoplay') {
          lineup.autoplay = !lineup.autoplay
          update(lineup.snapshot)
        } else if (input.action === 'setSleepTimer') {
          clearSleepTimer()
          if (input.mode === 'off') {
            toast('已取消定时关闭')
          } else if (input.mode === 'end-of-file') {
            sleepTimer = { mode: 'end-of-file' }
            toast('将在本集播完后关闭')
          } else {
            const mins = Math.max(1, Math.min(360, Math.round(input.minutes ?? 30)))
            sleepTimer = { mode: 'minutes', endsAt: Date.now() + mins * 60_000 }
            sleepTimeout = setTimeout(() => {
              clearSleepTimer()
              finish()
            }, mins * 60_000)
            toast(`将在 ${mins} 分钟后关闭`)
          }
          update({ sleepTimer: { ...sleepTimer } })
        } else if (input.action === 'hudLift') {
          hudLifted = input.active
          if (this.preferences.liftSubtitlesWithHud) {
            send([
              'set_property',
              'sub-pos',
              input.active ? Math.min(this.preferences.position, 88) : this.preferences.position,
            ])
          }
        } else if (changing) return
        else if (input.action === 'shortcut') {
          const binding = playerShortcuts[input.key]
          const command = binding.command(this.state)
          if (command.action === 'speed' && this.state.boostSpeed !== undefined) return
          this.control(command)
          if (command.action === 'speed') toast(`播放速度 ${command.value}×`)
          else if (command.action === 'setEq') toast(`${binding.label} ${Object.values(command.eq)[0]}`)
          else if (command.action === 'resetEq') toast('画面调色已还原')
          else if (command.action === 'rotate') toast(`旋转 ${command.angle}°`)
          else if (command.action === 'volume') toast(`音量 ${command.value}%`)
          else if (command.action === 'mute') toast(this.state.mute ? '已取消静音' : '已静音')
        } else if (input.action === 'skipSegment' || input.action === 'dismissSegment') {
          const span = this.state.segment
          if (!span || awaitingSeek) return
          if (input.action === 'skipSegment') skip(span)
          else {
            ignored.add(span.kind)
            update({ segment: undefined })
          }
        } else if (input.action === 'remove') {
          lineup.remove(input.index)
          update(lineup.snapshot)
        } else if (input.action === 'next' || input.action === 'previous' || input.action === 'jump') {
          const index =
            'index' in input ? input.index : lineup.index + (input.action === 'next' ? 1 : -1)
          if (index !== lineup.index) void switchTo(index)
        } else if (input.action === 'variant') {
          const variant = source.variants?.[input.index]
          if (variant && variant.id !== source.sourceId) {
            failures = 0
            void switchTo(lineup.index, { sourceId: variant.id, resume: this.state.time }, 'variant')
          }
        } else if (input.action === 'seek' || input.action === 'seekBy') {
          const { time, duration, seekTarget } = this.state
          const requested = input.action === 'seek' ? input.time : (seekTarget ?? time) + input.delta
          const target = Math.max(0, Math.min(duration || Infinity, requested))
          pendingResume = 0
          awaitingSeek = true
          positionRequest = undefined
          update({ seeking: true, seekTarget: target, segment: undefined })
          send(
            ['seek', target, seekMode(time, target, duration, input.action === 'seek' && input.scrub)],
            (seekId = ++nextRequestId),
          )
        } else if (input.action === 'volume') {
          send(['set_property', 'volume', input.value])
          update({ volume: input.value })
        } else if (input.action === 'mute') {
          send(['cycle', 'mute'])
        } else if (input.action === 'speed') {
          setSpeed(input.value, true)
          update({ speed: input.value })
        } else if (input.action === 'setAudio') {
          audioChoice = this.state.tracks.find((t) => t.type === 'audio' && t.id === input.id)
          send(['set_property', 'aid', input.id])
          if (audioChoice)
            remember({ audioLang: audioChoice.lang ?? '', audioTitle: audioChoice.title ?? '' })
        } else if (input.action === 'setSubtitle') {
          subtitleChoice =
            input.id === 0 ? 'off' : this.state.tracks.find((t) => t.type === 'sub' && t.id === input.id)
          send(['set_property', 'sid', input.id === 0 ? 'no' : input.id])
          if (subtitleChoice === 'off') remember({ subOff: true })
          else if (subtitleChoice)
            remember({
              subOff: false,
              subLang: subtitleChoice.lang ?? '',
              subTitle: subtitleChoice.title ?? '',
            })
        } else if (input.action === 'setSecondarySubtitle') {
          send(['set_property', 'secondary-sid', input.id === 0 ? 'no' : input.id])
          update({ secondarySubId: input.id })
        } else if (input.action === 'setAudioDelay' || input.action === 'adjustAudioDelay') {
          const base = this.state.audioDelay ?? 0
          const next = clampRound(
            input.action === 'setAudioDelay' ? input.value : base + input.delta,
            -30,
            30,
          )
          send(['set_property', 'audio-delay', next])
          update({ audioDelay: next })
          remember({ audioDelay: next })
        } else if (input.action === 'setSubDelay' || input.action === 'adjustSubDelay') {
          const base = this.state.subDelay ?? 0
          const next = clampRound(
            input.action === 'setSubDelay' ? input.value : base + input.delta,
            -60,
            60,
          )
          send(['set_property', 'sub-delay', next])
          update({ subDelay: next })
          remember({ subDelay: next })
        } else if (input.action === 'setAspect') {
          send([
            'set_property',
            'video-aspect-override',
            input.aspect === 'auto' ? '-1' : input.aspect,
          ])
          update({ aspect: input.aspect })
        } else if (input.action === 'setFit') {
          send(['set_property', 'panscan', input.mode === 'cover' ? 1 : 0])
          update({ fit: input.mode })
        } else if (input.action === 'rotate') {
          send(['set_property', 'video-rotate', input.angle])
          update({ rotate: input.angle })
        } else if (input.action === 'frameStep') {
          send(['frame-step'])
          toast('下一帧')
        } else if (input.action === 'frameBackStep') {
          send(['frame-back-step'])
          toast('上一帧')
        } else if (input.action === 'setZoom') {
          const val = Math.round(Math.max(-1, Math.min(2, input.value)) * 100) / 100
          send(['set_property', 'video-zoom', val])
          update({ zoom: val })
          toast(`缩放 ${Math.round(Math.pow(2, val) * 100)}%`)
        } else if (input.action === 'toggleHflip') {
          const next = !this.state.hflip
          send(['vf', next ? 'add' : 'remove', '@adol-hflip:hflip'])
          update({ hflip: next })
          toast(next ? '已水平镜像' : '已取消水平镜像')
        } else if (input.action === 'toggleVflip') {
          const next = !this.state.vflip
          send(['vf', next ? 'add' : 'remove', '@adol-vflip:vflip'])
          update({ vflip: next })
          toast(next ? '已垂直镜像' : '已取消垂直镜像')
        } else if (input.action === 'setAudioDevice') {
          send(['set_property', 'audio-device', input.name])
          update({ audioDevice: input.name })
          toast('已切换音频输出设备')
        } else if (input.action === 'setEq') {
          const nextEq: VideoEq = {
            ...(this.state.eq ?? defaultEq),
            ...input.eq,
          }
          for (const key of ['brightness', 'contrast', 'saturation', 'gamma'] as const) {
            if (input.eq[key] !== undefined) {
              const val = Math.round(Math.max(-100, Math.min(100, nextEq[key])))
              nextEq[key] = val
              send(['set_property', key, val])
            }
          }
          update({ eq: nextEq })
        } else if (input.action === 'resetEq') {
          for (const key of ['brightness', 'contrast', 'saturation', 'gamma'] as const)
            send(['set_property', key, 0])
          update({ eq: { ...defaultEq } })
        } else if (input.action === 'abLoop') {
          const cur = this.state.abLoop
          send(['ab-loop'])
          toast(
            cur?.a === undefined
              ? 'A 点已标记'
              : cur.b === undefined
                ? 'A-B 循环已开启'
                : 'A-B 循环已取消',
          )
        } else if (input.action === 'screenshot') {
          const id = ++nextRequestId
          screenshots.set(id, input.withSub)
          send(['screenshot', input.withSub ? 'subtitles' : 'video'], id)
        } else if (input.action === 'loadSubtitle') {
          try {
            const path = resolveSubtitleFile(input.path)
            const id = ++nextRequestId
            subtitleRequests.add(id)
            send(['sub-add', path, 'cached'], id)
          } catch (error) {
            toast(error instanceof UserError ? error.message : '无法读取字幕文件')
          }
        } else if (input.action === 'fullscreen') {
          initial.onClientMessage?.(['toggle-fullscreen'])
        } else if (input.action === 'pause' || input.action === 'audio' || input.action === 'subtitle') {
          send(['cycle', { audio: 'aid', subtitle: 'sid', pause: 'pause' }[input.action]])
        }
      },
    }
    this.notify(
      (this.state = {
        ...idle,
        ...lineup.snapshot,
        status: 'loading',
        title: initial.title,
        subTitle: initial.subTitle,
        itemId: initial.itemId,
        sourceKind: initial.sourceKind,
        remote: !!initial.itemId,
        fullscreen: Boolean(initial.fullscreen),
        renderPreset: this.preferences.renderPreset,
        volumeMax: this.preferences.volumeMax,
        sleepTimer: { ...sleepTimer },
      }),
    )
    if (initial.lineup) {
      const original = lineup.current
      void initial
        .lineup()
        .then((entries) => {
          if (ended || lineup.current !== original) return
          lineup.populate(entries)
          update(lineup.snapshot)
        })
        .catch(() => {
          if (!ended) this.log('queue-unavailable')
        })
    }
    connect(0)
  }
}
