import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Identification, RemoteImage } from '../../shared/types'
import { UserError } from '../utils'

export type TmdbConfig = {
  apiKey: string
  baseUrl?: string
  imageBaseUrl?: string
  language?: string
}

export type TmdbPerson = {
  id: string
  name: string
  role: string
  type: string
  profilePath?: string
}

export type TmdbMovieMeta = {
  tmdbId: string
  imdbId?: string
  title: string
  originalTitle: string
  overview: string
  year?: number
  rating?: number
  genres: string[]
  posterPath?: string
  backdropPath?: string
  runtimeSec?: number
  people: TmdbPerson[]
}

export type TmdbEpisodeMeta = {
  seasonNumber: number
  episodeNumber: number
  title: string
  overview: string
  runtimeSec?: number
  stillPath?: string
}

export type TmdbTvMeta = {
  tmdbId: string
  imdbId?: string
  title: string
  originalTitle: string
  overview: string
  year?: number
  rating?: number
  genres: string[]
  posterPath?: string
  backdropPath?: string
  seasons: { seasonNumber: number; name: string; overview: string; posterPath?: string }[]
  people: TmdbPerson[]
}

export type SecretCipher = {
  isAvailable: () => boolean
  encrypt: (plain: string) => Buffer
  decrypt: (buf: Buffer) => string
}

export class TmdbSecretStore {
  constructor(
    private readonly filePath: string,
    private readonly cipher?: SecretCipher,
  ) {}

  hasKey(): boolean {
    return this.getKey().length > 0
  }

  getKey(): string {
    if (!existsSync(this.filePath)) return ''
    try {
      const raw = readFileSync(this.filePath)
      if (raw.length === 0) return ''
      if (this.cipher?.isAvailable()) {
        return this.cipher.decrypt(raw).trim()
      }
      // Fallback for headless tests without Electron safeStorage.
      const txt = raw.toString('utf8').trim()
      return txt.startsWith('plain:') ? txt.slice(6).trim() : ''
    } catch {
      return ''
    }
  }

  saveKey(apiKey: string) {
    const trimmed = apiKey.trim()
    if (!trimmed || /[\r\n\0]/.test(trimmed)) throw new UserError('无效的 TMDB API Key。')
    mkdirSync(dirname(this.filePath), { recursive: true })
    let payload: Buffer
    if (this.cipher?.isAvailable()) {
      payload = this.cipher.encrypt(trimmed)
    } else {
      payload = Buffer.from('plain:' + trimmed, 'utf8')
    }
    const tmp = `${this.filePath}.tmp`
    writeFileSync(tmp, payload)
    renameSync(tmp, this.filePath)
  }

  clearKey() {
    try {
      if (existsSync(this.filePath)) unlinkSync(this.filePath)
    } catch {
      /* Ignore missing file. */
    }
  }
}

function normalizeBase(url: string | undefined, fallback: string): string {
  const clean = (url || fallback).trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(clean)) throw new UserError('TMDB 服务地址必须以 http:// 或 https:// 开头。')
  return clean
}

function yearFromDate(dateStr?: string): number | undefined {
  if (!dateStr) return undefined
  const m = /^((?:19|20)\d{2})/.exec(dateStr)
  return m ? Number(m[1]) : undefined
}

