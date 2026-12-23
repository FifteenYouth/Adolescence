import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Identification, RemoteImage } from '../../shared/types'
import { UserError } from '../utils'
import { defaultMetadataLanguages, fieldLanguage, originalRequestLocale, type MetadataLanguages, type MetadataKind } from '../../shared/metadataLanguages'

export type TmdbConfig = {
  apiKey: string
  baseUrl?: string
  imageBaseUrl?: string
  language?: string
  metadataLanguages?: MetadataLanguages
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
  titleLocale?: string
  overviewLocale?: string
  originalLanguage?: string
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
  titleLocale?: string
  overviewLocale?: string
  runtimeSec?: number
  stillPath?: string
}

export type TmdbTvMeta = {
  tmdbId: string
  imdbId?: string
  title: string
  originalTitle: string
  overview: string
  titleLocale?: string
  overviewLocale?: string
  originalLanguage?: string
  year?: number
  rating?: number
  genres: string[]
  posterPath?: string
  backdropPath?: string
  seasons: { seasonNumber: number; name: string; overview: string; posterPath?: string; titleLocale?: string; overviewLocale?: string }[]
  people: TmdbPerson[]
}

type TextData = { title?: string; name?: string; overview?: string }
type Translation = { iso_639_1?: string; iso_3166_1?: string; data?: TextData }
type Translatable = { original_language?: string; translations?: { translations?: Translation[] } }
type LocalizedText = { value: string; locale?: string }

