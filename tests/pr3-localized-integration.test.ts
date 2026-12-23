import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { LocalLibraryProvider } from '../src/main/providers/local'
import { PreferenceStore } from '../src/main/preferences'
import { scanFolder } from '../src/main/local/scanner'
import { splitVolumePath } from '../src/main/local/volumes'

describe('local metadata language integration via HTTP', () => {
  it('persists separate locale preferences, explicitly refreshes series and seasons/episodes without other metadata or image requests', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ado-language-http-'))
    const calls: string[] = []
    const server = createServer((req, res) => {
      const url = new URL(req.url!, 'http://127.0.0.1')
      const lang = url.searchParams.get('language')
      calls.push(url.pathname + '|' + lang)
      res.setHeader('Content-Type','application/json')
      if (url.pathname === '/3/tv/77') res.end(JSON.stringify({
        id: 77, name: lang === 'zh-CN' ? '中文剧名' : '日本語番組名',
        overview: lang === 'ja-JP' ? '日本語の紹介' : '中文介绍', original_name: '原題',
        original_language: 'ja', vote_average: 9, genres: [{ name: '新类型' }],
        poster_path: '/new.jpg',
        seasons: [0,1].map(n => ({ season_number: n, name: lang === 'zh-CN' ? '中文季名'+n : '日本語季名'+n,
          overview: lang === 'ja-JP' ? '日本語季概要'+n : '中文季简介'+n })),
      }))
      else if (/^\/3\/tv\/77\/season\/[01]$/.test(url.pathname)) res.end(JSON.stringify({
        episodes: [1,2].map(n => ({ episode_number: n, name: lang === 'ja-JP' ? '日本語分集'+n : '中文分集'+n,
          overview: lang === 'zh-CN' ? '中文剧情'+n : '日本語分集概要'+n, runtime: 95, still_path: '/new-still.jpg' })),
      }))
      else { res.statusCode = 404; res.end('{}') }
    })
    let provider: LocalLibraryProvider | undefined
    try {
      server.listen(0,'127.0.0.1')
      await once(server,'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw Error('Fixture server did not start')
      const prefs = new PreferenceStore(join(root,'preferences.json'))
      provider = new LocalLibraryProvider(join(root,'database'), () => true, {
        getPreferences: () => prefs.value,
        savePreferences: patch => prefs.patch(patch),
      })
      const media = join(root,'media')
      for (const season of [0,1]) {
        const dir = join(media,'Drama (2024)','Season 0'+season)
        mkdirSync(dir,{recursive:true})
        for (const ep of [1,2]) writeFileSync(join(dir,`Drama S0${season}E0${ep}.mkv`),'fixture')
      }
      const split = splitVolumePath(media)
      provider.db.upsertVolume({ id: 'fixed:local', storageKind: 'fixed', volumeSerial: null, volumeGuid: null, label: 'fixture', lastMountRoot: split.root, isOnline: true })
      const folder = provider.db.addFolder({ displayName: 'Fixture', volumeId: 'fixed:local', relPath: split.relPath, contentKind: 'Mixed', storageKind: 'fixed' })
      await scanFolder(provider.db,folder,{readNfo:true,imagesDir:provider.imagesDir})
      const series = provider.db.browse({library:'', search:'', offset:0, ascending:true,mode:'library'}).items.find(i=>i.type==='Series')!
      provider.db.applyScrapeMetadata(series.id,{tmdbId:'77',title:'旧剧名',overview:'旧介绍',originalTitle:'旧原題',genres:['旧类型'],posterPath:'posters/old.jpg',scrapeStatus:'matched'})
      provider.db.setFavorite(series.id,true)
      for (const ep of provider.db.listEpisodes(series.id)) provider.db.applyScrapeMetadata(ep.id,{title:'旧集名',overview:'旧剧情',durationSec:180,posterPath:'posters/old-ep.jpg',scrapeStatus:'matched'})
      provider.saveScrapeConfig({apiKey:'fixture-only',baseUrl:`http://127.0.0.1:${address.port}/3`, imageBaseUrl:`http://127.0.0.1:${address.port}/img`,metadataLanguages:{
        title:'zh-CN',overview:'ja-JP',episode:{title:'ja-JP',overview:'zh-CN'},
      }})
      expect(calls).toEqual([])
      await provider.refreshItem({id:series.id,mode:'language',replaceImages:false})
      const result = await provider.detail(series.id)
      expect(result).toMatchObject({title:'中文剧名',overview:'日本語の紹介',originalTitle:'旧原題',genres:['旧类型'],favorite:true,
        seasons:[expect.objectContaining({indexNumber:0,name:'中文季名0',overview:'日本語季概要0'}),expect.objectContaining({indexNumber:1,name:'中文季名1',overview:'日本語季概要1'})],
      })
      for (const ep of provider.db.listEpisodes(series.id)) {
        expect(await provider.detail(ep.id)).toMatchObject({title:'日本語分集'+ep.episode_number, overview:'中文剧情'+ep.episode_number})
        expect(ep).toMatchObject({duration_sec:180,poster_path:'posters/old-ep.jpg'})
      }
      expect(provider.db.getItemRow(series.id)).toMatchObject({tmdb_id:'77',poster_path:'posters/old.jpg'})
      expect(calls.sort()).toEqual([
        '/3/tv/77/season/0|ja-JP','/3/tv/77/season/0|zh-CN','/3/tv/77/season/1|ja-JP','/3/tv/77/season/1|zh-CN','/3/tv/77|ja-JP','/3/tv/77|zh-CN',
      ].sort())
    } finally {
      provider?.close()
      if (server.listening) {
        server.closeAllConnections()
        await new Promise<void>(resolve => server.close(()=>resolve()))
      }
      rmSync(root,{recursive:true,force:true})
    }
  })
})