function mapCredits(credits?: {
  cast?: { id: number; name?: string; character?: string; profile_path?: string | null }[]
  crew?: { id: number; name?: string; job?: string; profile_path?: string | null }[]
}): TmdbPerson[] {
  const out: TmdbPerson[] = []
  for (const c of (credits?.cast ?? []).slice(0, 20)) {
    if (!c.name) continue
    out.push({
      id: `tmdb_${c.id}`,
      name: c.name,
      role: c.character || '',
      type: 'Actor',
      profilePath: c.profile_path ?? undefined,
    })
  }
  for (const c of (credits?.crew ?? []).filter((x) => x.job === 'Director').slice(0, 4)) {
    if (!c.name) continue
    out.push({
      id: `tmdb_${c.id}`,
      name: c.name,
      role: '导演',
      type: 'Director',
      profilePath: c.profile_path ?? undefined,
    })
  }
  return out
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export class TmdbClient {
  private readonly baseUrl: string
  private readonly imageBaseUrl: string
  private readonly language: string
  private readonly apiKey: string
  private readonly fetchFn: FetchLike

  constructor(config: TmdbConfig, fetchFn: FetchLike = globalThis.fetch) {
    this.apiKey = config.apiKey.trim()
    if (!this.apiKey) throw new UserError('尚未配置 TMDB API Key。')
    this.baseUrl = normalizeBase(config.baseUrl, 'https://api.themoviedb.org/3')
    this.imageBaseUrl = normalizeBase(config.imageBaseUrl, 'https://image.tmdb.org/t/p')
    this.language = (config.language || 'zh-CN').trim()
    this.fetchFn = fetchFn
  }

  imageUrl(path: string, size = 'w500'): string {
    const rel = path.startsWith('/') ? path : '/' + path
    return `${this.imageBaseUrl}/${size}${rel}`
  }

  // Never include api_key in thrown error messages or logs.
  private async getJson<T>(path: string, params: Record<string, string | undefined> = {}, attempt = 0): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`)
    url.searchParams.set('api_key', this.apiKey)
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, v)
    }
    let res: Response
    try {
      res = await this.fetchFn(url.toString(), {
        headers: { Accept: 'application/json' },
      })
    } catch {
      throw new UserError('无法连接 TMDB 服务，请检查网络或反代地址。')
    }
    if (res.status === 429 && attempt < 3) {
      const retryHeader = Number(res.headers.get('retry-after'))
      const waitMs = Number.isFinite(retryHeader) && retryHeader > 0
        ? Math.min(retryHeader * 1000, 5000)
        : 350 * (attempt + 1)
      await delay(waitMs)
      return this.getJson<T>(path, params, attempt + 1)
    }
    if (res.status === 401) {
      throw new UserError('TMDB API Key 无效或已失效。')
    }
    if (!res.ok) {
      throw new UserError(`TMDB 请求失败（HTTP ${res.status}）。`)
    }
    return (await res.json()) as T
  }

  async testConnection(): Promise<boolean> {
    await this.getJson('/configuration')
    return true
  }

  async searchMovies(query: string, year?: number): Promise<Identification[]> {
    const res = await this.getJson<{
      results?: { id: number; title?: string; original_title?: string; release_date?: string }[]
    }>('/search/movie', {
      query,
      language: this.language,
      year: year ? String(year) : undefined,
      include_adult: 'false',
    })
    return (res.results ?? []).slice(0, 12).map((r) => ({
      name: r.title || r.original_title || query,
      year: yearFromDate(r.release_date),
      searchProviderName: 'TMDB',
      providerIds: { Tmdb: String(r.id) },
    }))
  }

  async searchTv(query: string, year?: number): Promise<Identification[]> {
    const res = await this.getJson<{
      results?: { id: number; name?: string; original_name?: string; first_air_date?: string }[]
    }>('/search/tv', {
      query,
      language: this.language,
      first_air_date_year: year ? String(year) : undefined,
      include_adult: 'false',
    })
    return (res.results ?? []).slice(0, 12).map((r) => ({
      name: r.name || r.original_name || query,
      year: yearFromDate(r.first_air_date),
      searchProviderName: 'TMDB',
      providerIds: { Tmdb: String(r.id) },
    }))
  }

  async movieDetail(tmdbId: string): Promise<TmdbMovieMeta> {
    type Raw = {
      id: number
      imdb_id?: string | null
      title?: string
      original_title?: string
      overview?: string
      release_date?: string
      vote_average?: number
      runtime?: number
      genres?: { name: string }[]
      poster_path?: string | null
      backdrop_path?: string | null
      credits?: { cast?: { id: number; name?: string; character?: string; profile_path?: string | null }[]; crew?: { id: number; name?: string; job?: string; profile_path?: string | null }[] }
    }
    const primary = await this.getJson<Raw>(`/movie/${encodeURIComponent(tmdbId)}`, {
      language: this.language,
      append_to_response: 'credits',
    })
    let overview = primary.overview?.trim() || ''
    let title = primary.title?.trim() || primary.original_title?.trim() || ''
    if ((!overview || !title) && this.language.toLowerCase() !== 'en-us') {
      const en = await this.getJson<Raw>(`/movie/${encodeURIComponent(tmdbId)}`, {
        language: 'en-US',
      }).catch(() => null)
      if (en) {
        if (!overview) overview = en.overview?.trim() || ''
        if (!title) title = en.title?.trim() || ''
      }
    }
    return {
      tmdbId: String(primary.id),
      imdbId: primary.imdb_id ?? undefined,
      title: title || '未命名影片',
      originalTitle: primary.original_title || '',
      overview,
      year: yearFromDate(primary.release_date),
      rating: primary.vote_average ? Math.round(primary.vote_average * 10) / 10 : undefined,
      genres: (primary.genres ?? []).map((g) => g.name).filter(Boolean),
      posterPath: primary.poster_path ?? undefined,
      backdropPath: primary.backdrop_path ?? undefined,
      runtimeSec: primary.runtime ? primary.runtime * 60 : undefined,
      people: mapCredits(primary.credits),
    }
  }

  async tvDetail(tmdbId: string): Promise<TmdbTvMeta> {
    type Raw = {
      id: number
      external_ids?: { imdb_id?: string | null }
      name?: string
      original_name?: string
      overview?: string
      first_air_date?: string
      vote_average?: number
      genres?: { name: string }[]
      poster_path?: string | null
      backdrop_path?: string | null
      seasons?: { season_number: number; name?: string; overview?: string; poster_path?: string | null }[]
      credits?: { cast?: { id: number; name?: string; character?: string; profile_path?: string | null }[]; crew?: { id: number; name?: string; job?: string; profile_path?: string | null }[] }
    }
    const primary = await this.getJson<Raw>(`/tv/${encodeURIComponent(tmdbId)}`, {
      language: this.language,
      append_to_response: 'credits,external_ids',
    })
    let overview = primary.overview?.trim() || ''
    let title = primary.name?.trim() || primary.original_name?.trim() || ''
    if ((!overview || !title) && this.language.toLowerCase() !== 'en-us') {
      const en = await this.getJson<Raw>(`/tv/${encodeURIComponent(tmdbId)}`, {
        language: 'en-US',
      }).catch(() => null)
      if (en) {
        if (!overview) overview = en.overview?.trim() || ''
        if (!title) title = en.name?.trim() || ''
      }
    }
    return {
      tmdbId: String(primary.id),
      imdbId: primary.external_ids?.imdb_id ?? undefined,
      title: title || '未命名剧集',
      originalTitle: primary.original_name || '',
      overview,
      year: yearFromDate(primary.first_air_date),
      rating: primary.vote_average ? Math.round(primary.vote_average * 10) / 10 : undefined,
      genres: (primary.genres ?? []).map((g) => g.name).filter(Boolean),
      posterPath: primary.poster_path ?? undefined,
      backdropPath: primary.backdrop_path ?? undefined,
      seasons: (primary.seasons ?? []).map((s) => ({
        seasonNumber: s.season_number,
        name: s.name || (s.season_number === 0 ? '特别篇' : `第 ${s.season_number} 季`),
        overview: s.overview || '',
        posterPath: s.poster_path ?? undefined,
      })),
      people: mapCredits(primary.credits),
    }
  }

  async seasonDetail(tmdbId: string, seasonNumber: number): Promise<TmdbEpisodeMeta[]> {
    type Raw = {
      episodes?: { episode_number: number; name?: string; overview?: string; runtime?: number; still_path?: string | null }[]
    }
    const data = await this.getJson<Raw>(`/tv/${encodeURIComponent(tmdbId)}/season/${seasonNumber}`, {
      language: this.language,
    })
    return (data.episodes ?? []).map((ep) => ({
      seasonNumber,
      episodeNumber: ep.episode_number,
      title: ep.name?.trim() || `第 ${ep.episode_number} 集`,
      overview: ep.overview?.trim() || '',
      runtimeSec: ep.runtime ? ep.runtime * 60 : undefined,
      stillPath: ep.still_path ?? undefined,
    }))
  }

  async images(kind: 'Movie' | 'Series', tmdbId: string, type: 'Primary' | 'Backdrop'): Promise<RemoteImage[]> {
    const path = `/${kind === 'Series' ? 'tv' : 'movie'}/${encodeURIComponent(tmdbId)}/images`
    const data = await this.getJson<{
      posters?: { file_path: string; width?: number; height?: number; iso_639_1?: string | null; vote_average?: number; vote_count?: number }[]
      backdrops?: { file_path: string; width?: number; height?: number; iso_639_1?: string | null; vote_average?: number; vote_count?: number }[]
    }>(path, { include_image_language: `${this.language.split('-')[0]},en,null` })
    const list = type === 'Primary' ? (data.posters ?? []) : (data.backdrops ?? [])
    return list.slice(0, 24).map((img) => ({
      url: this.imageUrl(img.file_path, type === 'Primary' ? 'w780' : 'w1280'),
      thumbnailUrl: this.imageUrl(img.file_path, type === 'Primary' ? 'w342' : 'w780'),
      providerName: 'TMDB',
      width: img.width,
      height: img.height,
      language: img.iso_639_1 ?? undefined,
      communityRating: img.vote_average,
      voteCount: img.vote_count,
    }))
  }

  async downloadImage(urlOrPath: string, destPath: string, size = 'w780'): Promise<boolean> {
    const fullUrl = /^https?:\/\//i.test(urlOrPath) ? urlOrPath : this.imageUrl(urlOrPath, size)
    try {
      const res = await this.fetchFn(fullUrl)
      if (!res.ok) return false
      const bytes = Buffer.from(await res.arrayBuffer())
      if (bytes.length === 0 || bytes.length > 16 * 1024 * 1024) return false
      mkdirSync(dirname(destPath), { recursive: true })
      const tmp = `${destPath}.tmp`
      writeFileSync(tmp, bytes)
      renameSync(tmp, destPath)
      return true
    } catch {
      return false
    }
  }
}
