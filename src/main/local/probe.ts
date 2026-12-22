import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { MediaInfo, StreamOption } from '../../shared/types'

export type ProbeResult = {
  durationSec: number
  mediaInfo: MediaInfo
}

type MpvTrack = {
  id: number
  type: string
  title?: string
  lang?: string
  codec?: string
  default?: boolean
  external?: boolean
  'demux-w'?: number
  'demux-h'?: number
  'demux-channel-count'?: number
}

function sendCmd(pipe: string, cmd: unknown[]): Promise<unknown> {
  return new Promise((resolve) => {
    const socket = createConnection(pipe)
    let buf = ''
    const timer = setTimeout(() => {
      socket.destroy()
      resolve(undefined)
    }, 2500)
    socket.on('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
    socket.on('connect', () => {
      socket.write(JSON.stringify({ command: cmd, request_id: 1 }) + '\n')
    })
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      const lines = buf.split('\n')
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const msg = JSON.parse(line) as { request_id?: number; data?: unknown }
          if (msg.request_id === 1) {
            clearTimeout(timer)
            socket.end()
            resolve(msg.data)
            return
          }
        } catch {
          /* wait for more data */
        }
      }
    })
  })
}

export async function probeMediaFile(exe: string | undefined, filePath: string, size?: number): Promise<ProbeResult | null> {
  if (!exe) return null
  const pipe = process.platform === 'win32'
    ? `\\\\.\\pipe\\adol-probe-${randomUUID()}`
    : join(tmpdir(), `adol-probe-${randomUUID()}.sock`)
  const args = [
    '--no-config',
    '--load-scripts=no',
    '--no-ytdl',
    '--no-terminal',
    '--no-osc',
    '--no-audio',
    '--no-video',
    '--pause=yes',
    '--idle=yes',
    '--ao=null',
    '--vo=null',
    '--input-ipc-server=' + pipe,
    filePath,
  ]
  const child = spawn(exe, args, { windowsHide: true, stdio: 'ignore' })
  try {
    let tracks: MpvTrack[] = []
    let duration = 0
    for (let i = 0; i < 20; i++) {
      await delay(120)
      const rawTracks = await sendCmd(pipe, ['get_property', 'track-list'])
      if (Array.isArray(rawTracks) && rawTracks.length > 0) {
        tracks = rawTracks as MpvTrack[]
        const rawDur = await sendCmd(pipe, ['get_property', 'duration'])
        if (typeof rawDur === 'number' && Number.isFinite(rawDur)) duration = rawDur
        break
      }
    }
    if (tracks.length === 0) return null
    const video = tracks.find((t) => t.type === 'video')
    const audio: StreamOption[] = tracks
      .filter((t) => t.type === 'audio')
      .map((t) => ({
        index: t.id,
        label: [t.lang?.toUpperCase(), t.title, t.codec?.toUpperCase(), t['demux-channel-count'] ? `${t['demux-channel-count']}ch` : ''].filter(Boolean).join(' · ') || `音轨 ${t.id}`,
        isDefault: !!t.default,
        external: !!t.external,
      }))
    const subtitles: StreamOption[] = tracks
      .filter((t) => t.type === 'sub')
      .map((t) => ({
        index: t.id,
        label: [t.lang?.toUpperCase(), t.title, t.codec?.toUpperCase()].filter(Boolean).join(' · ') || `字幕 ${t.id}`,
        isDefault: !!t.default,
        external: !!t.external,
      }))
    const res = video?.['demux-w'] && video?.['demux-h'] ? `${video['demux-w']}×${video['demux-h']}` : undefined
    const firstAudio = tracks.find((t) => t.type === 'audio')
    return {
      durationSec: duration,
      mediaInfo: {
        path: filePath,
        container: extname(filePath).replace('.', '').toUpperCase() || undefined,
        videoCodec: video?.codec?.toUpperCase(),
        resolution: res,
        audioCodec: firstAudio?.codec?.toUpperCase(),
        audio,
        subtitles,
        size,
      },
    }
  } finally {
    try { child.kill() } catch {}
  }
}