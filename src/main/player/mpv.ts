import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createConnection, type Socket } from 'node:net'
import { existsSync } from 'node:fs'
import { type Playback, type Controls, type Track, idle } from '../../shared/types'
import { UserError } from '../utils'
import { encode, Lines, Progress, type Message } from './protocol'

type Source = {
  itemId?: string
  url: string
  title: string
  subTitle?: string
  resume?: number
  subtitles?: string[]
  userAgent?: string
  referer?: string
  wid?: string
  fullscreen?: boolean
  onMouseActivity?: () => void
  onClientMessage?: (args: string[]) => void
  report?: (event: string, time: number, paused: boolean) => Promise<void>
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
      type: t.type,
      title: typeof t.title === 'string' && t.title ? t.title : undefined,
      lang: typeof t.lang === 'string' && t.lang ? t.lang : undefined,
      codec: typeof t.codec === 'string' && t.codec ? t.codec.toUpperCase() : undefined,
      external: Boolean(t.external),
      selected: Boolean(t.selected),
    })
  }
  return result
}

export class Player {
  private current?: { stop: () => void; control: (input: Controls) => void }
  private pending = new Set<Promise<void>>()
  state: Playback = idle
  constructor(
    private executable: string,
    private notify: (p: Playback) => void,
  ) {}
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
  open(source: Source) {
    if (!existsSync(this.executable)) throw new UserError('未安装 mpv，请运行 scripts/setup.ps1。')
    this.current?.stop()
    const pipe = '\\\\.\\pipe\\adolescence-' + randomUUID()
    const args = [
      '--no-config',
      '--idle=yes',
      '--no-terminal',
      '--no-ytdl',
      '--osc=no',
      '--osd-level=0',
      '--vo=gpu-next',
      '--hwdec=auto-safe',
      '--tls-verify=yes',
      '--sub-auto=no',
      '--cache=yes',
      '--stream-lavf-o=reconnect=1,reconnect_streamed=1,reconnect_delay_max=5',
      '--title=Adolescence',
      '--input-ipc-server=' + pipe,
    ]
    if (source.wid) args.push('--wid=' + source.wid)
    else args.push('--border=no')

    const child = spawn(this.executable, args, { windowsHide: true, stdio: 'ignore' })
    let socket: Socket | undefined
    let ended = false,
      loaded = false,
      paused = false,
      pendingResume = source.resume && source.resume > 0 ? source.resume : 0,
      awaitingSeek = false,
      lastMouse = ''
    const update = (patch: Partial<Playback>) => {
      this.state = { ...this.state, ...patch }
      this.notify(this.state)
    }
    const send = (cmd: unknown[], id?: number) => socket?.write(encode(cmd, id))
    const progress = new Progress(source.report, () => this.state)
    const timeout = setTimeout(() => finish('起播超时，请检查媒体源和网络设置。'), 45_000)
    const exited = new Promise<void>((resolve) => child.once('close', () => resolve()))
    const finish = (message?: string) => {
      if (ended) return
      ended = true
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
      this.notify((this.state = message ? { ...idle, status: 'failed', message } : idle))
    }
    const onMessage = (m: Message) => {
      if (ended) return
      if (m.request_id && m.request_id <= 5 && m.error !== 'success') {
        finish('播放器未接受网络设置或媒体地址。')
        return
      }
      if (m.event === 'end-file') {
        if (m.reason !== 'redirect')
          finish(m.reason === 'error' ? '播放失败，请检查媒体权限、网络请求头和解码支持。' : undefined)
      } else if (m.event === 'file-loaded') {
        clearTimeout(timeout)
        loaded = true
        update({
          status: paused ? 'paused' : 'playing',
          time: source.resume || 0,
        })
        source.subtitles?.forEach((url, i) =>
          send(['sub-add', url, i ? 'auto' : 'select', '外挂字幕 ' + (i + 1)]),
        )
        progress.start()
      } else if (m.event === 'seek') {
        awaitingSeek = true
      } else if (m.event === 'playback-restart') {
        if (loaded && awaitingSeek) {
          awaitingSeek = false
          progress.update('seek')
        }
      } else if (m.event === 'client-message' && Array.isArray(m.args)) {
        source.onClientMessage?.(m.args)
      } else if (m.event === 'property-change') {
        const v = m.data
        if (m.name === 'pause' && typeof v === 'boolean' && v !== paused) {
          paused = v
          if (loaded) {
            update({ status: paused ? 'paused' : 'playing' })
            progress.update(paused ? 'pause' : 'unpause')
          }
        } else if (m.name === 'time-pos' && typeof v === 'number' && loaded) {
          // Guard against mpv reporting initial 0s before start-position seek settles (P0 #1)
          if (pendingResume > 1) {
            if (v >= pendingResume - 2) pendingResume = 0
            else return
          }
          update({ time: v })
        } else if (m.name === 'duration' && typeof v === 'number') {
          update({ duration: v })
        } else if (m.name === 'hwdec-current' && typeof v === 'string') {
          update({ decoder: v })
        } else if (m.name === 'volume' && typeof v === 'number') {
          update({ volume: Math.round(v) })
        } else if (m.name === 'mute' && typeof v === 'boolean') {
          update({ mute: v })
        } else if (m.name === 'speed' && typeof v === 'number') {
          update({ speed: v })
        } else if (m.name === 'video-params' && v && typeof v === 'object') {
          const params = v as Record<string, unknown>
          if (typeof params.w === 'number' && typeof params.h === 'number' && params.w > 0 && params.h > 0)
            update({ videoSize: `${params.w}×${params.h}` })
        } else if (m.name === 'track-list' && Array.isArray(v)) {
          const tracks = parseTracks(v)
          const sub = tracks.find((t) => t.type === 'sub' && t.selected)
          update({
            tracks,
            subtitle: sub ? (sub.external ? '外挂字幕' : '内嵌字幕') : undefined,
          })
        } else if (m.name === 'mouse-pos' && v && typeof v === 'object') {
          const pos = v as Record<string, unknown>
          if (typeof pos.x === 'number' && typeof pos.y === 'number') {
            const key = `${pos.x},${pos.y}`
            if (lastMouse && key !== lastMouse) source.onMouseActivity?.()
            lastMouse = key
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
          'hwdec-current',
          'track-list',
          'volume',
          'mute',
          'speed',
          'mouse-pos',
          'video-params',
        ]
        names.forEach((key, i) => send(['observe_property', i + 1, key]))
        send(['set_property', 'force-media-title', source.title], 1)
        send(['set_property', 'user-agent', source.userAgent || 'Adolescence/0.1.0'], 2)
        if (source.referer) send(['set_property', 'referrer', source.referer], 3)
        if (source.resume && source.resume > 0)
          send(['set_property', 'start', '+' + source.resume], 4)
        send(['keybind', 'f', 'script-message toggle-fullscreen'])
        send(['keybind', 'F', 'script-message toggle-fullscreen'])
        send(['keybind', 'ESC', 'script-message exit-fullscreen'])
        send(['keybind', 'MBTN_LEFT_DBL', 'script-message toggle-fullscreen'])
        send(['keybind', 'MBTN_LEFT', 'cycle pause'])
        send(['loadfile', source.url, 'replace'], 5)
      })
    }
    child.once('error', () => finish('无法启动 mpv，请检查安装。'))
    child.once('close', (code) => finish(code === 0 && loaded ? undefined : 'mpv 意外退出。'))
    this.current = {
      stop: () => finish(),
      control: (input) => {
        if (input.action === 'stop') {
          finish()
        } else if (input.action === 'seek') {
          pendingResume = 0
          awaitingSeek = true
          update({ time: input.time })
          send(['seek', input.time, 'absolute+exact'])
        } else if (input.action === 'seekBy') {
          pendingResume = 0
          awaitingSeek = true
          send(['seek', input.delta, 'relative'])
        } else if (input.action === 'volume') {
          send(['set_property', 'volume', input.value])
        } else if (input.action === 'mute') {
          send(['cycle', 'mute'])
        } else if (input.action === 'speed') {
          send(['set_property', 'speed', input.value])
        } else if (input.action === 'setAudio') {
          send(['set_property', 'aid', input.id])
        } else if (input.action === 'setSubtitle') {
          send(['set_property', 'sid', input.id === 0 ? 'no' : input.id])
        } else if (input.action === 'fullscreen') {
          source.onClientMessage?.(['toggle-fullscreen'])
        } else if (input.action === 'pause' || input.action === 'audio' || input.action === 'subtitle') {
          send(['cycle', { audio: 'aid', subtitle: 'sid', pause: 'pause' }[input.action]])
        }
      },
    }
    this.notify(
      (this.state = {
        ...idle,
        status: 'loading',
        title: source.title,
        subTitle: source.subTitle,
        itemId: source.itemId,
        fullscreen: Boolean(source.fullscreen),
      }),
    )
    connect(0)
  }
}
