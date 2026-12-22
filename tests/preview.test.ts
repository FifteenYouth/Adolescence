import { beforeEach, describe, expect, it, vi } from 'vitest'

const { execFileMock, spawnMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  spawnMock: vi.fn(),
}))
vi.mock('node:child_process', () => ({ execFile: execFileMock, spawn: spawnMock }))

import { bifFrame, coarseToFineSamples, PreviewFrames } from '../src/main/player/preview'
import { chapters, timelineChapters } from '../src/main/player/segments'

beforeEach(() => {
  execFileMock.mockReset()
  spawnMock.mockReset()
})

function twoFrames() {
  const data = Buffer.alloc(94)
  data.write('894249460d0a1a0a', 'hex')
  data.writeUInt32LE(2, 12)
  data.writeUInt32LE(500, 16)
  data.writeUInt32LE(88, 68)
  data.writeUInt32LE(10, 72)
  data.writeUInt32LE(91, 76)
  data.writeUInt32LE(0xffffffff, 80)
  data.writeUInt32LE(94, 84)
  data.write('ffd801ffd802', 88, 'hex')
  return data
}

describe('seek previews', () => {
  it('merges overlapping markers without changing skip input or exposing signed addresses', () => {
    const points = chapters([
      { MarkerType: 'IntroStart', StartPositionTicks: 0 },
      { MarkerType: 'IntroEnd', StartPositionTicks: 100000000 },
      { time: 10.1, title: '重逢' },
      { time: 25, title: 'https://cdn.invalid/?api_key=secret' },
      { time: 32, title: '结束' },
    ])
    expect(timelineChapters(points, 32)).toEqual([
      { time: 0, title: '片头' },
      { time: 10, title: '重逢' },
      { time: 25, title: '章节 3' },
    ])
    expect(points).toHaveLength(5)
  })

  it('selects the correct timestamp and ignores broken BIF offsets', () => {
    const data = twoFrames()
    expect(bifFrame(data, 4.99)).toBe('data:image/jpeg;base64,/9gB')
    expect(bifFrame(data, 5)).toBe('data:image/jpeg;base64,/9gC')
    expect(bifFrame(data.subarray(0, 93), 25)).toBe('')
    data.writeUInt32LE(0xffffffff, 12)
    expect(bifFrame(data, 0)).toBe('')
  })

  it('shares a single index across hover requests and discards stale results', async () => {
    const thumbnails = vi.fn(async () => twoFrames())
    const frames = new PreviewFrames('', { url: '', title: '', thumbnails })
    const first = frames.get(0)
    const next = frames.get(7)
    expect(await first).toBe('')
    expect(await next).toBe('data:image/jpeg;base64,/9gC')
    expect(await frames.get(0)).toBe('data:image/jpeg;base64,/9gB')
    expect(thumbnails).toHaveBeenCalledTimes(1)
    frames.dispose()
    expect(await frames.get(0)).toBe('')
  })

  it('skips thumbnails and fallback decode when remotePreview is off', async () => {
    const thumbnails = vi.fn(async () => twoFrames())
    const frames = new PreviewFrames(
      'mpv.exe',
      { url: 'https://example.invalid/video.mkv', title: 'Remote', itemId: 'item-1', thumbnails },
      'off',
    )
    expect(await frames.get(5)).toBe('')
    expect(thumbnails).not.toHaveBeenCalled()
    expect(execFileMock).not.toHaveBeenCalled()
    frames.dispose()
  })

  it('returns BIF frames and avoids fallback decode when remotePreview is bif-only', async () => {
    const withBif = vi.fn(async () => twoFrames())
    const hitFrames = new PreviewFrames(
      'mpv.exe',
      { url: 'https://example.invalid/video.mkv', title: 'Remote', itemId: 'item-1', thumbnails: withBif },
      'bif-only',
    )
    expect(await hitFrames.get(5)).toBe('data:image/jpeg;base64,/9gC')
    expect(withBif).toHaveBeenCalledTimes(1)
    expect(execFileMock).not.toHaveBeenCalled()
    hitFrames.dispose()

    const noBif = vi.fn(async () => undefined)
    const missFrames = new PreviewFrames(
      'mpv.exe',
      { url: 'https://example.invalid/video.mkv', title: 'Remote', itemId: 'item-2', thumbnails: noBif },
      'bif-only',
    )
    expect(await missFrames.get(5)).toBe('')
    expect(noBif).toHaveBeenCalledTimes(1)
    expect(execFileMock).not.toHaveBeenCalled()
    missFrames.dispose()
  })

  it('skips remote fallback decode when allowRemoteDecode is false', async () => {
    const noBif = vi.fn(async () => undefined)
    const frames = new PreviewFrames(
      'mpv.exe',
      { url: 'https://example.invalid/video.mkv', title: 'Remote', itemId: 'item-3', thumbnails: noBif },
      'auto',
    )
    expect(await frames.get(5, false)).toBe('')
    expect(noBif).toHaveBeenCalledTimes(1)
    expect(execFileMock).not.toHaveBeenCalled()
    expect(spawnMock).not.toHaveBeenCalled()
    frames.dispose()
  })

  it('falls back to single-shot decode without delay when persistent local worker fails', async () => {
    spawnMock.mockImplementation(() => {
      throw new Error('spawn failed')
    })
    execFileMock.mockImplementation((_exe, _args, _opts, cb) => {
      cb(null, Buffer.from('ffd801', 'hex'))
      return { stdin: { on: vi.fn(), end: vi.fn() } }
    })
    const frames = new PreviewFrames('mpv.exe', { url: 'D:\\Videos\\movie.mkv', title: 'Local' })
    const start = Date.now()
    const result = await frames.get(12)
    expect(result).toBe('data:image/jpeg;base64,/9gB')
    expect(Date.now() - start).toBeLessThan(80)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    frames.dispose()
  })

  it('never spawns a persistent worker for remote sources', async () => {
    const noBif = vi.fn(async () => undefined)
    const frames = new PreviewFrames(
      'mpv.exe',
      { url: 'https://example.invalid/video.mkv', title: 'Remote', itemId: 'item-4', thumbnails: noBif },
      'bif-only',
    )
    frames.warm(3600)
    expect(await frames.get(5)).toBe('')
    expect(spawnMock).not.toHaveBeenCalled()
    expect(execFileMock).not.toHaveBeenCalled()
    frames.dispose()
  })

  it('generates binary-subdivision coarse-to-fine pre-warm timestamps within bounds', () => {
    expect(coarseToFineSamples(0)).toEqual([])
    expect(coarseToFineSamples(3.5)).toEqual([])
    const samples = coarseToFineSamples(100, 7)
    expect(samples).toEqual([50, 25, 75, 12, 37, 62, 87])
    const movie = coarseToFineSamples(7200, 48)
    expect(movie).toHaveLength(48)
    expect(new Set(movie).size).toBe(48)
    expect(movie.every((s) => s >= 0 && s < 7200)).toBe(true)
  })

  it('coalesces concurrent local hover requests so latest-wins supersedes stale queued frames', async () => {
    spawnMock.mockImplementation(() => {
      throw new Error('spawn failed')
    })
    execFileMock.mockImplementation((_exe, args, _opts, cb) => {
      const startArg = args.find((a: string) => a.startsWith('--start=')) ?? '--start=0'
      const sec = Number(startArg.slice('--start='.length))
      const timer = setTimeout(() => cb(null, Buffer.from([0xff, 0xd8, sec & 0xff])), 25)
      return {
        stdin: { on: vi.fn(), end: vi.fn() },
        once: vi.fn(),
        kill: () => clearTimeout(timer),
      }
    })
    const frames = new PreviewFrames('mpv.exe', { url: 'D:\\Videos\\local.mkv', title: 'Local' })
    const p1 = frames.get(10)
    const p2 = frames.get(20)
    const p3 = frames.get(30)
    expect(await p1).toBe('')
    expect(await p2).toBe('')
    expect(await p3).toBe('data:image/jpeg;base64,/9ge')
    frames.dispose()
  })
})
