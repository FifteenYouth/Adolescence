import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, unlinkSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createConnection, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { RemotePreviewMode } from '../../shared/preferences'
import type { MediaSource } from './queue'

function jpeg(data: Buffer) {
  if (data.length > 512 * 1024 || data[0] !== 0xff || data[1] !== 0xd8) return ''
  return 'data:image/jpeg;base64,' + data.toString('base64')
}

function isRemoteHttpUrl(url: string) {
  return /^https?:\/\//i.test(url)
}

// Binary-subdivision (coarse-to-fine) timestamps so hovering anywhere on a local
// timeline hits a nearby keyframe almost immediately while background pre-warming runs.
export function coarseToFineSamples(duration: number, maxCount = 48): number[] {
  if (!Number.isFinite(duration) || duration < 4 || maxCount <= 0) return []
  const maxTime = Math.max(0, duration - 0.1)
  const seen = new Set<number>()
  const result: number[] = []
  let denom = 2
  while (result.length < maxCount && denom <= 128) {
    for (let num = 1; num < denom && result.length < maxCount; num += 2) {
      const sec = Math.floor(Math.min(maxTime, Math.max(0, (duration * num) / denom)))
      if (!seen.has(sec)) {
        seen.add(sec)
        result.push(sec)
      }
    }
    denom *= 2
  }
  return result
}

// BIF v0 uses little-endian timestamp/offset pairs followed by a sentinel offset.
// https://developer.roku.com/dev/docs/bif-file-creation
export function bifFrame(data: Buffer, seconds: number) {
  if (
    data.length < 80 ||
    data.toString('hex', 0, 8) !== '894249460d0a1a0a' ||
    data.readUInt32LE(8) !== 0
  )
    return ''
  const count = data.readUInt32LE(12)
  const tableEnd = 64 + (count + 1) * 8
  if (!count || tableEnd > data.length) return ''
  const unit = data.readUInt32LE(16) || 1000
  let lo = 0,
    hi = count
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (data.readUInt32LE(64 + mid * 8) * unit <= seconds * 1000) lo = mid
    else hi = mid
  }
  const start = data.readUInt32LE(68 + lo * 8)
  const end = data.readUInt32LE(76 + lo * 8)
  if (start < tableEnd || end <= start || end > data.length) return ''
  return jpeg(data.subarray(start, end))
}

// A separate, silent single-frame decoder. Keep the stream URL off the command line
// and pipe the JPEG back without touching the playing mpv instance or writing files.
function decodeFrame(exe: string, source: MediaSource, time: number, signal: AbortSignal) {
  return new Promise<string>((resolve) => {
    if (signal.aborted || /[\r\n]/.test(source.url)) return resolve('')
    const args = [
      '--no-config',
      '--load-scripts=no',
      '--no-ytdl',
      '--no-terminal',
      '--no-osc',
      '--no-audio',
      '--no-sub',
      '--no-sub-auto',
      '--no-audio-file-auto',
      '--no-resume-playback',
      '--no-save-position-on-quit',
      '--no-cache',
      '--network-timeout=4',
      '--tls-verify=yes',
      '--vd-lavc-fast',
      '--vd-lavc-skiploopfilter=all',
      '--vd-lavc-skipframe=nonkey',
      '--vd-lavc-threads=4',
      '--sws-fast=yes',
      '--sws-scaler=fast-bilinear',
      '--hr-seek=no',
      '--start=' + time,
      '--frames=1',
      '--vf=scale=288:162:flags=fast_bilinear:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p',
      '--o=-',
      '--of=image2pipe',
      '--ovc=mjpeg',
      '--ovcopts=threads=1,strict=-1',
      '--user-agent=' + (source.userAgent || 'Adolescence/0.1.0'),
      '--referrer=' + (source.referer || ''),
      '--playlist=-',
    ]
    const child = execFile(
      exe,
      args,
      {
        windowsHide: true,
        encoding: 'buffer',
        maxBuffer: 512 * 1024,
        timeout: 6000,
        signal,
      },
      (error, bytes) => resolve(error ? '' : jpeg(bytes)),
    )
    child.stdin?.on('error', () => resolve(''))
    child.stdin?.end(source.url + '\n')
  })
}

type IpcReply = { request_id?: number; error?: string; event?: string }
type LiveSlot = {
  time: number
  signal: AbortSignal
  resolve: (frame: string) => void
  onAbort: () => void
}

