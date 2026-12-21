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
    ).toMatchObject({ type: 'Series', image: 'Backdrop', posterId: 's1', played: false, unplayedCount: 4 })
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
      posterId: 's1',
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
  it('edits metadata, identifies an item and removes its provider match', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ Id: 'item1', Name: '旧片名', Type: 'Movie', ProviderIds: { Imdb: 'tt1' }, People: [{ Name: '保留演职员' }], Genres: ['Drama'] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json([{ Name: '匹配影片', ProductionYear: 2006, SearchProviderName: 'TheMovieDb', ProviderIds: { Imdb: 'tt2' } }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ Id: 'item1', Name: '匹配影片', ProviderIds: { Imdb: 'tt2' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    const api = new Emby(
      { id: 'srv', name: 'Test', url: target.url, username: 'U', userId: 'u1', token: 'tok', userAgent: target.userAgent, referer: target.referer, allowBadCert: false },
      'dev',
    )
    await api.updateMetadata({ id: 'item1', name: '新片名', originalTitle: '', overview: '简介', productionYear: 2006 })
    expect(fetch.mock.calls[1][1].method).toBe('POST')
    expect(fetch.mock.calls[0][0]).toContain('/Users/u1/Items/item1?Fields=ProviderIds,Overview,People,Genres,MediaSources,MediaStreams,ProductionYear,CommunityRating,OriginalTitle')
    expect(JSON.parse(fetch.mock.calls[1][1].body as string)).toMatchObject({ Name: '新片名', Overview: '简介', ProviderIds: { Imdb: 'tt1' }, People: [{ Name: '保留演职员' }], Genres: ['Drama'] })
    const found = await api.identify('item1', 'Movie', '匹配影片', 2006)
    expect(found).toEqual([{ name: '匹配影片', year: 2006, searchProviderName: 'TheMovieDb', providerIds: { Imdb: 'tt2' } }])
    expect(fetch.mock.calls[2][0]).toContain('/Items/RemoteSearch/Movie')
    expect(JSON.parse(fetch.mock.calls[2][1].body as string)).toMatchObject({ ItemId: 'item1', SearchInfo: { Name: '匹配影片', Year: 2006 } })
    await api.applyIdentification('item1', found[0])
    expect(fetch.mock.calls[3][0]).toContain('/Items/RemoteSearch/Apply/item1')
    await api.removeIdentification('item1')
    expect(fetch.mock.calls[4][0]).toContain('/Users/u1/Items/item1?Fields=ProviderIds')
    expect(fetch.mock.calls[5][0]).toContain('/Items/item1/ExternalId/Imdb')
    expect(fetch.mock.calls[5][1].method).toBe('POST')
  })
  it.each(['Primary', 'Backdrop'] as const)('applies a remote %s with the original URL via POST', async (type) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ Images: [{ Url: 'https://images.example/poster.jpg', ThumbnailUrl: 'https://images.example/poster-small.jpg', ProviderName: 'TheMovieDb', Width: 1000, Height: 1500, Language: 'en', CommunityRating: 8.2, VoteCount: 12 }] }))
      .mockImplementationOnce((_url, init) => Promise.resolve(new Response(null, { status: init.method === 'POST' ? 204 : 404 })))
    vi.stubGlobal('fetch', fetch)
    const api = new Emby(
      { id: 'srv', name: 'Test', url: target.url, username: 'U', userId: 'u1', token: 'tok', userAgent: target.userAgent, referer: target.referer, allowBadCert: false },
      'dev',
    )
    const images = await api.searchImages('item1', type)
    expect(new URL(fetch.mock.calls[0][0] as string).pathname).toMatch(/\/Items\/item1\/RemoteImages$/)
    expect(new URL(fetch.mock.calls[0][0] as string).searchParams.get('Type')).toBe(type)
    expect(fetch.mock.calls[0][1].method).toBe('GET')
    expect(images[0]).toMatchObject({ url: 'https://images.example/poster.jpg', thumbnailUrl: 'https://images.example/poster-small.jpg', providerName: 'TheMovieDb', width: 1000, height: 1500 })
    await api.applyRemoteImage('item1', type, images[0])
    expect(fetch.mock.calls[1][1].method).toBe('POST')
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(type === 'Backdrop' ? { ImageIndex: 0 } : {})
    const applyUrl = new URL(fetch.mock.calls[1][0] as string)
    expect(applyUrl.pathname).toMatch(/\/Items\/item1\/RemoteImages\/Download$/)
    expect(applyUrl.searchParams.get('ImageUrl')).toBe('https://images.example/poster.jpg')
    expect(applyUrl.searchParams.get('ProviderName')).toBe('TheMovieDb')
    expect(applyUrl.searchParams.get('Type')).toBe(type)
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
