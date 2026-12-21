import { execFile } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import type { RemotePreviewMode } from '../../shared/preferences'
import type { MediaSource } from './queue'

function jpeg(data: Buffer) {
  if (data.length > 512 * 1024 || data[0] !== 0xff || data[1] !== 0xd8) return ''
  return 'data:image/jpeg;base64,' + data.toString('base64')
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
      '--vd-lavc-threads=2',
      '--start=' + time,
      '--frames=1',
      '--vf=scale=320:180:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p',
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

export class PreviewFrames {
  private archive?: Promise<Buffer | undefined>
  private session = new AbortController()
  private pending?: AbortController
  private cache = new Map<number, string>()

  constructor(
    private exe: string,
    private source: MediaSource,
    private mode: RemotePreviewMode = 'auto',
  ) {}

  configure(mode: RemotePreviewMode) {
    this.mode = mode
    if (mode === 'off' && this.source.itemId) {
      this.pending?.abort()
    }
  }

  dispose() {
    this.session.abort()
    this.pending?.abort()
    this.cache.clear()
  }

  async get(time: number | null, allowRemoteDecode = true) {
    this.pending?.abort()
    if (time === null || this.session.signal.aborted) return ''
    const isRemote = !!this.source.itemId
    if (isRemote && this.mode === 'off') return ''
    const key = Math.floor(time)
    const hit = this.cache.get(key)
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
      if (isRemote && (this.mode === 'bif-only' || !allowRemoteDecode)) return ''
      // Only start a decoder once the pointer settles. Index hits stay immediate.
      await delay(isRemote ? 160 : 85, undefined, { signal: pending.signal }).catch(
        () => {},
      )
      if (pending.signal.aborted) return ''
      frame = await decodeFrame(this.exe, this.source, key, pending.signal)
    }
    if (pending.signal.aborted || !frame) return ''
    if (this.cache.size >= 60) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(key, frame)
    return frame
  }
}