// Persistent headless mpv worker for local files: keeps the demuxer/decoder warm so
// keyframe-first thumbnail seeks resolve quickly without cold-starting mpv per hover,
// using latest-wins single-slot scheduling so rapid scrubbing never builds a backlog.
class LocalPreviewWorker {
  private readonly pipe: string
  private readonly outPath: string
  private ready?: Promise<boolean>
  private child?: ChildProcess
  private socket?: Socket
  private dead = false
  private waiters = new Map<number, (m: IpcReply) => void>()
  private nextId = 1
  private onEvent?: (event: string) => void
  private running = false
  private pendingLive?: LiveSlot
  private lastTime?: number
  private lastFrame = ''

  constructor(
    private exe: string,
    private url: string,
    tempDir?: string,
  ) {
    const id = randomUUID()
    this.pipe = `\\\\.\\pipe\\adolescence-thumb-${process.pid}-${id}`
    const dir = tempDir ? join(tempDir, 'preview') : tmpdir()
    try {
      mkdirSync(dir, { recursive: true })
    } catch {
      // Fallback below handles write failure gracefully.
    }
    this.outPath = join(dir, `thumb-${id}.jpg`)
  }

  private send(command: unknown[]): Promise<IpcReply> {
    if (this.dead || !this.socket || !this.socket.writable) {
      return Promise.resolve({ error: 'disposed' })
    }
    const id = this.nextId++
    return new Promise<IpcReply>((resolve) => {
      const timer = setTimeout(() => {
        if (this.waiters.delete(id)) resolve({ error: 'timeout' })
      }, 2500)
      this.waiters.set(id, (msg) => {
        clearTimeout(timer)
        resolve(msg)
      })
      try {
        this.socket!.write(JSON.stringify({ command, request_id: id }) + '\n')
      } catch {
        clearTimeout(timer)
        this.waiters.delete(id)
        resolve({ error: 'write-failed' })
      }
    })
  }

