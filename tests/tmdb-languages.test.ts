import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PreferenceStore } from '../src/main/preferences'
import { TmdbClient } from '../src/main/local/tmdb'
import { defaultMetadataLanguages, fieldLanguage, normalizeMetadataLanguage } from '../src/shared/metadataLanguages'

const translation = (language: string, country: string, data: object) => ({ iso_639_1: language, iso_3166_1: country, data })
const movie = {
  id: 44, title: '搜索语言标题', overview: '搜索语言简介',
  original_title: '原題', original_language: 'ja',
  genres: [{ name: '検索ジャンル' }],
  translations: { translations: [
    translation('ja', 'JP', { title: '日本語題', overview: '日本語概要' }),
    translation('zh', 'TW', { title: '繁體標題', overview: '繁體簡介' }),
    translation('zh', 'CN', { title: '', overview: ' 简体简介 ' }),
    translation('en', 'US', { title: 'English title', overview: 'English plot' }),
  ] },
}

describe('field-level TMDB languages', () => {
  it('normalizes custom locale spelling and rejects malformed codes', () => {
    expect(normalizeMetadataLanguage(' NL-nl ')).toBe('nl-NL')
    expect(normalizeMetadataLanguage(' AR ')).toBe('ar')
    for (const bad of ['', 'zh_', 'english', 'zh-Hans-CN', 'en-US-x', 'en/US']) expect(normalizeMetadataLanguage(bad)).toBeUndefined()
  })
  it('migrates the legacy persisted locale to independent defaults, preserves overrides on reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'metadata-language-'))
    try {
      const file = join(dir, 'preferences.json')
      writeFileSync(file, JSON.stringify({ tmdbLanguage: 'ja-JP' }))
      const store = new PreferenceStore(file)
      expect(store.value.tmdbMetadataLanguages).toEqual(defaultMetadataLanguages('ja-JP'))
      store.patch({ tmdbMetadataLanguages: { title: 'original', overview: 'zh-CN', episode: { title: 'en-US' }, movie: { overview: ' NL-nl ' } } })
      store.patch({ tmdbLanguage: 'zh-TW' })
      const reopened = new PreferenceStore(file)
      expect(fieldLanguage(reopened.value.tmdbMetadataLanguages, 'episode', 'title')).toBe('en-US')
      expect(fieldLanguage(reopened.value.tmdbMetadataLanguages, 'episode', 'overview')).toBe('zh-CN')
      expect(fieldLanguage(reopened.value.tmdbMetadataLanguages, 'movie', 'title')).toBe('original')
      expect(fieldLanguage(reopened.value.tmdbMetadataLanguages, 'movie', 'overview')).toBe('nl-NL')
      expect(readFileSync(file, 'utf8')).not.toContain('apiKey')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('independently selects requested movie translation and explicit original title; locale gaps fall back honestly', async () => {
    const client = new TmdbClient({ apiKey: 'fixture', metadataLanguages: {
      title: 'zh-CN', overview: 'zh-TW', movie: { overview: 'zh-CN' },
    } }, async () => Response.json(movie))
    expect(await client.movieDetail('44')).toMatchObject({
      title: 'English title', titleLocale: 'en-US', overview: '简体简介', overviewLocale: 'zh-CN', originalTitle: '原題',
      genres: ['検索ジャンル'],
    })
    const original = new TmdbClient({ apiKey: 'fixture', metadataLanguages: { title: 'original', overview: 'ja-JP' } },
      async () => Response.json(movie))
    expect(await original.movieDetail('44')).toMatchObject({
      title: '原題', titleLocale: 'ja', overview: '日本語概要', overviewLocale: 'ja-JP',
    })
  })

  it('uses one request per locale across all seasons and another per locale per season episode list, preserves metadata and order by number', async () => {
    const calls = new Map<string, number>()
    const client = new TmdbClient({ apiKey: 'fixture', language: 'zh-CN', metadataLanguages: {
      title: 'ja-JP', overview: 'zh-CN', series: { title: 'original' }, season: { overview: 'en-US' }, episode: { title: 'en-US' },
    } }, async (url) => {
      const u = new URL(url)
      const l = u.searchParams.get('language')!
      const k = u.pathname + '|' + l
      calls.set(k, (calls.get(k) ?? 0) + 1)
      if (u.pathname.endsWith('/tv/10')) return Response.json({
        id: 10, name: l + ' series', original_name: '原題', original_language: 'ja', overview: l + ' story',
        seasons: [0,1,2].map((n) => ({ season_number: n, name: l + ' season ' + n, overview: l + ' season plot ' + n, poster_path: '/p.jpg' })),
      })
      if (u.pathname.endsWith('/season/2')) return Response.json({ episodes: (l === 'zh-CN' ? [2,1,3] : [3,1,2]).map((n) => ({
        episode_number: n, name: n === 3 ? '' : l + ' ep ' + n, overview: n === 3 ? '' : l + ' ep plot ' + n,
        still_path: '/s.jpg', runtime: 22,
      })) })
      return new Response('', { status: 404 })
    })
    const tv = await client.tvDetail('10')
    expect(tv).toMatchObject({ title: '原題', overview: 'zh-CN story', originalLanguage: 'ja' })
    expect(tv.seasons[2]).toMatchObject({ name: 'ja-JP season 2', overview: 'en-US season plot 2', posterPath: '/p.jpg' })
    const episodes = await client.seasonDetail('10',2,tv.originalLanguage)
    expect(episodes[0]).toMatchObject({ episodeNumber: 2, title: 'en-US ep 2', overview: 'zh-CN ep plot 2', runtimeSec: 1320, stillPath: '/s.jpg' })
    expect(episodes.find((x) => x.episodeNumber === 3)).toMatchObject({ title: '', overview: '' })
    expect(calls.size).toBe(6)
    expect([...calls.values()].every((n) => n === 1)).toBe(true)
    // Bulk detail values are not attributed to a locale that the API may have silently replaced.
    expect(episodes[0].titleLocale).toBeUndefined()
  })

  it('falls back for a genuine missing locale but rejects auth/network/exhausted rate-limit failures on per-season locale requests', async () => {
    const prefs = { title: 'ja-JP', overview: 'zh-CN' }
    const response = () => Response.json({ episodes: [{ episode_number: 1, name: '现有标题', overview: '中文剧情' }] })
    const makeClient = (fail: () => Response | never) => new TmdbClient({ apiKey: 'fixture', metadataLanguages: prefs }, async (url) => {
      const locale = new URL(url).searchParams.get('language')
      if (locale === 'ja-JP') return fail()
      return response()
    })
    expect((await makeClient(() => new Response('', { status: 404 })).seasonDetail('10', 1))[0].title).toBe('现有标题')
    await expect(makeClient(() => new Response('', { status: 401 })).seasonDetail('10', 1)).rejects.toThrow(/API Key/)
    await expect(makeClient(() => { throw new Error('private request details') }).seasonDetail('10', 1)).rejects.toThrow(/无法连接 TMDB/)
    let attempts = 0
    await expect(makeClient(() => {
      attempts++
      return new Response('', { status: 429, headers: { 'retry-after': '0.001' } })
    }).seasonDetail('10', 1)).rejects.toThrow(/HTTP 429/)
    expect(attempts).toBe(4)
  })

  it('keeps title/overview blank instead of inventing missing text; handles a proxy rejecting appended translations', async () => {
    let calls = 0
    const client = new TmdbClient({ apiKey: 'fixture' }, async (url) => {
      calls++
      if (new URL(url).searchParams.get('append_to_response')?.includes('translations')) return new Response('', { status: 400 })
      return Response.json({ id: 8, original_title: '', overview: '' })
    })
    expect(await client.movieDetail('8')).toMatchObject({ title: '', originalTitle: '', overview: '' })
    expect(calls).toBe(3)
  })
})
