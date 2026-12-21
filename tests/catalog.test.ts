import { afterEach, describe, expect, it, vi } from 'vitest'
import { Emby } from '../src/main/api/emby'
import { browse } from '../src/main/utils'
import { wallLayout } from '../src/renderer/src/wallLayout'
import { pageSize } from '../src/shared/types'

const client = new Emby(
  {
    id: 'test',
    name: 'test',
    url: 'https://test.invalid/emby',
    userId: 'u',
    username: 'Test',
    token: 'fixture',
    userAgent: '',
    referer: '',
    allowBadCert: false,
  },
  'device',
)
const base = { library: '', search: '', offset: 0 }
afterEach(() => vi.unstubAllGlobals())
describe('catalog', () => {
  it('requests file metadata and keeps each version tied to its own path and tracks', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({
      Id: 'film', Name: '影片', Type: 'Movie', DateCreated: '2026-12-21T03:08:00.0000000Z',
      Path: 'D:\\Films\\main.mkv',
      MediaStreams: [{ Type: 'Audio', Index: 1, Codec: 'aac' }],
      MediaSources: [
        { Id: 'main', Container: 'mkv', Size: 12345 },
        { Id: 'alt', Path: '/mnt/videos/alt.mp4', Container: 'mp4', Size: 6789 },
        { Id: 'net', Path: '\\\\nas\\videos\\film.mkv' },
        { Id: 'signed', Path: 'https://cdn.invalid/secret/file?api_key=secret' },
        { Id: 'relative', Path: '/Videos/01/stream?token=secret' },
      ],
    }))
    vi.stubGlobal('fetch', fetch)
    const detail = await client.detail('film')
    const fields = new URL(fetch.mock.calls[0][0]).searchParams.get('Fields')?.split(',')
    expect(fields).toEqual(expect.arrayContaining(['Path', 'DateCreated', 'MediaSources']))
    expect(detail.dateCreated).toBe('2026-12-21T03:08:00.0000000Z')
    expect(detail.mediaInfo).toMatchObject({ path: 'D:\\Films\\main.mkv', container: 'MKV', size: 12345 })
    expect(detail.otherVersions?.[0]).toMatchObject({
      path: '/mnt/videos/alt.mp4', container: 'MP4', size: 6789, audio: [],
    })
    expect(detail.otherVersions?.[1].path).toBe('\\\\nas\\videos\\film.mkv')
    expect(detail.otherVersions?.[2].path).toBeUndefined()
    expect(detail.otherVersions?.[3].path).toBeUndefined()
    expect(JSON.stringify(detail)).not.toContain('secret')
  })
  it('keeps episode file info without MediaSources and tolerates missing dates', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      Id: 'ep', Name: 'Episode', Type: 'Episode', Path: '/shows/01.mp4', Container: 'mp4', Size: 1000,
    })))
    const detail = await client.detail('ep')
    expect(detail.mediaInfo).toMatchObject({ path: '/shows/01.mp4', container: 'MP4', size: 1000 })
    expect(detail.dateCreated).toBeUndefined()
  })
  it('presents safe stream metadata and forwards the chosen tracks for direct play', async () => {
    const source = {
      Id: 'v',
      DefaultAudioStreamIndex: 4,
      DefaultSubtitleStreamIndex: -1,
      MediaStreams: [
        { Type: 'Video', Index: 0, DisplayTitle: '4K Dolby Vision HEVC' },
        { Type: 'Audio', Index: 1, Language: 'eng', Codec: 'aac', Channels: 2, IsDefault: true },
        { Type: 'Audio', Index: 4, Language: 'jpn', Codec: 'dts', Profile: 'DTS-HD MA', Channels: 8 },
        { Type: 'Subtitle', Index: 5, Language: 'eng', Codec: 'subrip' },
        {
          Type: 'Subtitle',
          Index: 7,
          Language: 'chi',
          Codec: 'ass',
          IsExternal: true,
          IsDefault: true,
          DeliveryUrl: '/Videos/a/v/Subtitles/7/Stream.ass',
          DisplayTitle: 'https://test.invalid/file?api_key=secret',
        },
      ],
    }
    const json = { Id: 'a', Name: 'Film', Type: 'Movie', MediaSources: [source] }
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json(json)))
    vi.stubGlobal('fetch', fetch)
    const detail = await client.detail('a')
    expect(detail.mediaInfo).toMatchObject({
      sourceId: 'v',
      videoLabel: '4K Dolby Vision HEVC',
      defaultAudio: 4,
      defaultSubtitle: -1,
    })
    expect(detail.mediaInfo?.audio[1].label).toBe('日语 DTS-HD MA 7.1')
    expect(JSON.stringify(detail)).not.toMatch(/secret|Stream.ass/)
    const loaded = await client.prepare('a', { sourceId: 'v', audioIndex: 4, subtitleIndex: 7 })
    expect(loaded.audioHint).toEqual({ index: 4, ordinal: 1, external: false })
    expect(loaded.subtitleHint).toEqual({ index: 7, ordinal: 0, external: true })
    expect(JSON.parse(fetch.mock.calls.at(-1)?.[1].body)).toMatchObject({
      AudioStreamIndex: 4,
      SubtitleStreamIndex: 7,
    })
    expect((await client.prepare('a', { subtitleIndex: -1 })).subtitleHint).toBe('off')
  })
  it('sends an isolated paged query with validated server-side filters', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ Items: [], TotalRecordCount: 5077 }))
    vi.stubGlobal('fetch', fetch)
    const request = browse.parse({
      ...base,
      library: '2',
      mode: 'library',
      search: '苍穹',
      kind: 'Series',
      year: 2024,
      watched: false,
      sort: 'CommunityRating',
      ascending: true,
      offset: pageSize * 4,
    })
    expect((await client.browse(request)).total).toBe(5077)
    expect(fetch).toHaveBeenCalledTimes(1)
    const url = new URL(fetch.mock.calls[0][0])
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      ParentId: '2',
      SearchTerm: '苍穹',
      IncludeItemTypes: 'Series',
      Years: '2024',
      IsPlayed: 'false',
      SortBy: 'CommunityRating',
      SortOrder: 'Ascending',
      StartIndex: String(pageSize * 4),
      Limit: String(pageSize),
    })
    expect(browse.safeParse({ ...base, year: 0 }).success).toBe(false)
    expect(browse.safeParse({ ...base, sort: 'unknown' }).success).toBe(false)
  })
  it('keeps favorites and played history separate and scoped to the authenticated user', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(
          Response.json({ Items: [{ Id: 'a', Name: 'Film', UserData: { IsFavorite: true } }] }),
        ),
      )
    vi.stubGlobal('fetch', fetch)
    expect((await client.browse({ ...base, mode: 'favorites' })).items[0].favorite).toBe(true)
    await client.browse({ ...base, mode: 'history' })
    await client.setFavorite('a', true)
    await client.setFavorite('a', false)
    const query = (i: number) => new URL(fetch.mock.calls[i][0]).searchParams
    expect(query(0).get('Filters')).toBe('IsFavorite')
    expect(query(1).get('IsPlayed')).toBe('true')
    expect(query(1).get('SortBy')).toBe('DatePlayed')
    expect(fetch.mock.calls.slice(2).map(([url, opts]) => [url, opts.method])).toEqual(
      ['POST', 'DELETE'].map((m) => ['https://test.invalid/emby/Users/u/FavoriteItems/a', m]),
    )
  })
  it('retains cast image references and tolerates missing and invalid person IDs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          Id: '9',
          Name: 'Film',
          Type: 'Movie',
          People: [
            { Id: '42', Name: 'A', Role: 'Lead', PrimaryImageTag: 'abc' },
            { Id: 88, Name: 'B', Type: 'Director' },
            { Name: 'C' },
            { Id: '../bad', Name: 'D' },
          ],
        }),
      ),
    )
    const { people } = await client.detail('9')
    expect(people.map((p) => p.id)).toEqual(['42', '88', undefined, undefined])
    expect(people[0]).toMatchObject({ name: 'A', role: 'Lead', imageTag: 'abc' })
  })
  it('uses separate hero, card and portrait image sizes', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response('image', { headers: { 'Content-Type': 'image/jpeg' } })),
      )
    vi.stubGlobal('fetch', fetch)
    await client.image('a', 'Backdrop', 'card')
    await client.image('a', 'Backdrop', 'hero')
    await client.image('42', 'Primary', 'portrait')
    expect(new URL(fetch.mock.calls[2][0]).pathname).toBe('/emby/Items/42/Images/Primary')
    expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('MaxWidth'))).toEqual([
      '560',
      '1920',
      '192',
    ])
  })
})
describe('windowed wall', () => {
  it('sizes poster rows for 2:3 covers and loads the final page', () => {
    const top = wallLayout(920, 675, 0, 2048, true)
    expect(top.columns).toBe(5)
    expect(top.stride).toBe(330)
    const end = wallLayout(920, 675, top.rows * top.stride - 675, 2048, true)
    expect(end.end).toBe(2048)
    expect(end.offsets).toContain(Math.floor(2047 / pageSize) * pageSize)
  })
  it('renders only nearby rows and covers every intersecting page', () => {
    const top = wallLayout(920, 675, 0, 12000)
    expect(top.columns).toBe(4)
    expect(top.start).toBe(0)
    const middle = wallLayout(920, 675, top.stride * 9, 12000)
    expect(middle.offsets).toEqual([0, pageSize])
    const end = wallLayout(920, 675, top.rows * top.stride - 675, 12000)
    expect(end.end).toBe(12000)
    expect(end.end - end.start).toBeLessThan(40)
    expect(end.offsets).toContain(Math.floor(11999 / pageSize) * pageSize)
  })
  it('handles tiny libraries and changed column counts', () => {
    expect(wallLayout(608, 650, 0, 0).offsets).toEqual([])
    expect(wallLayout(608, 650, 0, 1).end).toBe(1)
    expect(wallLayout(1450, 650, 0, 11).rows).toBe(2)
  })
})