  private waitEvent(name: string, timeoutMs: number): Promise<boolean> {
    if (this.dead) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
      const done = (ok: boolean) => {
        clearTimeout(timer)
        if (this.onEvent === handler) this.onEvent = undefined
        resolve(ok)
      }
      const handler = (event: string) => {
        if (event === name) done(true)
      }
      const timer = setTimeout(() => done(false), timeoutMs)
      this.onEvent = handler
    })
  }

  private clearPendingLive() {
    if (!this.pendingLive) return
    const slot = this.pendingLive
    this.pendingLive = undefined
    slot.signal.removeEventListener('abort', slot.onAbort)
    slot.resolve('')
  }

  private failAll() {
    this.dead = true
    this.onEvent = undefined
    this.clearPendingLive()
    for (const [, fn] of this.waiters) fn({ error: 'disposed' })
    this.waiters.clear()
  }

  private async connectPipe(): Promise<Socket | undefined> {
    const deadline = Date.now() + 3000
    while (!this.dead && Date.now() < deadline) {
      const sock = await new Promise<Socket | undefined>((resolve) => {
        const client = createConnection(this.pipe)
        const fail = () => {
          client.destroy()
          resolve(undefined)
        }
        client.once('error', fail)
        client.once('connect', () => {
          client.removeListener('error', fail)
          resolve(client)
        })
      })
      if (sock) return sock
      if (this.dead) break
      await delay(20)
    }
    return undefined
  }

  start(): Promise<boolean> {
    if (this.ready) return this.ready
    this.ready = (async () => {
      if (this.dead || !this.exe || !this.url || /[\r\n]/.test(this.url)) {
        this.dead = true
        return false
      }
      const args = [
        '--no-config',
        '--load-scripts=no',
        '--no-ytdl',
        '--no-terminal',
        '--no-osc',
        '--no-osd-bar',
        '--no-audio',
        '--no-sub',
        '--no-sub-auto',
        '--no-audio-file-auto',
        '--no-resume-playback',
        '--no-save-position-on-quit',
        '--no-cache',
        '--idle=yes',
        '--pause=yes',
        '--keep-open=yes',
        '--vo=null',
        '--ao=null',
        '--hwdec=no',
        '--vd-lavc-fast',
        '--vd-lavc-skiploopfilter=all',
        '--vd-lavc-skipframe=nonkey',
        '--vd-lavc-threads=4',
        '--sws-fast=yes',
        '--sws-scaler=fast-bilinear',
        '--hr-seek=no',
        '--demuxer-readahead-secs=0',
        '--vf=scale=288:162:flags=fast_bilinear:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p',
        '--screenshot-format=jpg',
        '--screenshot-jpeg-quality=72',
        '--input-ipc-server=' + this.pipe,
      ]
      try {
        const child = spawn(this.exe, args, { windowsHide: true, stdio: 'ignore' })
        if (!child || typeof child.once !== 'function') {
          this.dead = true
          return false
        }
        this.child = child
        child.once('error', () => this.failAll())
        child.once('exit', () => this.failAll())
      } catch {
        this.dead = true
        return false
      }

      const socket = await this.connectPipe()
      if (!socket || this.dead) {
        socket?.destroy()
        this.dispose()
        return false
      }
      this.socket = socket
      let buf = ''
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8')
        for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
          const line = buf.slice(0, i)
          buf = buf.slice(i + 1)
          if (!line) continue
          try {
            const msg = JSON.parse(line) as IpcReply
            if (typeof msg.request_id === 'number') {
              const fn = this.waiters.get(msg.request_id)
              if (fn) {
                this.waiters.delete(msg.request_id)
                fn(msg)
              }
            }
            if (msg.event) this.onEvent?.(msg.event)
          } catch {
            // Ignore malformed IPC lines.
          }
        }
      })
      socket.once('error', () => this.failAll())
      socket.once('close', () => this.failAll())

      const restarted = this.waitEvent('playback-restart', 4000)
      const loadRes = await this.send(['loadfile', this.url, 'replace'])
      if (loadRes.error !== 'success' || !(await restarted) || this.dead) {
        this.dispose()
        return false
      }
      return true
    })()
    return this.ready
  }

  private async doCapture(time: number, signal: AbortSignal): Promise<string> {
    if (signal.aborted || this.dead) return ''
    if (this.lastTime !== undefined && this.lastFrame && Math.abs(time - this.lastTime) <= 0.5) {
      return this.lastFrame
    }
    const ok = await this.start()
    if (!ok || signal.aborted || this.dead) return ''
    const restarted = this.waitEvent('playback-restart', 800)
    const seekRes = await this.send(['seek', time, 'absolute+keyframes'])
    if (seekRes.error !== 'success') return ''
    await restarted
    if (signal.aborted || this.dead) return ''
    const shotRes = await this.send(['screenshot-to-file', this.outPath, 'video'])
    if (shotRes.error !== 'success' || signal.aborted || this.dead) return ''
    try {
      const frame = jpeg(await readFile(this.outPath))
      if (frame) {
        this.lastTime = time
        this.lastFrame = frame
      }
      return frame
    } catch {
      return ''
    }
  }

  private pump() {
    if (this.running || this.dead) return
    this.running = true
    void (async () => {
      try {
        while (!this.dead && this.pendingLive) {
          const slot = this.pendingLive
          this.pendingLive = undefined
          slot.signal.removeEventListener('abort', slot.onAbort)
          if (slot.signal.aborted) {
            slot.resolve('')
            continue
          }
          const frame = await this.doCapture(slot.time, slot.signal).catch(() => '')
          slot.resolve(frame)
        }
      } finally {
        this.running = false
        if (!this.dead && this.pendingLive) this.pump()
      }
    })()
  }

  capture(time: number, signal: AbortSignal): Promise<string> {
    if (signal.aborted || this.dead) return Promise.resolve('')
    if (this.lastTime !== undefined && this.lastFrame && Math.abs(time - this.lastTime) <= 0.5) {
      return Promise.resolve(this.lastFrame)
    }
    this.clearPendingLive()
    return new Promise<string>((resolve) => {
      const slot: LiveSlot = {
        time,
        signal,
        resolve,
        onAbort: () => {
          if (this.pendingLive === slot) {
            this.pendingLive = undefined
            resolve('')
          }
        },
      }
      this.pendingLive = slot
      signal.addEventListener('abort', slot.onAbort, { once: true })
      this.pump()
    })
  }

  async captureBackground(time: number, signal: AbortSignal): Promise<string> {
    if (this.running || this.pendingLive || signal.aborted || this.dead) return ''
    this.running = true
    try {
      return await this.doCapture(time, signal)
    } catch {
      return ''
    } finally {
      this.running = false
      if (!this.dead && this.pendingLive) this.pump()
    }
  }

  dispose() {
    if (this.dead && !this.socket && !this.child) return
    const socket = this.socket
    const child = this.child
    this.socket = undefined
    this.child = undefined
    if (socket && socket.writable && !this.dead) {
      try {
        socket.write(JSON.stringify({ command: ['quit'], request_id: this.nextId++ }) + '\n')
      } catch {
        // Ignore errors during shutdown.
      }
    }
    this.failAll()
    try {
      socket?.destroy()
    } catch {
      // Ignore socket cleanup errors.
    }
    try {
      child?.kill()
    } catch {
      // Ignore process cleanup errors.
    }
    try {
      unlinkSync(this.outPath)
    } catch {
      // Ignore missing temp thumbnail.
    }
  }
}

