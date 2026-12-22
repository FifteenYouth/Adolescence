import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LocalLibraryDb } from '../src/main/local/db'
import { scanFolder } from '../src/main/local/scanner'
import { LocalScraper } from '../src/main/local/scraper'
import { TmdbClient } from '../src/main/local/tmdb'
import { splitVolumePath } from '../src/main/local/volumes'
import { LocalLibraryProvider } from '../src/main/providers/local'

describe('LocalScraper & cloud-mount NFO protection', () => {
  it('scrapes movie & series without writing media dir when write_nfo=0, writes when write_nfo=1', async () => {
    const root = mkdtempSync(join(tmpdir(), 'adol-scrape-'))
    const mediaDir = join(root, 'media')
    const showDir = join(mediaDir, 'TestShow (2024)', 'Season 01')
    const imagesDir = join(root, 'images')
    mkdirSync(showDir, { recursive: true })
    mkdirSync(imagesDir, { recursive: true })
    writeFileSync(join(mediaDir, 'Demo Movie (2024).mp4'), 'video')
    writeFileSync(join(showDir, 'TestShow S01E01.mp4'), 'ep')

    const db = new LocalLibraryDb(join(root, 'library.db'))
    try {
      const sp = splitVolumePath(mediaDir)
      db.upsertVolume({
        id: 'fixed:test',
        storageKind: 'fixed',
        volumeSerial: null,
        volumeGuid: null,
        label: 'Local',
        lastMountRoot: sp.root,
        isOnline: true,
      })
      const folder = db.addFolder({
        displayName: 'Media',
        volumeId: 'fixed:test',
        relPath: sp.relPath,
        contentKind: 'Mixed',
        storageKind: 'fixed',
      })
      await scanFolder(db, folder, { readNfo: true, imagesDir })

      const fakeFetch = async (url: string): Promise<Response> => {
        if (url.includes('/search/movie')) return Response.json({ results: [{ id: 101, title: '演示电影', release_date: '2024-01-01' }] })
        if (url.includes('/movie/101')) return Response.json({ id: 101, title: '演示电影', original_title: 'Demo Movie', overview: '电影简介', release_date: '2024-01-01', vote_average: 7.8, genres: [{ name: '剧情' }], poster_path: '/mp.jpg', backdrop_path: '/mb.jpg', credits: { cast: [{ id: 1, name: '演员甲', character: '主角' }] } })
        if (url.includes('/search/tv')) return Response.json({ results: [{ id: 202, name: '测试剧集', first_air_date: '2024-02-01' }] })
        if (url.includes('/tv/202/season/1')) return Response.json({ episodes: [{ episode_number: 1, name: '初遇', overview: '第一集简介', runtime: 45 }] })
        if (url.includes('/tv/202')) return Response.json({ id: 202, name: '测试剧集', original_name: 'TestShow', overview: '剧集简介', first_air_date: '2024-02-01', vote_average: 8.9, genres: [{ name: '悬疑' }], poster_path: '/sp.jpg', seasons: [{ season_number: 1, name: '第一季', overview: '季简介' }] })
        if (url.includes('.jpg')) return new Response(Buffer.from('IMG'), { status: 200 })
        return new Response('', { status: 404 })
      }
      const client = new TmdbClient({ apiKey: 'k', baseUrl: 'https://mock/3', imageBaseUrl: 'https://mock/img' }, fakeFetch)
      const scraper = new LocalScraper(db, imagesDir, () => client)

      scraper.enqueueFolder(folder.id)
      await scraper.waitForIdle()
      const status = scraper.status()
      expect(status.done).toBe(2)
      expect(status.failed).toBe(0)

      // Default write_nfo=0 MUST NOT create sidecar .nfo in user media directory.
      expect(existsSync(join(mediaDir, 'Demo Movie (2024).nfo'))).toBe(false)
      expect(existsSync(join(mediaDir, 'TestShow (2024)', 'tvshow.nfo'))).toBe(false)

      const cat = db.browse({ library: '', search: '', offset: 0, ascending: true, mode: 'library' })
      const movie = cat.items.find((i) => i.type === 'Movie')!
      const series = cat.items.find((i) => i.type === 'Series')!
      expect(movie.title).toBe('演示电影')
      expect(movie.image).toBe('Backdrop')
      expect(movie.posterId).toBe(movie.id)
      expect(series.title).toBe('测试剧集')
      const eps = db.listEpisodes(series.id)
      expect(eps[0].title).toBe('初遇')

      // Enabling write_nfo=1 writes atomic .nfo and posters into the media dir.
      db.updateFolder({ id: folder.id, writeNfo: true })
      await scraper.scrapeOne(client, movie.id, undefined, true)
      const nfoPath = join(mediaDir, 'Demo Movie (2024).nfo')
      expect(existsSync(nfoPath)).toBe(true)
      expect(readFileSync(nfoPath, 'utf8')).toContain('演示电影')
      expect(existsSync(join(mediaDir, 'poster.jpg'))).toBe(true)
    } finally {
      db.close()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('skips reading sidecar .nfo automatically on cloud-mount folders', async () => {
    const root = mkdtempSync(join(tmpdir(), 'adol-cloud-'))
    const mediaDir = join(root, 'cloud')
    mkdirSync(mediaDir, { recursive: true })
    writeFileSync(join(mediaDir, 'Film (2023).mp4'), 'v')
    writeFileSync(join(mediaDir, 'Film (2023).nfo'), '<movie><title>NFO_TITLE_SHOULD_NOT_LOAD</title></movie>')
    const db = new LocalLibraryDb(join(root, 'library.db'))
    try {
      const sp = splitVolumePath(mediaDir)
      db.upsertVolume({
        id: 'cloud:test',
        storageKind: 'cloud-mount',
        volumeSerial: null,
        volumeGuid: null,
        label: 'Cloud',
        lastMountRoot: sp.root,
        isOnline: true,
      })
      const folder = db.addFolder({
        displayName: 'Cloud',
        volumeId: 'cloud:test',
        relPath: sp.relPath,
        contentKind: 'Movie',
        storageKind: 'cloud-mount',
      })
      expect(folder.read_nfo).toBe(0)
      await scanFolder(db, folder)
      const cat = db.browse({ library: '', search: '', offset: 0, ascending: true, mode: 'library' })
      expect(cat.items[0].title).not.toBe('NFO_TITLE_SHOULD_NOT_LOAD')
    } finally {
      db.close()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('serves and lazily caches TMDB person portraits requested with type Primary or Person', async () => {
    const root = mkdtempSync(join(tmpdir(), 'adol-person-'))
    const fakeBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    let requestedUrl = ''
    const provider = new LocalLibraryProvider(root, () => true, {
      fetchFn: async (url: string) => {
        requestedUrl = url
        return new Response(fakeBytes, { status: 200 })
      },
    })
    try {
      provider.db.upsertVolume({ id: 'fixed:p', storageKind: 'fixed', volumeSerial: null, volumeGuid: null, label: 'P', lastMountRoot: 'C:\\', isOnline: true })
      const folder = provider.db.addFolder({ displayName: 'F', volumeId: 'fixed:p', relPath: 'Films', contentKind: 'Movie', storageKind: 'fixed' })
      const item = provider.db.upsertItem({ folderId: folder.id, itemType: 'Movie', volumeId: 'fixed:p', relPath: 'B.mkv', title: 'B', sortTitle: 'b' })
      provider.db.replacePeople(item.id, [{ id: 'tmdb_31070', name: '瑞安·奥尼尔', role: 'Barry Lyndon', type: 'Actor', profilePath: '/actor.jpg' }])

      const url1 = await provider.image('tmdb_31070', 'Primary')
      expect(url1.startsWith('data:image/jpeg;base64,')).toBe(true)
      expect(requestedUrl).toBe('https://image.tmdb.org/t/p/w185/actor.jpg')
      expect(existsSync(join(provider.imagesDir, 'people', 'tmdb_31070.jpg'))).toBe(true)
      expect(provider.db.resolvePersonImage('tmdb_31070')).toBe('people/tmdb_31070.jpg')

      // Second request serves from disk cache without re-fetching.
      requestedUrl = ''
      const url2 = await provider.image('tmdb_31070', 'Person')
      expect(url2).toBe(url1)
      expect(requestedUrl).toBe('')
    } finally {
      provider.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
})