function nonblank(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}
function translated(rows: Translation[], locale: string, field: keyof TextData): LocalizedText | undefined {
  // Never confuse similar variants such as zh-CN and zh-TW. A language-only
  // request may match a region; return that actual locale, not an invented one.
  const [language, country] = locale.split('-')
  const matches = rows.filter((row) => row.iso_639_1 === language && (!country || row.iso_3166_1 === country))
  const row = matches.find((row) => nonblank(row.data?.[field]))
  return row
    ? { value: nonblank(row.data?.[field]), locale: [row.iso_639_1, row.iso_3166_1].filter(Boolean).join('-') }
    : undefined
}
async function selectText(
  preferred: string,
  originalLanguage: string | undefined,
  field: keyof TextData,
  lookup: (locale: string) => Promise<TextData | undefined>,
  translations?: Translation[],
  originalTitle?: string,
): Promise<LocalizedText> {
  const original = originalRequestLocale(originalLanguage)
  if (preferred === 'original' && field !== 'overview' && nonblank(originalTitle)) {
    return { value: nonblank(originalTitle), locale: originalLanguage }
  }
  const candidates = [...new Set([preferred === 'original' ? original : preferred, 'en-US', original].filter((v): v is string => !!v))]
  for (const locale of candidates) {
    if (translations?.length) {
      const match = translated(translations, locale, field)
      if (match) return match
      // A known translation inventory lacks this value. The detail endpoint
      // may silently return another locale; do not misattribute that fallback.
      continue
    }
    const value = nonblank((await lookup(locale))?.[field])
    // Locale-specific details can implicitly fall back on TMDB's server.
    // No provenance asserted unless a translation row or original name proves it.
    if (value) return { value }
  }
  return { value: field === 'overview' ? '' : nonblank(originalTitle), ...(field !== 'overview' && nonblank(originalTitle) ? { locale: originalLanguage } : {}) }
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
  private readonly metadataLanguages: MetadataLanguages
  private readonly apiKey: string
  private readonly fetchFn: FetchLike

  constructor(config: TmdbConfig, fetchFn: FetchLike = globalThis.fetch) {
    this.apiKey = config.apiKey.trim()
    if (!this.apiKey) throw new UserError('尚未配置 TMDB API Key。')
    this.baseUrl = normalizeBase(config.baseUrl, 'https://api.themoviedb.org/3')
    this.imageBaseUrl = normalizeBase(config.imageBaseUrl, 'https://image.tmdb.org/t/p')
    this.language = (config.language || 'zh-CN').trim()
    this.metadataLanguages = config.metadataLanguages ?? defaultMetadataLanguages(this.language)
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

  private async detailWithTranslations<T>(path: string, append: string): Promise<T> {
    try {
      return await this.getJson<T>(path, { language: this.language, append_to_response: append + ',translations' })
    } catch (error) {
      // Older compatible proxies may reject the appended translations namespace.
      // Do not mask auth, rate-limit, network or server failures.
      if (!(error instanceof UserError) || !/HTTP (400|404)\b/.test(error.message)) throw error
      return this.getJson<T>(path, { language: this.language, append_to_response: append })
    }
  }

  private localeLookup<T>(path: string, primary: T) {
    const responses = new Map<string, Promise<T | undefined>>([[this.language, Promise.resolve(primary)]])
    return (locale: string) => {
      if (!responses.has(locale)) {
        responses.set(locale, this.getJson<T>(path, { language: locale }).catch((error: unknown) => {
          // Missing locale data may fall back. Connectivity/auth/rate-limit
          // failures are not missing translations: reject the refresh instead
          // of silently overwriting an existing requested-language field.
          if (error instanceof UserError && /HTTP 404\b/.test(error.message)) return undefined
          throw error
        }))
      }
      return responses.get(locale)!
    }
  }

  private async localizedFields(kind: MetadataKind, originalLanguage: string | undefined, nameField: 'title' | 'name', lookup: (locale: string) => Promise<TextData | undefined>, translations?: Translation[], originalTitle?: string) {
    const [title, overview] = await Promise.all([
      selectText(fieldLanguage(this.metadataLanguages, kind, 'title'), originalLanguage, nameField, lookup, translations, originalTitle),
      selectText(fieldLanguage(this.metadataLanguages, kind, 'overview'), originalLanguage, 'overview', lookup, translations),
    ])
    return { title: title.value, overview: overview.value, titleLocale: title.locale, overviewLocale: overview.locale }
  }

  async movieDetail(tmdbId: string): Promise<TmdbMovieMeta> {
    type Raw = Translatable & {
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
    const path = `/movie/${encodeURIComponent(tmdbId)}`
    const primary = await this.detailWithTranslations<Raw>(path, 'credits')
    const fields = await this.localizedFields('movie', primary.original_language, 'title', this.localeLookup(path, primary), primary.translations?.translations, primary.original_title)
    return {
      tmdbId: String(primary.id),
      imdbId: primary.imdb_id ?? undefined,
      ...fields,
      originalLanguage: primary.original_language,
      originalTitle: primary.original_title || '',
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
    type Raw = Translatable & {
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
    const path = `/tv/${encodeURIComponent(tmdbId)}`
    const primary = await this.detailWithTranslations<Raw>(path, 'credits,external_ids')
    const lookup = this.localeLookup(path, primary)
    const fields = await this.localizedFields('series', primary.original_language, 'name', lookup, primary.translations?.translations, primary.original_name)
    const seasons = await Promise.all((primary.seasons ?? []).map(async (season) => {
      const fields = await this.localizedFields('season', primary.original_language, 'name',
        async (locale) => (await lookup(locale))?.seasons?.find((s) => s.season_number === season.season_number))
      return { seasonNumber: season.season_number, name: fields.title, overview: fields.overview,
        titleLocale: fields.titleLocale, overviewLocale: fields.overviewLocale, posterPath: season.poster_path ?? undefined }
    }))
    return {
      tmdbId: String(primary.id),
      imdbId: primary.external_ids?.imdb_id ?? undefined,
      ...fields,
      originalLanguage: primary.original_language,
      originalTitle: primary.original_name || '',
      year: yearFromDate(primary.first_air_date),
      rating: primary.vote_average ? Math.round(primary.vote_average * 10) / 10 : undefined,
      genres: (primary.genres ?? []).map((g) => g.name).filter(Boolean),
      posterPath: primary.poster_path ?? undefined,
      backdropPath: primary.backdrop_path ?? undefined,
      seasons,
      people: mapCredits(primary.credits),
    }
  }

  async seasonDetail(tmdbId: string, seasonNumber: number, originalLanguage?: string): Promise<TmdbEpisodeMeta[]> {
    type Raw = {
      episodes?: { episode_number: number; name?: string; overview?: string; runtime?: number; still_path?: string | null }[]
    }
    const path = `/tv/${encodeURIComponent(tmdbId)}/season/${seasonNumber}`
    const primary = await this.getJson<Raw>(path, { language: this.language })
    const lookup = this.localeLookup(path, primary)
    return Promise.all((primary.episodes ?? []).map(async (ep) => ({
      seasonNumber,
      episodeNumber: ep.episode_number,
      ...(await this.localizedFields('episode', originalLanguage, 'name',
        async (locale) => (await lookup(locale))?.episodes?.find((e) => e.episode_number === ep.episode_number))),
      runtimeSec: ep.runtime ? ep.runtime * 60 : undefined,
      stillPath: ep.still_path ?? undefined,
    })))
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
