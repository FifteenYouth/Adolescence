import { it, expect, describe, vi, afterEach } from 'vitest'
import { movie } from '../src/main/api/emby'
import { Lineup, orderedEpisodes, recoveryTarget } from '../src/main/player/queue'
import { Progress, seekMode } from '../src/main/player/protocol'
import { control } from '../src/main/utils'
import { initialTrack, matchTrack } from '../src/main/player/tracks'

const episode = (season: number, n: number, id = season + '-' + n) =>
  movie({
    Id: id,
    Name: 'episode',
    Type: 'Episode',
    ParentIndexNumber: season,
    IndexNumber: n,
    SeriesId: 'show',
  })
const entry = (key: string) => ({ key, label: key, load: async () => ({ url: key, title: key }) })
afterEach(() => vi.useRealTimers())
it('uses keyframes only for long scrubs away from either boundary', () => {
  expect(seekMode(5, 140, 200, true)).toBe('absolute+keyframes')
  expect(seekMode(140, 50, 200, true)).toBe('absolute+keyframes')
  expect(seekMode(140, 50, 200)).toBe('absolute+exact')
  expect(seekMode(5, 20, 200, true)).toBe('absolute+exact')
  expect(seekMode(90, 2, 200, true)).toBe('absolute+exact')
  expect(seekMode(5, 198, 200, true)).toBe('absolute+exact')
})
describe('track preferences', () => {
  it('maps Emby stream indices to mpv track IDs and distinguishes sidecar subtitles', () => {
    const tracks = [
      { type: 'audio' as const, id: 1, streamIndex: 6, selected: false },
      { type: 'audio' as const, id: 2, streamIndex: 3, selected: true },
      { type: 'sub' as const, id: 1, streamIndex: 7, selected: true },
      { type: 'sub' as const, id: 2, external: true, title: '外挂字幕 1 · 简中', selected: false },
    ]
    expect(initialTrack({ index: 3, ordinal: 0, external: false }, 'audio', tracks)?.id).toBe(2)
    expect(initialTrack({ index: 7, ordinal: 0, external: false }, 'sub', tracks)?.id).toBe(1)
    expect(initialTrack({ index: 8, ordinal: 0, external: true }, 'sub', tracks)?.id).toBe(2)
  })
  it('uses language and title when track IDs change', () => {
    const audio = { type: 'audio' as const, id: 1, lang: 'eng', title: 'Original', selected: true }
    const tracks = [
      { ...audio, lang: 'jpn' },
      { ...audio, id: 2, title: 'Commentary' },
      { ...audio, id: 3, lang: 'ENG' },
    ]
    expect(matchTrack(audio, tracks)?.id).toBe(3)
    expect(matchTrack(audio, [tracks[0]])).toBeUndefined()
  })
  it('never confuses audio and subtitles or falls back to another anonymous track', () => {
    const sub = { type: 'sub' as const, id: 3, codec: 'ASS', external: true, selected: true }
    expect(
      matchTrack(sub, [
        { ...sub, type: 'audio' },
        { ...sub, codec: 'SRT' },
      ]),
    ).toBeUndefined()
  })
})
describe('playback queue', () => {
  it('sorts regular episodes across seasons, isolates specials and removes duplicate IDs', () => {
    const list = [episode(2, 1), episode(0, 1), episode(1, 2), episode(1, 1), episode(2, 1)]
    expect(orderedEpisodes(list, episode(1, 1)).map((it) => it.id)).toEqual(['1-1', '1-2', '2-1'])
    expect(orderedEpisodes(list, episode(0, 1)).map((it) => it.id)).toEqual(['0-1'])
    expect(orderedEpisodes(list, episode(3, 1))).toEqual([episode(3, 1)])
  })
  it('retains user additions during async series discovery and preserves the current item on removal', () => {
    const line = new Lineup(entry('2'))
    line.append(entry('4'))
    line.populate(['1', '2', '3'].map(entry))
    expect(line.snapshot).toMatchObject({ queueIndex: 1, queueSize: 4 })
    expect(() => line.append(entry('3'))).toThrow()
    line.remove(0)
    line.remove(0)
    expect(line.current.key).toBe('2')
    expect(line.entries.map((e) => e.key)).toEqual(['2', '3', '4'])
  })
  it('allows one refresh and one alternate, never recursively retries a local file', () => {
    const source = {
      url: 'url',
      title: 'film',
      itemId: 'id',
      sourceId: 'one',
      variants: [
        { id: 'one', label: '1' },
        { id: 'two', label: '2' },
      ],
      entry: entry('id'),
    }
    expect(recoveryTarget(source, 0)).toEqual({ sourceId: 'one', alternate: false })
    expect(recoveryTarget(source, 1)).toEqual({ sourceId: 'two', alternate: true })
    expect(recoveryTarget(source, 2)).toBeUndefined()
    expect(recoveryTarget({ title: 'file', url: 'file' }, 0)).toBeUndefined()
  })
  it('rejects out-of-shape HUD requests', () => {
    for (const value of [-1, 2.4, '1', null])
      expect(control.safeParse({ action: 'jump', index: value }).success).toBe(false)
    expect(control.safeParse({ action: 'variant', index: 0 }).success).toBe(true)
  })
})
describe('ordered retry', () => {
  it('discards superseded seeks on shutdown and preserves the final position', async () => {
    const report = vi.fn(async (_event: string, _time: number) => {})
    let time = 0
    const progress = new Progress(report, () => ({ time, status: 'playing' }))
    progress.start()
    for (let i = 1; i <= 30; i++) {
      time = i
      progress.update('seek')
    }
    await progress.stop()
    expect(report.mock.calls.map(([name, pos]) => [name, pos])).toEqual([
      ['start', 0],
      ['seek', 30],
      ['stop', 30],
    ])
  })
  it('retries the captured position even when the player has advanced', async () => {
    vi.useFakeTimers()
    const calls: string[] = []
    let time = 12
    const progress = new Progress(
      async (e, t) => {
        calls.push(e + ' ' + t)
        if (calls.length === 1) throw Error()
      },
      () => ({ time, status: 'playing' }),
    )
    progress.start()
    await vi.advanceTimersByTimeAsync(1)
    time = 15
    progress.update('seek')
    await vi.advanceTimersByTimeAsync(500)
    await progress.stop()
    expect(calls).toEqual(['start 12', 'start 12', 'seek 15', 'stop 15'])
  })
  it('bounds stop retry and reports a final failure', async () => {
    vi.useFakeTimers()
    const sync = vi.fn()
    const report = vi.fn(async (e: string) => {
      if (e === 'stop') throw Error()
    })
    const progress = new Progress(report, () => ({ time: 3, status: 'playing' }), sync)
    progress.start()
    const closing = progress.stop()
    await vi.advanceTimersByTimeAsync(1000)
    await closing
    expect(report.mock.calls.map((args) => args[0])).toEqual(['start', 'stop', 'stop', 'stop'])
    expect(sync).toHaveBeenLastCalledWith(true)
  })
})