export class PreviewFrames {
  private archive?: Promise<Buffer | undefined>
  private session = new AbortController()
  private pending?: AbortController
  private cache = new Map<number, string>()
  private worker?: LocalPreviewWorker
  private duration = 0
  private prewarming = false
  private userActiveUntil = 0

  constructor(
    private exe: string,
    private source: MediaSource,
    private mode: RemotePreviewMode = 'auto',
    private tempDir?: string,
  ) {}

  configure(mode: RemotePreviewMode) {
    this.mode = mode
    if (mode === 'off' && isRemoteHttpUrl(this.source.url)) {
      this.pending?.abort()
    }
  }

  private remember(key: number, frame: string) {
    if (!frame) return
    if (this.cache.has(key)) this.cache.delete(key)
    else if (this.cache.size >= 600) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(key, frame)
  }

  private async prewarm(duration: number) {
    if (this.prewarming || this.session.signal.aborted) return
    this.prewarming = true
    const worker = this.worker
    if (!worker) return
    try {
      const ok = await worker.start()
      if (!ok || this.session.signal.aborted) return
      const samples = coarseToFineSamples(duration, 48)
      for (const sec of samples) {
        if (this.session.signal.aborted) break
        while (!this.session.signal.aborted && Date.now() < this.userActiveUntil) {
          await delay(250, undefined, { signal: this.session.signal }).catch(() => {})
        }
        if (this.session.signal.aborted) break
        if (this.cache.has(sec)) continue
        const frame = await worker.captureBackground(sec, this.session.signal)
        if (frame && !this.session.signal.aborted) this.remember(sec, frame)
        await delay(15, undefined, { signal: this.session.signal }).catch(() => {})
      }
    } catch {
      // Ignore background pre-warm failures; live hover still decodes on demand.
    }
  }

  warm(duration?: number) {
    if (this.source.isCloudMount || isRemoteHttpUrl(this.source.url) || this.source.thumbnails || this.session.signal.aborted) return
    if (!this.exe || !this.source.url) return
    if (duration && Number.isFinite(duration) && duration > this.duration) {
      this.duration = duration
    }
    this.worker ??= new LocalPreviewWorker(this.exe, this.source.url, this.tempDir)
    void this.worker.start().catch(() => {})
    if (this.duration >= 4 && !this.prewarming) void this.prewarm(this.duration)
  }

  dispose() {
    this.session.abort()
    this.pending?.abort()
    this.worker?.dispose()
    this.worker = undefined
    this.cache.clear()
  }

  async get(time: number | null, allowRemoteDecode = true) {
    this.pending?.abort()
    if (time === null || this.session.signal.aborted) return ''
    const isRemote = isRemoteHttpUrl(this.source.url)
    const skipPrewarm = isRemote || !!this.source.isCloudMount
    if (isRemote && this.mode === 'off') return ''
    if (!skipPrewarm) this.userActiveUntil = Date.now() + 800
    const key = Math.floor(time)
    const hit =
      this.cache.get(key) ??
      (!skipPrewarm && this.duration > 1800
        ? (this.cache.get(key - 1) ?? this.cache.get(key + 1))
        : undefined)
    if (hit) return hit
    const pending = new AbortController()
    this.pending = pending
    let frame = ''
    if (this.source.thumbnails) {
      this.archive ??= this.source.thumbnails(this.session.signal).catch(() => undefined)
      const data = await this.archive
      if (pending.signal.aborted) return ''
      if (data) frame = bifFrame(data, time)
    }
    if (!frame) {
      if (skipPrewarm) {
        if (this.mode === 'bif-only' || !allowRemoteDecode) return ''
        // Only start a remote decoder once the pointer settles. Index hits stay immediate.
        await delay(160, undefined, { signal: pending.signal }).catch(() => {})
        if (pending.signal.aborted) return ''
        frame = await decodeFrame(this.exe, this.source, key, pending.signal)
      } else {
        if (this.exe && this.source.url) {
          this.worker ??= new LocalPreviewWorker(this.exe, this.source.url, this.tempDir)
          frame = await this.worker.capture(key, pending.signal)
        }
        if (!frame && !pending.signal.aborted) {
          frame = await decodeFrame(this.exe, this.source, key, pending.signal)
        }
      }
    }
    if (pending.signal.aborted || !frame) return ''
    this.remember(key, frame)
    return frame
  }
}
