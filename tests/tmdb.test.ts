import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TmdbClient, TmdbSecretStore } from '../src/main/local/tmdb'

describe('TMDB client & secret store', () => {
  it('retries 429 responses and falls back to en-US for empty zh-CN overview', async () => {
    const calls: string[] = []
    let attempts = 0
    const fakeFetch = async (url: string): Promise<Response> => {
      calls.push(url)
      if (url.includes('/search/movie')) {
        attempts++
        if (attempts === 1) {
          return new Response('', { status: 429, headers: { 'retry-after': '0' } })
        }
        return Response.json({
          results: [{ id: 42, title: '星际穿越', release_date: '2014-11-05' }],
        })
      }
      if (url.includes('/movie/42') && url.includes('language=zh-CN')) {
        return Response.json({
          id: 42, title: '星际穿越', original_title: 'Interstellar', overview: '', release_date: '2014-11-05',
          vote_average: 8.6, genres: [{ name: '科幻' }], poster_path: '/p.jpg',
        })
      }
      if (url.includes('/movie/42') && url.includes('language=en-US')) {
        return Response.json({
          id: 42, title: 'Interstellar', overview: 'English fallback overview.',
        })
      }
      if (url.includes('/p.jpg')) {
        return new Response(Buffer.from('fake-jpeg-bytes'), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    }

    const client = new TmdbClient(
      { apiKey: 'secret-demo-key', baseUrl: 'https://mock.tmdb/3', imageBaseUrl: 'https://mock.img/t/p', language: 'zh-CN' },
      fakeFetch,
    )
    const hits = await client.searchMovies('Interstellar', 2014)
    expect(hits).toHaveLength(1)
    expect(hits[0].providerIds?.Tmdb).toBe('42')
    expect(attempts).toBe(2)

    const detail = await client.movieDetail('42')
    expect(detail.title).toBe('星际穿越')
    expect(detail.overview).toBe('English fallback overview.')
    expect(detail.genres).toEqual(['科幻'])

    const dir = mkdtempSync(join(tmpdir(), 'adol-tmdb-'))
    try {
      const dest = join(dir, 'poster.jpg')
      expect(await client.downloadImage('/p.jpg', dest)).toBe(true)
      expect(existsSync(dest)).toBe(true)
      expect(readFileSync(dest, 'utf8')).toBe('fake-jpeg-bytes')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('never leaks api_key in error messages and encrypts via cipher', async () => {
    const fakeFetch = async (): Promise<Response> => {
      throw new Error('network failed for https://mock.tmdb/3/configuration?api_key=MY_SECRET_KEY')
    }
    const client = new TmdbClient({ apiKey: 'MY_SECRET_KEY', baseUrl: 'https://mock.tmdb/3' }, fakeFetch)
    await expect(client.testConnection()).rejects.not.toThrow(/MY_SECRET_KEY/)

    const dir = mkdtempSync(join(tmpdir(), 'adol-secret-'))
    try {
      const file = join(dir, 'tmdb.bin')
      const store = new TmdbSecretStore(file, {
        isAvailable: () => true,
        encrypt: (plain) => Buffer.from('ENC:' + plain.split('').reverse().join(''), 'utf8'),
        decrypt: (buf) => buf.toString('utf8').replace(/^ENC:/, '').split('').reverse().join(''),
      })
      expect(store.hasKey()).toBe(false)
      store.saveKey('k_12345')
      expect(readFileSync(file, 'utf8')).not.toContain('k_12345')
      expect(store.getKey()).toBe('k_12345')
      store.clearKey()
      expect(store.hasKey()).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})