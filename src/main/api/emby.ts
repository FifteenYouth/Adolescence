import { z } from 'zod'
import { chapters, type Chapter } from '../player/segments'
import { setTimeout as delay } from 'node:timers/promises'
import type {
  Browse,
  Endpoint,
  ItemType,
  Login,
  MediaDetail,
  MediaInfo,
  StreamOption,
  Movie,
  Season,
  MetadataUpdate,
  Identification,
  RemoteImage,
} from '../../shared/types'
import type { Server } from '../storage'
import { pageSize } from '../../shared/types'
import { orderedEpisodes, type MediaSource, type QueueEntry, type LoadOptions } from '../player/queue'
import { id, mediaURL, normalize, seconds, ticks, UserError } from '../utils'

const mediaStreamSchema = z.object({
  Type: z.string(),
  BitRate: z.number().nullish(),
  Bitrate: z.number().nullish(),
  Language: z.string().nullish(),
  IsExternal: z.boolean().optional(),
  Index: z.int().nonnegative(),
  Codec: z.string().nullish(),
  DeliveryUrl: z.string().nullish(),
  IsDefault: z.boolean().optional(),
  Width: z.number().nullish(),
  Height: z.number().nullish(),
  Channels: z.number().nullish(),
  DisplayTitle: z.string().nullish(),
  Title: z.string().nullish(),
  Profile: z.string().nullish(),
  VideoRange: z.string().nullish(),
  VideoRangeType: z.string().nullish(),
  IsForced: z.boolean().nullish(),
})

const fileFields = {
  Path: z.string().nullish(),
  Container: z.string().nullish(),
  Size: z.number().nullish(),
  Bitrate: z.number().nullish(),
}
const mediaSourceSchema = z.object({
  ...fileFields,
  Id: id,
  DefaultAudioStreamIndex: z.int().nullish(),
  DefaultSubtitleStreamIndex: z.int().nullish(),
  MediaStreams: z.array(mediaStreamSchema).nullish(),
  ProviderIds: z.record(z.string(), z.string()).nullish(),
})

const item = z.object({
  ...fileFields,
  DateCreated: z.string().nullish(),
  Id: id,
  Name: z.string(),
  Type: z.string().optional(),
  SeriesId: id.optional(),
  SeriesName: z.string().nullish(),
  ParentIndexNumber: z.number().nullish(),
  IndexNumber: z.number().nullish(),
  OriginalTitle: z.string().nullish(),
  ProductionYear: z.number().nullish(),
  CommunityRating: z.number().nullish(),
  Overview: z.string().nullish(),
  Genres: z.array(z.string()).nullish(),
  People: z
    .array(
      z.object({
        Id: z
          .union([id, z.int().nonnegative().transform(String)])
          .optional()
          .catch(undefined),
        PrimaryImageTag: z.string().nullish(),
        Name: z.string(),
        Role: z.string().nullish(),
        Type: z.string().nullish(),
      }),
    )
    .nullish(),
  RunTimeTicks: z.number().nullish(),
  UserData: z
    .object({
      PlaybackPositionTicks: z.number().optional(),
      Played: z.boolean().optional(),
      IsFavorite: z.boolean().optional(),
      UnplayedItemCount: z.number().optional(),
    })
    .nullish(),
  BackdropImageTags: z.array(z.string()).nullish(),
  ImageTags: z.object({ Primary: z.string().optional() }).nullish(),
  ProviderIds: z.record(z.string(), z.string()).nullish(),
  MediaSources: z.array(mediaSourceSchema).nullish(),
  MediaStreams: z.array(mediaStreamSchema).nullish(),
})

const page = z.object({ Items: z.array(item), TotalRecordCount: z.number().optional() })
const playback = z.object({
  PlaySessionId: z.string().optional(),
  MediaSources: z.array(mediaSourceSchema),
})

type Target = Endpoint & { token?: string }

export function headers(target: Target, deviceId: string) {
  const result: Record<string, string> = {
    'X-Emby-Authorization':
      'MediaBrowser Client="Adolescence", Device="Windows", DeviceId="' +
      deviceId +
      '", Version="0.1.0"',
    'User-Agent': target.userAgent || 'Adolescence/0.1.0',
  }
  if (target.referer) result.Referer = target.referer
  if (target.token) result['X-Emby-Token'] = target.token
  return result
}

