import { describe, it, expect, vi, afterEach } from 'vitest'
import { endpoint, mediaURL, normalize, ticks, seconds } from '../src/main/utils'
import { Emby, headers, movie, authenticate } from '../src/main/api/emby'
import { Lines, encode, Progress } from '../src/main/player/protocol'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const target = {
  url: 'https://test.invalid/prefix/emby',
  userAgent: 'Client/9',
  referer: 'https://site.invalid/',
}
describe('Emby', () => {
  it('retains reverse proxy path exactly once', () => {
    const root = normalize(target.url + '///')
    for (const path of ['/Videos/1', '/prefix/emby/Videos/1', root + '/Videos/1'])
      expect(mediaURL(root, path, 'a+b')).toBe(root + '/Videos/1?api_key=a%2Bb')
  })
  it('rejects unexpected origins, paths and header injection', () => {
    for (const path of ['https://other.invalid/a', '//other.invalid', '../videos', '%2e%2e/videos'])
      expect(() => mediaURL(target.url, path, 'secret')).toThrow()
    for (const url of ['file:///a', 'http://a:b@host', 'invalid', 'https://example.org/?q=a'])
      expect(() => normalize(url)).toThrow()
    expect(endpoint.safeParse({ ...target, userAgent: 'UA\nx:y' }).success).toBe(false)
  })
  it('propagates headers and device ID', () => {
    expect(headers({ ...target, token: 'token' }, 'device')).toMatchObject({
      'X-Emby-Authorization': expect.stringContaining('DeviceId="device"'),
      'User-Agent': 'Client/9',
      Referer: target.referer,
      'X-Emby-Token': 'token',
    })
  })
  it('keeps passwords out of stored records', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ServerName: 'server' }))
      .mockResolvedValueOnce(Response.json({ AccessToken: 'token', User: { Name: 'U', Id: 'a' } }))
    vi.stubGlobal('fetch', fetch)
    const server = await authenticate({ ...target, username: 'U', password: 'secret' }, 'device')
    expect(server).not.toHaveProperty('password')
    expect(server.token).toBe('token')
    expect(fetch.mock.calls[1][1].redirect).toBe('error')
  })
  it('converts item metadata and ticks', () => {
    expect(seconds(ticks(3900.125))).toBe(3900.125)
    expect(
      movie({
        Id: 'id',
        Name: 'title',
        RunTimeTicks: 40_000_000,
        UserData: { PlaybackPositionTicks: 10_000_000 },
      }),
    ).toMatchObject({ duration: 4, resume: 1, title: 'title', played: false })
  })
  it('maps Series and Episode metadata cleanly', () => {
    expect(
      movie({
        Id: 's1',
        Name: '苍穹观测窗',
        Type: 'Series',
        BackdropImageTags: ['b'],
        ImageTags: { Primary: 'p' },
        UserData: { Played: false, UnplayedItemCount: 4 },
      }),
    ).toMatchObject({ type: 'Series', image: 'Backdrop', played: false, unplayedCount: 4 })
    expect(
      movie({
        Id: 'e1',
        Name: '越过静海',
        Type: 'Episode',
        SeriesId: 's1',
        SeriesName: '苍穹观测窗',
        ParentIndexNumber: 2,
        IndexNumber: 4,
        BackdropImageTags: ['b'],
        ImageTags: { Primary: 'p' },
        UserData: { Played: true },
      }),
    ).toMatchObject({
      type: 'Episode',
      title: '越过静海',
      seriesId: 's1',
      seriesName: '苍穹观测窗',
      seasonNumber: 2,
      episodeNumber: 4,
      image: 'Primary',
      played: true,
    })
  })
  it('requests Movie,Series,Video on browse and calls PlayedItems with POST/DELETE', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ Items: [] }))
      .mockResolvedValueOnce(Response.json({ Items: [], TotalRecordCount: 0 }))
      .mockResolvedValueOnce(Response.json({ Items: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const api = new Emby(
      {
        id: 'srv',
        name: 'Test',
        url: target.url,
        username: 'U',
        userId: 'u1',
        token: 'tok',
        userAgent: target.userAgent,
        referer: target.referer,
        allowBadCert: false,
      },
      'dev',
    )
    await api.browse({ library: '', search: '', offset: 0 })
    const itemsUrl = new URL(fetch.mock.calls[1][0] as string)
    expect(itemsUrl.searchParams.get('IncludeItemTypes')).toBe('Movie,Series,Video')
    expect(await api.setPlayed('item1', true)).toEqual({ played: true })
    expect(fetch.mock.calls[3][0]).toBe(target.url + '/Users/u1/PlayedItems/item1')
    expect(fetch.mock.calls[3][1].method).toBe('POST')
    expect(await api.setPlayed('item1', false)).toEqual({ played: false })
    expect(fetch.mock.calls[4][0]).toBe(target.url + '/Users/u1/PlayedItems/item1')
    expect(fetch.mock.calls[4][1].method).toBe('DELETE')
  })
})
describe('mpv', () => {
  it('reads fragmented and concatenated JSON lines', () => {
    const lines = new Lines(),
      read = vi.fn()
    lines.read('{"event":"lo', read)
    lines.read('aded"}\n{"event":"seek"}\n', read)
    expect(read.mock.calls).toEqual([[{ event: 'loaded' }], [{ event: 'seek' }]])
    expect(JSON.parse(encode(['loadfile', 'a\nb']))).toEqual({ command: ['loadfile', 'a\nb'] })
  })
  it('reports in order, once per interval, and stops once', async () => {
    vi.useFakeTimers()
    const report = vi.fn(async () => {})
    const p = new Progress(report, () => ({ time: 5, status: 'paused' }))
    p.start()
    p.start()
    await vi.advanceTimersByTimeAsync(10000)
    p.update('pause')
    await p.stop()
    await p.stop()
    await vi.advanceTimersByTimeAsync(10000)
    expect(report.mock.calls).toEqual(['start', 'timeupdate', 'pause', 'stop'].map((e) => [e, 5, true]))
  })
})
