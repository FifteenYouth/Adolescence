import { beforeEach, describe, expect, it, vi } from 'vitest'

const { execFileMock } = vi.hoisted(() => ({ execFileMock: vi.fn() }))
vi.mock('node:child_process', () => ({ execFile: execFileMock }))

import { bifFrame, PreviewFrames } from '../src/main/player/preview'
import { chapters, timelineChapters } from '../src/main/player/segments'

beforeEach(() => {
  execFileMock.mockReset()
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
    frames.dispose()
  })
})