class TemporaryFailure extends UserError {}

async function request(
  target: Target,
  device: string,
  path: string,
  body?: object,
  timeout = 12000,
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE',
  signal?: AbortSignal,
) {
  const h = headers(target, device)
  const verb = method ?? (body !== undefined ? 'POST' : 'GET')
  if (body !== undefined) h['Content-Type'] = 'application/json'
  const res = await fetch(normalize(target.url) + path, {
    method: verb,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
  }).catch(() => {
    throw new TemporaryFailure('无法连接服务器，请检查地址、网络和证书。')
  })
  if (!res.ok) {
    await res.body?.cancel()
    if (res.status === 401)
      throw new UserError(target.token ? '登录已失效，请重新添加此账号。' : '账号或密码不正确。')
    const message = '服务器请求失败（HTTP ' + res.status + '）。'
    if (res.status === 408 || res.status >= 500) throw new TemporaryFailure(message)
    throw new UserError(message)
  }
  return res
}

export async function probe(target: Endpoint, device: string, timeout = 12000) {
  const res = await request(target, device, '/System/Info/Public', undefined, timeout)
  return z.object({ ServerName: z.string().min(1) }).parse(await res.json()).ServerName
}

export async function authenticate(input: Login, device: string): Promise<Omit<Server, 'id'>> {
  const target = { url: normalize(input.url), userAgent: input.userAgent, referer: input.referer }
  const name = await probe(target, device)
  const res = await request(target, device, '/Users/AuthenticateByName', {
    Username: input.username,
    Pw: input.password,
  })
  const data = z
    .object({ AccessToken: z.string().min(1), User: z.object({ Id: id, Name: z.string() }) })
    .parse(await res.json())
  return {
    ...target,
    name,
    username: data.User.Name,
    token: data.AccessToken,
    userId: data.User.Id,
    allowBadCert: false,
  }
}

function normalizeType(value?: string): ItemType {
  if (value === 'Movie' || value === 'Series' || value === 'Episode' || value === 'Video') return value
  return 'Video'
}

export function formatEpisodeCode(season?: number, episode?: number) {
  if (episode === undefined) return ''
  const s = season !== undefined ? 'S' + String(season).padStart(2, '0') : ''
  return s + 'E' + String(episode).padStart(2, '0')
}

export function movie(it: z.infer<typeof item>): Movie {
  const type = normalizeType(it.Type)
  const image =
    type === 'Episode'
      ? it.ImageTags?.Primary
        ? 'Primary'
        : it.BackdropImageTags?.length
          ? 'Backdrop'
          : undefined
      : it.BackdropImageTags?.length
        ? 'Backdrop'
        : it.ImageTags?.Primary
          ? 'Primary'
          : undefined
  const title = type === 'Episode' ? it.Name : it.SeriesName ? it.SeriesName + ' · ' + it.Name : it.Name
  return {
    id: it.Id,
    title,
    type,
    seriesId: it.SeriesId,
    seriesName: it.SeriesName ?? undefined,
    seasonNumber: it.ParentIndexNumber ?? undefined,
    episodeNumber: it.IndexNumber ?? undefined,
    year: it.ProductionYear ?? undefined,
    rating: it.CommunityRating ?? undefined,
    duration: seconds(it.RunTimeTicks ?? 0),
    resume: seconds(it.UserData?.PlaybackPositionTicks),
    played: Boolean(it.UserData?.Played),
    favorite: Boolean(it.UserData?.IsFavorite),
    originalTitle: it.OriginalTitle ?? undefined,
    genres: it.Genres ?? [],
    unplayedCount: it.UserData?.UnplayedItemCount,
    overview: it.Overview ?? undefined,
    image,
    posterId: type === 'Episode' ? it.SeriesId : it.ImageTags?.Primary ? it.Id : undefined,
  }
}

