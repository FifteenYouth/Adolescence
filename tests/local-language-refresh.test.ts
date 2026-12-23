import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, it, expect } from 'vitest'
import { LocalLibraryDb } from '../src/main/local/db'
import { LocalScraper } from '../src/main/local/scraper'
import { scanFolder } from '../src/main/local/scanner'
import { splitVolumePath } from '../src/main/local/volumes'
import type { TmdbClient } from '../src/main/local/tmdb'

describe('language-only local metadata refresh', () => {
  it('refreshes existing IDs and special seasons without artwork, protects NFO/manual fields, preserves text on rescan/reopen and cancels atomically', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ado-language-'))
    const media = join(root, 'media')
    const seriesPath = join(media, 'Drama (2024)')
    const specials = join(seriesPath, 'Season 00')
    const season = join(seriesPath, 'Season 01')
    const images = join(root, 'images')
    for (const d of [specials, season, images]) mkdirSync(d, { recursive: true })
    const files = [
      join(media, 'Movie (2024).mkv'),
      join(media, 'Protected (2024).mkv'),
      join(specials, 'Drama S00E01.mkv'),
      join(season, 'Drama S01E01.mkv'),
      join(season, 'Drama S01E02.mkv'),
      join(season, 'Drama S01E03.mkv'),
    ]
    files.forEach((f) => writeFileSync(f, 'video'))
    const protectedNfo = join(media, 'Protected (2024).nfo')
    writeFileSync(
      protectedNfo,
      '<movie><title>本地标题</title><plot>本地简介</plot><tmdbid>303</tmdbid><actor><name>本地演员</name></actor></movie>',
    )
    writeFileSync(
      join(season, 'Drama S01E03.nfo'),
      '<episodedetails><title>NFO分集</title><plot>NFO简介</plot></episodedetails>',
    )
    const path = join(root, 'library.db')
    let db = new LocalLibraryDb(path)
    try {
      const sp = splitVolumePath(media)
      db.upsertVolume({
        id: 'fixed:language',
        storageKind: 'fixed',
        volumeSerial: null,
        volumeGuid: null,
        label: 'Local',
        lastMountRoot: sp.root,
        isOnline: true,
      })
      const folder = db.addFolder({
        displayName: 'Media',
        volumeId: 'fixed:language',
        relPath: sp.relPath,
        contentKind: 'Mixed',
        storageKind: 'fixed',
      })
      await scanFolder(db, folder, { readNfo: true, imagesDir: images })
      const catalog = db.browse({
        library: '',
        search: '',
        offset: 0,
        ascending: true,
        mode: 'library',
      })
      const movie = catalog.items.find((i) => i.type === 'Movie' && i.title.includes('Movie'))!
      const protectedItem = catalog.items.find((i) => i.title === '本地标题')!
      const series = catalog.items.find((i) => i.type === 'Series')!
      const eps = db.listEpisodes(series.id)
      expect(eps.map((e) => [e.season_number, e.episode_number])).toEqual([
        [0, 1],
        [1, 1],
        [1, 2],
        [1, 3],
      ])
      const [special, ep, manualEp, nfoEp] = eps
      expect(nfoEp).toMatchObject({ scrape_status: 'local-only', title: 'NFO分集' })
      db.applyScrapeMetadata(movie.id, {
        title: '旧电影',
        overview: '保留简介',
        tmdbId: '101',
        originalTitle: 'Original',
        genres: ['旧类型'],
        posterPath: 'posters/movie.jpg',
        backdropPath: 'backdrops/movie.jpg',
        scrapeStatus: 'matched',
      })
      db.applyScrapeMetadata(series.id, {
        title: '旧剧名',
        overview: '旧剧简介',
        tmdbId: '202',
        scrapeStatus: 'matched',
      })
      db.applyScrapeMetadata(ep.id, {
        title: '旧分集',
        overview: '保留分集简介',
        scrapeStatus: 'matched',
      })
      db.applyScrapeMetadata(special.id, { title: '旧特别篇' })
      db.updateMetadata({
        id: manualEp.id,
        name: '人工分集',
        originalTitle: '',
        overview: '人工简介',
      })
      db.upsertSeasonMeta(series.id, 0, '旧特别季', '旧特别季简介')
      db.upsertSeasonMeta(series.id, 1, '旧季', '保留季简介')
      db.setFavorite(movie.id, true)
      db.updateProgress(movie.id, 42, 180)
      db.replacePeople(movie.id, [
        { id: 'tmdb_1', name: 'Old', role: 'Role', profilePath: 'people/actor.jpg' },
      ])
      db.updateFolder({ id: folder.id, writeNfo: true })
      const existingNfo = join(media, 'Movie (2024).nfo')
      writeFileSync(existingNfo, '<movie><title>旧 NFO</title></movie>')
      const oldNfo = readFileSync(existingNfo, 'utf8')
      const protection = readFileSync(protectedNfo, 'utf8')
      const requests: string[] = []
      let failSeason = false
      let waitSeason: (() => void) | undefined
      let pauseSeason: Promise<void> | undefined
      const fake = {
        movieDetail: async (id: string) => {
          requests.push(id)
          return {
            tmdbId: id,
            title: '新电影',
            overview: '',
            genres: ['新类型'],
            people: [{ id: 'tmdb_1', name: '新演员', role: '新角色', type: 'Actor' }],
            posterPath: '/new.jpg',
          }
        },
        tvDetail: async (id: string) => {
          requests.push(id)
          return {
            tmdbId: id,
            title: '新剧名',
            overview: '新剧简介',
            originalLanguage: 'ja',
            people: [],
            seasons: [
              { seasonNumber: 0, name: '新特别季', overview: '新特别季简介' },
              { seasonNumber: 1, name: '', overview: '' },
            ],
          }
        },
        seasonDetail: async (_id: string, number: number, originalLanguage?: string) => {
          requests.push('season' + number)
          expect(originalLanguage).toBe('ja')
          if (number === 1 && failSeason) throw Error('season unavailable')
          if (number === 1 && pauseSeason) await pauseSeason
          return number === 0
            ? [{ episodeNumber: 1, title: '新特别篇', overview: '新特别简介' }]
            : [{ episodeNumber: 1, title: '新分集', overview: '' }]
        },
      } as unknown as TmdbClient
      const scraper = new LocalScraper(db, images, () => fake)
      await scraper.refreshLocalized(fake, movie.id)
      await scraper.refreshLocalized(fake, series.id)
      expect(db.detail(movie.id)).toMatchObject({
        title: '新电影',
        overview: '保留简介',
        originalTitle: 'Original',
        favorite: true,
        resume: 42,
        people: [{ name: 'Old', role: 'Role' }],
        genres: ['旧类型'],
      })
      expect(db.getItemRow(movie.id)).toMatchObject({
        tmdb_id: '101',
        poster_path: 'posters/movie.jpg',
        backdrop_path: 'backdrops/movie.jpg',
      })
      expect(db.resolvePersonImage('tmdb_1')).toBe('people/actor.jpg')
      expect(db.detail(series.id).seasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ indexNumber: 0, name: '新特别季', overview: '新特别季简介' }),
          expect.objectContaining({ indexNumber: 1, name: '旧季', overview: '保留季简介' }),
        ]),
      )
      expect(db.getItemRow(ep.id)).toMatchObject({ title: '新分集', overview: '保留分集简介' })
      expect(db.getItemRow(manualEp.id)?.title).toBe('人工分集')
      expect(db.getItemRow(nfoEp.id)?.title).toBe('NFO分集')
      await expect(scraper.refreshLocalized(fake, protectedItem.id)).rejects.toThrow(/NFO/)
      expect(requests).toEqual(['101', '202', 'season0', 'season1'])
      // Failed or cancelled refresh does not apply changes already fetched.
      failSeason = true
      const before = db.detail(series.id)
      await expect(scraper.refreshLocalized(fake, series.id)).rejects.toThrow('season unavailable')
      expect(db.detail(series.id)).toEqual(before)
      failSeason = false
      pauseSeason = new Promise<void>((resolve) => {
        waitSeason = resolve
      })
      const pending = scraper.refreshLocalized(fake, series.id)
      while (requests.filter((r) => r === 'season1').length < 3)
        await new Promise((resolve) => setImmediate(resolve))
      await expect(scraper.refreshLocalized(fake, movie.id)).rejects.toThrow(/任务运行中/)
      scraper.cancel()
      waitSeason!()
      await expect(pending).rejects.toThrow(/停止/)
      expect(db.detail(series.id)).toEqual(before)
      // Modified video file timestamps should update physical descriptors only.
      files.forEach((f) => writeFileSync(f, 'changed video bytes'))
      await scanFolder(db, db.getFolder(folder.id)!, { readNfo: true, imagesDir: images })
      expect(readFileSync(existingNfo, 'utf8')).toBe(oldNfo)
      expect(readFileSync(protectedNfo, 'utf8')).toBe(protection)
      // An actual user-owned NFO may change independently of the media bytes.
      // Missing fields in the new NFO must not erase its previous useful fields.
      writeFileSync(protectedNfo, '<movie><title>更新的本地标题</title></movie>')
      await scanFolder(db, db.getFolder(folder.id)!, { readNfo: true, imagesDir: images })
      expect(db.detail(protectedItem.id)).toMatchObject({ title: '更新的本地标题', overview: '本地简介', people: [{ name: '本地演员' }] })
      expect(db.getItemRow(protectedItem.id)?.scrape_status).toBe('local-only')
      db.close()
      db = new LocalLibraryDb(path)
      expect(db.detail(movie.id)).toMatchObject({
        title: '新电影',
        overview: '保留简介',
        favorite: true,
        resume: 42,
      })
      expect(db.detail(protectedItem.id).title).toBe('更新的本地标题')
      expect(db.detail(ep.id).title).toBe('新分集')
      expect(db.getItemRow(special.id)).toMatchObject({ title: '新特别篇', scrape_status: 'matched' })
      expect(db.detail(manualEp.id).title).toBe('人工分集')
      expect(db.detail(nfoEp.id).title).toBe('NFO分集')
      expect(db.detail(series.id).seasons.find((s) => s.indexNumber === 0)?.overview).toBe(
        '新特别季简介',
      )
    } finally {
      db.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
})
