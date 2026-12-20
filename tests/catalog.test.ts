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
  it('uses separate hero and card image sizes', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response('image', { headers: { 'Content-Type': 'image/jpeg' } })),
      )
    vi.stubGlobal('fetch', fetch)
    await client.image('a', 'Backdrop', 'card')
    await client.image('a', 'Backdrop', 'hero')
    expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('MaxWidth'))).toEqual([
      '560',
      '1920',
    ])
  })
})
describe('windowed wall', () => {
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