type Stream = z.infer<typeof mediaStreamSchema>
const languages: Record<string, string> = {
  chi: '中文',
  zho: '中文',
  zh: '中文',
  chs: '简体中文',
  cht: '繁体中文',
  yue: '粤语',
  eng: '英语',
  en: '英语',
  jpn: '日语',
  ja: '日语',
  kor: '韩语',
  ko: '韩语',
  spa: '西班牙语',
  fre: '法语',
  fra: '法语',
  ger: '德语',
  deu: '德语',
  rus: '俄语',
}
function safeLabel(raw?: string | null) {
  const text = raw?.trim()
  return text && !/https?:|api_key|token=|[\\/]/i.test(text) ? text.slice(0, 128) : undefined
}
function streamLabel(stream: Stream) {
  const display = safeLabel(stream.DisplayTitle)
  const title = safeLabel(stream.Title)
  const lang = safeLabel(stream.Language)?.toLowerCase()
  const codec = safeLabel(stream.Codec)
    ?.toUpperCase()
    .replace(/^SUBRIP$/, 'SRT')
  const channels = stream.Channels
  const channelLabel =
    channels === 8
      ? '7.1'
      : channels === 6
        ? '5.1'
        : channels === 2
          ? '2.0'
          : channels
            ? channels + 'ch'
            : ''
  const spec = stream.Type === 'Audio' && codec === 'DTS' ? safeLabel(stream.Profile) || codec : codec
  const fallback = [
    lang && lang !== 'und' ? languages[lang] || lang.toUpperCase() : '',
    title,
    spec,
    channelLabel,
    stream.IsForced ? '强制' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return display || fallback || (stream.Type === 'Audio' ? '音轨 ' : '字幕 ') + stream.Index
}
function supportedSub(t: Stream) {
  return (
    t.Type === 'Subtitle' &&
    (!t.IsExternal || !!t.DeliveryUrl || /^(srt|subrip|ass|ssa|vtt|webvtt)$/i.test(t.Codec ?? ''))
  )
}
function choices(streams: Stream[]): StreamOption[] {
  const labels = streams.map(streamLabel)
  return streams.map((t, i) => ({
    index: t.Index,
    label:
      labels[i] + (labels.indexOf(labels[i]) !== labels.lastIndexOf(labels[i]) ? ' · #' + t.Index : ''),
    isDefault: !!t.IsDefault,
    external: !!t.IsExternal,
  }))
}

// Only expose file paths. Remote streams may contain credentials and signed query strings.
function filePath(raw?: string | null) {
  const path = raw?.trim()
  if (!path || !/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(path)) return undefined
  if (/[\r\n?]|:\/\/|api_key=|token=|^[\\/]{2}[^\\/]*@/i.test(path)) return undefined
  return path
}

function extractMediaInfo(
  source: z.infer<typeof mediaSourceSchema> | undefined,
  fallback?: z.infer<typeof item>,
): MediaInfo {
  const streams = source?.MediaStreams?.length ? source.MediaStreams : (fallback?.MediaStreams ?? [])
  const video = streams.find((s) => s.Type === 'Video')
  const audio = streams.find((s) => s.Type === 'Audio')
  const width = video?.Width ?? undefined
  const height = video?.Height ?? undefined
  let resolution: string | undefined
  if (width && height) {
    if (width >= 3600 || height >= 2000) resolution = '4K'
    else if (width >= 1800 || height >= 1000) resolution = '1080p'
    else if (width >= 1200 || height >= 700) resolution = '720p'
    else resolution = `${width}×${height}`
  }
  const audios = choices(streams.filter((t) => t.Type === 'Audio' && !t.IsExternal))
  const subtitles = choices(streams.filter(supportedSub))
  const range = video?.VideoRangeType || video?.VideoRange
  const videoLabel =
    safeLabel(video?.DisplayTitle) ||
    [resolution, range && range !== 'SDR' ? range : '', video?.Codec?.toUpperCase()]
      .filter(Boolean)
      .join(' ')
  const info: MediaInfo = {
    sourceId: source?.Id,
    path: filePath(source?.Path) ?? filePath(fallback?.Path),
    videoLabel,
    audio: audios,
    subtitles,
    defaultAudio:
      audios.find((t) => t.index === source?.DefaultAudioStreamIndex)?.index ??
      audios.find((t) => t.isDefault)?.index ??
      audios[0]?.index,
    defaultSubtitle:
      source?.DefaultSubtitleStreamIndex === -1
        ? -1
        : (subtitles.find((t) => t.index === source?.DefaultSubtitleStreamIndex)?.index ??
          subtitles.find((t) => t.isDefault)?.index ??
          -1),
    container: (source?.Container || fallback?.Container)?.toUpperCase() || undefined,
    videoCodec: video?.Codec?.toUpperCase() || undefined,
    resolution,
    audioCodec: audio?.Codec
      ? audio.Codec.toUpperCase() + (audio.Channels ? ` ${audio.Channels}ch` : '')
      : undefined,
    size: source?.Size ?? fallback?.Size ?? undefined,
    bitrate: source?.Bitrate ?? fallback?.Bitrate ?? undefined,
  }
  return info
}

export class Emby {
  constructor(
    private server: Server,
    private device: string,
  ) {}
  private async json(path: string, body?: object, timeout = 12000) {
    return (await request(this.server, this.device, path, body, timeout)).json()
  }
  async verifySession() {
    const user = await this.json('/Users/' + this.server.userId, undefined, 6500)
    if (user?.Id !== this.server.userId) throw new UserError('登录已失效，请重新登录此账号。')
  }
  async browse({
    library,
    search,
    offset,
    mode = 'home',
    sort,
    ascending,
    kind,
    watched,
    year,
  }: Browse) {
    const prefix = '/Users/' + this.server.userId
    const home = mode === 'home' && !search && !offset && !library
    const history = mode === 'history'
    const resumeParams = new URLSearchParams({
      Recursive: 'true',
      MediaTypes: 'Video',
      Limit: home ? '12' : String(pageSize),
      StartIndex: String(offset),
      Fields: 'Overview,ProductionYear,CommunityRating,OriginalTitle,Genres',
    })
    if (mode === 'resume') {
      const list = page.parse(await this.json(prefix + '/Items/Resume?' + resumeParams))
      return {
        views: [],
        items: list.Items.map(movie),
        resume: [],
        total: list.TotalRecordCount ?? list.Items.length,
      }
    }
    const params = new URLSearchParams({
      Recursive: 'true',
      IncludeItemTypes:
        kind ??
        (history
          ? 'Movie,Episode,Video'
          : mode === 'favorites'
            ? 'Movie,Series,Episode,Video'
            : 'Movie,Series,Video'),
      SortBy: sort ?? (history ? 'DatePlayed' : 'DateCreated'),
      SortOrder: ascending ? 'Ascending' : 'Descending',
      Limit: home || mode === 'shelf' ? '16' : String(pageSize),
      StartIndex: String(offset),
      EnableUserData: 'true',
      Fields: home
        ? 'Overview,ProductionYear,CommunityRating,OriginalTitle,Genres'
        : 'ProductionYear,CommunityRating',
    })
    if (mode === 'favorites') params.set('Filters', 'IsFavorite')
    if (history || watched !== undefined) params.set('IsPlayed', String(history || watched))
    if (year) params.set('Years', String(year))
    if (library) params.set('ParentId', library)
    if (search) params.set('SearchTerm', search)
    const [views, items, resume] = await Promise.all([
      home ? this.json(prefix + '/Views').then((v) => page.parse(v)) : { Items: [] },
      this.json(prefix + '/Items?' + params).then((v) => page.parse(v)),
      home
        ? this.json(prefix + '/Items/Resume?' + resumeParams).then((v) => page.parse(v))
        : { Items: [] },
    ])
    return {
      views: views.Items.map((v) => ({ id: v.Id, name: v.Name })),
      items: items.Items.map(movie),
      resume: resume.Items.map(movie),
      total: items.TotalRecordCount ?? items.Items.length,
    }
  }
  async detail(itemId: string): Promise<MediaDetail> {
    const prefix = '/Users/' + this.server.userId
    const raw = item.parse(
      await this.json(
        prefix +
          '/Items/' +
          itemId +
          '?Fields=Overview,People,Genres,MediaSources,MediaStreams,ProductionYear,CommunityRating,OriginalTitle,Path,DateCreated',
      ),
    )
    const base = movie(raw)
    let seasons: Season[] = []
    let nextEpisode: Movie | undefined
    if (base.type === 'Series') {
      const [seasonsRes, nextRes] = await Promise.all([
        this.json('/Shows/' + itemId + '/Seasons?UserId=' + this.server.userId + '&Fields=ItemCounts')
          .then((v) => page.parse(v).Items)
          .catch(() => []),
        this.json(
          '/Shows/NextUp?UserId=' +
            this.server.userId +
            '&SeriesId=' +
            itemId +
            '&Limit=1&Fields=Overview',
        )
          .then((v) => page.parse(v).Items)
          .catch(() => []),
      ])
      seasons = seasonsRes.map((s) => ({
        id: s.Id,
        name: s.Name,
        indexNumber: s.IndexNumber ?? 0,
        unplayedCount: s.UserData?.UnplayedItemCount ?? 0,
      }))
      if (nextRes[0]) nextEpisode = movie(nextRes[0])
    }
    return {
      ...base,
      originalTitle: raw.OriginalTitle ?? undefined,
      genres: raw.Genres ?? [],
      people: (raw.People ?? []).slice(0, 12).map((p) => ({
        id: p.Id,
        imageTag: p.PrimaryImageTag ?? undefined,
        name: p.Name,
        role: p.Role ?? undefined,
        type: p.Type ?? undefined,
      })),
      seasons,
      nextEpisode,
      dateCreated: raw.DateCreated ?? undefined,
      mediaInfo:
        base.type === 'Series'
          ? raw.Path
            ? { path: raw.Path, audio: [], subtitles: [] }
            : undefined
          : extractMediaInfo(raw.MediaSources?.[0], raw),
      otherVersions: base.type === 'Series' ? undefined : raw.MediaSources?.slice(1).map((source) => extractMediaInfo(source)),
    }
  }
  async episodes(seriesId: string, seasonId: string): Promise<Movie[]> {
    const params = new URLSearchParams({
      SeasonId: seasonId,
      UserId: this.server.userId,
      Fields: 'Overview,MediaSources,UserData',
    })
    const res = page.parse(await this.json('/Shows/' + seriesId + '/Episodes?' + params))
    return res.Items.map(movie)
  }
  async setPlayed(itemId: string, played: boolean): Promise<{ played: boolean }> {
    const path = '/Users/' + this.server.userId + '/PlayedItems/' + itemId
    const res = await request(
      this.server,
      this.device,
      path,
      undefined,
      12000,
      played ? 'POST' : 'DELETE',
    )
    await res.body?.cancel()
    return { played }
  }
  async setFavorite(itemId: string, favorite: boolean) {
    const response = await request(
      this.server,
      this.device,
      '/Users/' + this.server.userId + '/FavoriteItems/' + itemId,
      undefined,
      12000,
      favorite ? 'POST' : 'DELETE',
    )
    await response.body?.cancel()
  }
  async updateMetadata(input: MetadataUpdate) {
    const path = '/Items/' + input.id
    const fetched = await this.json(
      '/Users/' + this.server.userId + path +
        '?Fields=ProviderIds,Overview,People,Genres,MediaSources,MediaStreams,ProductionYear,CommunityRating,OriginalTitle',
    )
    const current = z.record(z.string(), z.unknown()).parse(fetched)
    const providerIds = z.record(z.string(), z.string()).nullish().parse(current.ProviderIds) ?? {}
    const response = await request(this.server, this.device, path, {
      ...current,
      Name: input.name.trim(),
      OriginalTitle: input.originalTitle.trim() || null,
      Overview: input.overview.trim() || null,
      ProductionYear: input.productionYear,
      ProviderIds: providerIds,
    }, 12000, 'POST')
    await response.body?.cancel()
  }
  async identify(itemId: string, type: 'Movie' | 'Series', name: string, year?: number): Promise<Identification[]> {
    const raw = await this.json('/Items/RemoteSearch/' + type, {
      ItemId: itemId,
      SearchInfo: { Name: name.trim(), Year: year },
    })
    const remoteResult = z.object({
      Name: z.string(),
      ProductionYear: z.number().nullish(),
      SearchProviderName: z.string().nullish(),
      ProviderIds: z.record(z.string(), z.string()).nullish(),
    })
    const results = z.union([
      z.array(remoteResult),
      z.object({ Items: z.array(remoteResult) }),
    ]).parse(raw)
    const entries = Array.isArray(results) ? results : results.Items
    return entries.slice(0, 12).map((entry) => ({
      name: entry.Name,
      year: entry.ProductionYear ?? undefined,
      searchProviderName: entry.SearchProviderName ?? undefined,
      providerIds: entry.ProviderIds ?? {},
    }))
  }
  async applyIdentification(itemId: string, result: Identification) {
    await request(
      this.server,
      this.device,
      '/Items/RemoteSearch/Apply/' + itemId + '?ReplaceAllImages=false',
      {
        Name: result.name,
        ProductionYear: result.year,
        SearchProviderName: result.searchProviderName,
        ProviderIds: result.providerIds,
      },
    )
  }
  async searchImages(itemId: string, type: 'Primary' | 'Backdrop'): Promise<RemoteImage[]> {
    const raw = await this.json(
      '/Items/' + itemId + '/RemoteImages?Type=' + type + '&StartIndex=0&Limit=80&IncludeAllLanguages=true',
    )
    const schema = z.object({
      Url: z.string().url(),
      ProviderName: z.string().nullish(),
      ThumbnailUrl: z.string().url().nullish(),
      Width: z.number().nullish(),
      Height: z.number().nullish(),
      Language: z.string().nullish(),
      CommunityRating: z.number().nullish(),
      VoteCount: z.number().nullish(),
    })
    const result = z.object({ Images: z.array(schema).nullish() }).parse(raw)
    return (result.Images ?? []).map((image) => ({
      url: image.Url,
      thumbnailUrl: image.ThumbnailUrl ?? image.Url,
      providerName: image.ProviderName ?? 'Emby',
      width: image.Width ?? undefined,
      height: image.Height ?? undefined,
      language: image.Language ?? undefined,
      communityRating: image.CommunityRating ?? undefined,
      voteCount: image.VoteCount ?? undefined,
    }))
  }
  async applyRemoteImage(itemId: string, type: 'Primary' | 'Backdrop', image: RemoteImage) {
    const url = new URL(image.url)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UserError('图片地址无效。')
    const query = new URLSearchParams({ Type: type, ImageUrl: image.url, ProviderName: image.providerName })
    const response = await request(
      this.server,
      this.device,
      '/Items/' + itemId + '/RemoteImages/Download?' + query,
      type === 'Backdrop' ? { ImageIndex: 0 } : {},
      30000,
      'POST',
    )
    await response.body?.cancel()
  }
  async removeIdentification(itemId: string) {
    const raw = await this.json('/Users/' + this.server.userId + '/Items/' + itemId + '?Fields=ProviderIds')
    const providerIds = item.parse(raw).ProviderIds ?? {}
    const entries = Object.entries(providerIds)
    if (!entries.length) throw new UserError('此影片没有可移除的识别信息。')
    for (const [provider] of entries) {
      const response = await request(
        this.server,
        this.device,
        '/Items/' + itemId + '/ExternalId/' + encodeURIComponent(provider),
        undefined,
        12000,
        'POST',
      )
      await response.body?.cancel()
    }
  }
  async uploadImage(itemId: string, type: 'Primary' | 'Backdrop', bytes: Uint8Array, mime: string) {
    const response = await fetch(
      normalize(this.server.url) + '/Items/' + itemId + '/Images/' + type,
      {
        method: 'POST',
        headers: { ...headers(this.server, this.device), 'Content-Type': mime },
        body: bytes as unknown as BodyInit,
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      },
    ).catch(() => {
      throw new TemporaryFailure('无法连接服务器，请检查地址、网络和证书。')
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new UserError('上传图片失败（HTTP ' + response.status + '）。')
    }
    await response.body?.cancel()
  }
  async image(itemId: string, type: string, size?: 'card' | 'hero' | 'portrait') {
    const maxWidth =
      size === 'portrait'
        ? 192
        : size === 'card'
          ? 560
          : size === 'hero'
            ? 1920
            : type === 'Backdrop'
              ? 1280
              : 640
    const res = await request(
      this.server,
      this.device,
      '/Items/' + itemId + '/Images/' + type + `?MaxWidth=${maxWidth}&Quality=82&Format=jpg`,
    )
    const mime = res.headers.get('content-type')?.split(';')[0]
    if (!mime || !['image/jpeg', 'image/png', 'image/webp'].includes(mime) || !res.body) return ''
    const chunks: Uint8Array[] = []
    let length = 0
    for await (const part of res.body) {
      length += part.length
      if (length > 4_000_000) return ''
      chunks.push(part)
    }
    return 'data:' + mime + ';base64,' + Buffer.concat(chunks).toString('base64')
  }
  private async thumbnails(itemId: string, signal: AbortSignal) {
    const res = await request(
      this.server, this.device, '/Videos/' + itemId + '/index.bif?Width=320',
      undefined, 3500, 'GET', signal,
    )
    const limit = 32 * 1024 * 1024
    if (!res.body || Number(res.headers.get('content-length')) > limit) {
      await res.body?.cancel()
      return
    }
    const chunks: Uint8Array[] = []
    let bytes = 0
    for await (const chunk of res.body) {
      bytes += chunk.length
      if (bytes > limit) return
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  private async resolvePlayableItem(
    itemId: string,
  ): Promise<Movie & { chapters?: Chapter[]; streams?: Stream[] }> {
    const raw = await this.json(
      '/Users/' + this.server.userId + '/Items/' + itemId + '?Fields=Chapters,MediaStreams',
    )
    const parsed = item.parse(raw)
    const info = {
      ...movie(parsed),
      chapters: chapters(raw?.Chapters),
      streams: parsed.MediaStreams ?? parsed.MediaSources?.[0]?.MediaStreams ?? undefined,
    }
    if (info.type !== 'Series') return info
    const nextRes = await this.json(
      '/Shows/NextUp?UserId=' + this.server.userId + '&SeriesId=' + itemId + '&Limit=1',
    )
      .then((v) => page.parse(v).Items)
      .catch(() => [])
    if (nextRes[0]) return movie(nextRes[0])
    const seasons = await this.json('/Shows/' + itemId + '/Seasons?UserId=' + this.server.userId)
      .then((v) => page.parse(v).Items)
      .catch(() => [])
    if (!seasons[0]) throw new UserError('该剧集暂无可播放的分集。')
    const eps = await this.episodes(itemId, seasons[0].Id)
    if (!eps[0]) throw new UserError('该剧集暂无可播放的分集。')
    return eps[0]
  }
  private entry(info: Movie): QueueEntry {
    const code = formatEpisodeCode(info.seasonNumber, info.episodeNumber)
    return {
      key: info.id,
      itemId: info.id,
      label: [code, info.title].filter(Boolean).join(' · '),
      load: (options) => this.prepare(info.id, options),
    }
  }
  async queueEntry(itemId: string) {
    return this.entry(await this.resolvePlayableItem(itemId))
  }
  private async lineup(current: Movie) {
    const episodes: Movie[] = []
    const seriesId = current.seriesId!
    const params = new URLSearchParams({
      UserId: this.server.userId,
      Limit: '200',
      EnableImages: 'false',
      EnableUserData: 'false',
      IsMissing: 'false',
    })
    const seen = new Set<string>()
    while (true) {
      params.set('StartIndex', String(episodes.length))
      const list = page.parse(await this.json('/Shows/' + seriesId + '/Episodes?' + params))
      if (!list.Items.length || seen.has(list.Items[0].Id)) break
      seen.add(list.Items[0].Id)
      episodes.push(...list.Items.map(movie))
      if (episodes.length >= (list.TotalRecordCount ?? episodes.length)) break
    }
    return orderedEpisodes(episodes, current).map((ep) => this.entry(ep))
  }
  async prepare(itemId: string, options?: LoadOptions): Promise<MediaSource> {
    try {
      return await this.prepareOnce(itemId, options)
    } catch (error) {
      if (!(error instanceof TemporaryFailure) || options?.cancelled?.()) throw error
      await delay(750)
      if (options?.cancelled?.()) throw error
      return this.prepareOnce(itemId, options)
    }
  }
  private async prepareOnce(itemId: string, options?: LoadOptions): Promise<MediaSource> {
    const s = this.server
    const resolved = await this.resolvePlayableItem(itemId)
    const info = resolved.id === itemId ? resolved : await this.resolvePlayableItem(resolved.id)
    if (options?.cancelled?.()) throw new UserError('已取消播放。')
    const resume = options?.fromStart ? 0 : (options?.resume ?? info.resume)
    const data = playback.parse(
      await this.json(
        '/Items/' + info.id + '/PlaybackInfo?UserId=' + s.userId,
        {
          UserId: s.userId,
          IsPlayback: true,
          AudioStreamIndex: options?.audioIndex,
          SubtitleStreamIndex: options?.subtitleIndex,
          StartTimeTicks: ticks(resume),
          DeviceProfile: { Name: 'Adolescence', DirectPlayProfiles: [{ Type: 'Video' }] },
        },
        25_000,
      ),
    )
    const source = options?.sourceId
      ? data.MediaSources.find((m) => m.Id === options.sourceId)
      : data.MediaSources[0]
    if (!source) throw new UserError('服务器未提供可播放的媒体源。')
    const url = mediaURL(
      s.url,
      '/Videos/' + info.id + '/stream?static=true&MediaSourceId=' + source.Id,
      s.token,
    )
    const subtitles: NonNullable<MediaSource['subtitles']> = []
    const streams = source.MediaStreams?.length ? source.MediaStreams : (info.streams ?? [])
    const video = streams.find((stream) => stream.Type === 'Video')
    for (const t of streams) {
      if (!supportedSub(t) || !t.IsExternal) continue
      const ext = t.Codec?.toLowerCase()
        .replace(/^subrip$/, 'srt')
        .replace(/^webvtt$/, 'vtt')
      const path =
        t.DeliveryUrl ||
        '/Videos/' + info.id + '/' + source.Id + '/Subtitles/' + t.Index + '/Stream.' + ext
      try {
        const subUrl = mediaURL(s.url, path, s.token)
        const subtitle = {
          url: subUrl,
          language: t.Language ?? undefined,
          index: t.Index,
          title: safeLabel(t.DisplayTitle) || safeLabel(t.Title),
        }
        if (t.IsDefault) subtitles.unshift(subtitle)
        else subtitles.push(subtitle)
      } catch {
        /* Ignore subtitles outside the authenticated server. */
      }
    }
    function hint(type: 'Audio' | 'Subtitle', index?: number) {
      if (index === undefined) return
      const tracks = streams.filter((t) => t.Type === type)
      const track = tracks.find((t) => t.Index === index)
      if (!track) throw new UserError('所选音轨或字幕已变化，请刷新详情后再试。')
      const ordinal = track.IsExternal
        ? subtitles.findIndex((s) => s.index === index)
        : tracks.filter((t) => !t.IsExternal).findIndex((t) => t.Index === index)
      if (ordinal < 0) throw new UserError('无法加载所选的外挂字幕。')
      return { index, ordinal, external: !!track.IsExternal }
    }
    const epCode = formatEpisodeCode(info.seasonNumber, info.episodeNumber)
    const displayTitle = info.type === 'Episode' && info.seriesName ? info.seriesName : info.title
    const subTitle =
      info.type === 'Episode' ? [epCode, info.title].filter(Boolean).join(' · ') : undefined
    const report = async (event: string, time: number, paused: boolean) => {
      const path = event === 'start' ? '' : event === 'stop' ? '/Stopped' : '/Progress'
      const response = await request(
        s,
        this.device,
        '/Sessions/Playing' + path,
        {
          ItemId: info.id,
          MediaSourceId: source.Id,
          PlaySessionId: data.PlaySessionId,
          PositionTicks: ticks(time),
          IsPaused: paused,
          PlayMethod: 'DirectPlay',
          EventName: event,
        },
        3500,
      )
      await response.body?.cancel()
    }
    return {
      sourceKind: 'emby',
      itemId: info.id,
      videoBitrate: video?.BitRate || video?.Bitrate || undefined,
      sourceBitrate: source.Bitrate || undefined,
      audioHint: hint('Audio', options?.audioIndex),
      subtitleHint: options?.subtitleIndex === -1 ? 'off' : hint('Subtitle', options?.subtitleIndex),
      chapters: info.chapters,
      thumbnails: source === data.MediaSources[0] ? (signal) => this.thumbnails(info.id, signal) : undefined,
      episode: info.type === 'Episode',
      entry: this.entry(info),
      lineup: info.type === 'Episode' && info.seriesId ? () => this.lineup(info) : undefined,
      sourceId: source.Id,
      variants: data.MediaSources.map((m, i) => {
        const spec = extractMediaInfo(m)
        const size = spec?.size ? (spec.size / 1073741824).toFixed(1) + ' GB' : ''
        return {
          id: m.Id,
          label: ['版本 ' + (i + 1), spec?.resolution, spec?.videoCodec, spec?.container, size]
            .filter(Boolean)
            .join(' · '),
        }
      }),
      url,
      subtitles,
      title: displayTitle,
      subTitle,
      resume,
      userAgent: s.userAgent,
      referer: s.referer,
      report,
    }
  }
}
