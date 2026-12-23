import { existsSync } from 'node:fs'
import { dirname, join, parse } from 'node:path'
import type { LocalScrapeStatus } from '../../shared/types'
import type { FolderRow, ItemRow, LocalLibraryDb } from './db'
import { writeNfoFileAtomic, type NfoData } from './nfo'
import type { TmdbClient, TmdbEpisodeMeta } from './tmdb'
import { UserError } from '../utils'
import { resolveAbsolutePath } from './volumes'

export function itemNfoPath(folder: FolderRow, item: ItemRow): string {
  const abs = resolveAbsolutePath(folder.last_mount_root, folder.rel_path, item.rel_path)
  if (item.item_type === 'Series') return join(abs, 'tvshow.nfo')
  const parsed = parse(abs)
  return join(parsed.dir, `${parsed.name}.nfo`)
}

export function itemSidecarImagePath(folder: FolderRow, item: ItemRow, kind: 'poster' | 'backdrop'): string {
  const abs = resolveAbsolutePath(folder.last_mount_root, folder.rel_path, item.rel_path)
  const dir = item.item_type === 'Series' ? abs : dirname(abs)
  return join(dir, kind === 'poster' ? 'poster.jpg' : 'fanart.jpg')
}

export class LocalScraper {
  private running = false
  private paused = false
  private cancelled = false
  private activeTitle: string | undefined
  private loopPromise: Promise<void> | null = null
  private localizedActive = false
  private activeItems = new Set<string>()

  constructor(
    private readonly db: LocalLibraryDb,
    private readonly imagesDir: string,
    private readonly getClient: () => TmdbClient | null,
    private readonly onStatus?: (status: LocalScrapeStatus) => void,
  ) {}

  status(): LocalScrapeStatus {
    const counts = this.db.scrapeStatusCounts()
    return {
      ...counts,
      paused: this.paused,
      active: this.running,
      activeTitle: this.activeTitle,
    }
  }

  private emit() {
    this.onStatus?.(this.status())
  }

  setPaused(paused: boolean) {
    this.paused = paused
    this.emit()
    if (!paused) this.ensureRunning()
  }

  cancel() {
    this.cancelled = true
    this.paused = false
    this.emit()
  }

  enqueueFolder(folderId?: string): number {
    if (this.localizedActive) throw new UserError('正在按语言刷新，请等待当前条目完成。')
    const count = this.db.enqueuePendingScrapeItems(folderId)
    this.emit()
    this.ensureRunning()
    return count
  }

  retryFailed(): number {
    if (this.localizedActive) throw new UserError('正在按语言刷新，请等待当前条目完成。')
    const count = this.db.retryFailedScrapeJobs()
    this.emit()
    this.ensureRunning()
    return count
  }

  ensureRunning() {
    if (this.running || this.paused) return
    this.cancelled = false
    this.running = true
    this.loopPromise = this.drain().finally(() => {
      this.running = false
      this.activeTitle = undefined
      this.loopPromise = null
      this.emit()
    })
  }

  async waitForIdle() {
    if (this.loopPromise) await this.loopPromise
  }

  private async drain() {
    const client = this.getClient()
    if (!client) return
    while (!this.cancelled && !this.paused) {
      const batch = this.db.claimQueuedScrapeJobs(3)
      if (batch.length === 0) break
      await Promise.all(
        batch.map(async (itemId) => {
          if (this.cancelled || this.paused) {
            this.db.setScrapeJobState(itemId, 'queued')
            return
          }
          await this.scrapeOne(client, itemId)
        }),
      )
      this.emit()
    }
  }

  async refreshLocalized(client: TmdbClient, itemId: string): Promise<void> {
    if (this.running || this.paused || this.activeItems.size > 0) throw new UserError('刮削任务运行中，请先停止或等待完成。')
    const item = this.db.getItemRow(itemId)
    if (!item?.tmdb_id || item.scrape_status !== 'matched' || !['Movie', 'Video', 'Series'].includes(item.item_type)) {
      throw new UserError('仅已有 TMDB 匹配的影片或剧集支持语言刷新；手工和 NFO 元数据不会被覆盖。')
    }
    this.running = true
    this.localizedActive = true
    this.cancelled = false
    this.activeTitle = item.title
    this.emit()
    const stillActive = () => {
      if (this.cancelled || this.paused) throw new UserError('已停止语言刷新，原有元数据未改变。')
    }
    try {
      // Fetch everything before mutating the database. An inaccessible season
      // must not produce a partly translated series marked as a success.
      if (item.item_type === 'Series') {
        const meta = await client.tvDetail(item.tmdb_id)
        stillActive()
        if (meta.tmdbId !== item.tmdb_id) throw new UserError('TMDB 识别号不一致，未修改元数据。')
        const episodes = this.db.listEpisodes(item.id)
        const wanted = episodes.filter((ep) => !['manual', 'local-only'].includes(ep.scrape_status))
        const seasons = new Map<number, Map<number, TmdbEpisodeMeta>>()
        for (const n of new Set(wanted.map((ep) => ep.season_number).filter((n): n is number => n !== null))) {
          const tracks = await client.seasonDetail(item.tmdb_id, n, meta.originalLanguage)
          stillActive()
          seasons.set(n, new Map(tracks.map((ep) => [ep.episodeNumber, ep])))
        }
        for (const ep of wanted) if (ep.season_number !== null && ep.episode_number !== null && !seasons.get(ep.season_number)?.has(ep.episode_number)) {
          throw new UserError('TMDB 未返回本地分集，未修改元数据；请检查分集编号。')
        }
        this.db.transaction(() => {
          const live = this.db.getItemRow(item.id)
          if (live?.tmdb_id !== item.tmdb_id || live?.scrape_status !== 'matched') throw new UserError('条目识别状态已改变，未刷新。')
          this.db.applyLocalizedText(item.id, meta)
          const localSeasons = new Set(this.db.listSeasons(item.id).map(s => s.indexNumber))
          for (const season of meta.seasons) if (localSeasons.has(season.seasonNumber)) this.db.upsertSeasonMeta(item.id, season.seasonNumber, season.name, season.overview)
          for (const ep of wanted) {
            const hit = ep.season_number !== null && ep.episode_number !== null && seasons.get(ep.season_number)?.get(ep.episode_number)
            if (hit) this.db.applyLocalizedText(ep.id, hit)
          }
        })
      } else {
        const meta = await client.movieDetail(item.tmdb_id)
        stillActive()
        const live = this.db.getItemRow(item.id)
        if (meta.tmdbId !== item.tmdb_id || live?.tmdb_id !== item.tmdb_id || live?.scrape_status !== 'matched') throw new UserError('条目识别状态已改变，未刷新。')
        this.db.applyLocalizedText(item.id, meta)
      }
    } finally {
      this.running = false
      this.localizedActive = false
      this.paused = false
      this.activeTitle = undefined
      this.emit()
    }
  }

  async scrapeOne(client: TmdbClient, itemId: string, forceTmdbId?: string, overwriteNfo = false): Promise<boolean> {
    if (this.localizedActive || this.activeItems.has(itemId)) return false
    const item = this.db.getItemRow(itemId)
    if (!item) {
      this.db.deleteScrapeJob(itemId)
      return false
    }
    const folder = this.db.getFolder(item.folder_id)
    if (!folder) {
      this.db.deleteScrapeJob(itemId)
      return false
    }
    if (!forceTmdbId && ['manual', 'local-only'].includes(item.scrape_status)) {
      this.db.deleteScrapeJob(itemId)
      return false
    }
    this.activeItems.add(itemId)
    this.activeTitle = item.title
    this.db.setScrapeJobState(itemId, 'running')
    this.emit()
    try {
      const canWriteSidecar = folder.write_nfo === 1 && folder.storage_kind !== 'cloud-mount' && folder.is_online === 1
      if (item.item_type === 'Series') {
        let tmdbId = forceTmdbId ?? item.tmdb_id ?? undefined
        if (!tmdbId) {
          const hits = await client.searchTv(item.title, item.year ?? undefined)
          tmdbId = hits[0]?.providerIds?.Tmdb
        }
        if (!tmdbId) throw new Error('未找到匹配的 TMDB 剧集')
        const meta = await client.tvDetail(tmdbId)
        let posterRel: string | undefined
        let backdropRel: string | undefined
        if (meta.posterPath) {
          const rel = `posters/${item.id}.jpg`
          if (await client.downloadImage(meta.posterPath, join(this.imagesDir, rel))) posterRel = rel
        }
        if (meta.backdropPath) {
          const rel = `backdrops/${item.id}.jpg`
          if (await client.downloadImage(meta.backdropPath, join(this.imagesDir, rel))) backdropRel = rel
        }
        this.db.applyScrapeMetadata(item.id, {
          title: meta.title,
          originalTitle: meta.originalTitle,
          overview: meta.overview,
          year: meta.year,
          rating: meta.rating,
          genres: meta.genres,
          tmdbId: meta.tmdbId,
          imdbId: meta.imdbId,
          posterPath: posterRel,
          backdropPath: backdropRel,
          scrapeStatus: 'matched',
        })
        if (meta.people.length) this.db.replacePeople(item.id, await this.cachePeoplePortraits(client, meta.people))
        for (const s of meta.seasons) {
          if (this.db.listSeasons(item.id).some(season => season.indexNumber === s.seasonNumber)) this.db.upsertSeasonMeta(item.id, s.seasonNumber, s.name, s.overview)
        }
        const eps = this.db.listEpisodes(item.id)
        const neededSeasons = new Set<number>(
          eps.map((e) => e.season_number).filter((n): n is number => typeof n === 'number'),
        )
        for (const sn of neededSeasons) {
          const seasonEps = await client.seasonDetail(meta.tmdbId, sn, meta.originalLanguage)
          const byNum = new Map(seasonEps.map((e) => [e.episodeNumber, e]))
          for (const ep of eps) {
            if (ep.season_number !== sn || ep.episode_number === null || ['manual', 'local-only'].includes(ep.scrape_status)) continue
            const hit = byNum.get(ep.episode_number)
            if (!hit) continue
            let epPoster: string | undefined
            if (hit.stillPath) {
              const rel = `posters/${ep.id}.jpg`
              if (await client.downloadImage(hit.stillPath, join(this.imagesDir, rel))) epPoster = rel
            }
            this.db.applyScrapeMetadata(ep.id, {
              title: hit.title,
              overview: hit.overview,
              durationSec: hit.runtimeSec,
              posterPath: epPoster,
              scrapeStatus: 'matched',
            })
          }
        }
        if (canWriteSidecar) {
          const nfo: NfoData = {
            kind: 'tvshow',
            title: meta.title,
            originalTitle: meta.originalTitle,
            plot: meta.overview,
            year: meta.year,
            rating: meta.rating,
            genres: meta.genres,
            tmdbId: meta.tmdbId,
            imdbId: meta.imdbId,
            actors: meta.people.map((p) => ({ name: p.name, role: p.role, type: p.type })),
          }
          try { writeNfoFileAtomic(itemNfoPath(folder, item), nfo, overwriteNfo) } catch {}
          if (meta.posterPath) {
            const target = itemSidecarImagePath(folder, item, 'poster')
            if (overwriteNfo || !existsSync(target)) {
              await client.downloadImage(meta.posterPath, target)
            }
          }
          if (meta.backdropPath) {
            const target = itemSidecarImagePath(folder, item, 'backdrop')
            if (overwriteNfo || !existsSync(target)) {
              await client.downloadImage(meta.backdropPath, target)
            }
          }
        }
      } else {
        let tmdbId = forceTmdbId ?? item.tmdb_id ?? undefined
        if (!tmdbId) {
          const hits = await client.searchMovies(item.title, item.year ?? undefined)
          tmdbId = hits[0]?.providerIds?.Tmdb
        }
        if (!tmdbId) throw new Error('未找到匹配的 TMDB 影片')
        const meta = await client.movieDetail(tmdbId)
        let posterRel: string | undefined
        let backdropRel: string | undefined
        if (meta.posterPath) {
          const rel = `posters/${item.id}.jpg`
          if (await client.downloadImage(meta.posterPath, join(this.imagesDir, rel))) posterRel = rel
        }
        if (meta.backdropPath) {
          const rel = `backdrops/${item.id}.jpg`
          if (await client.downloadImage(meta.backdropPath, join(this.imagesDir, rel))) backdropRel = rel
        }
        this.db.applyScrapeMetadata(item.id, {
          title: meta.title,
          originalTitle: meta.originalTitle,
          overview: meta.overview,
          year: meta.year,
          rating: meta.rating,
          genres: meta.genres,
          tmdbId: meta.tmdbId,
          imdbId: meta.imdbId,
          durationSec: meta.runtimeSec,
          posterPath: posterRel,
          backdropPath: backdropRel,
          scrapeStatus: 'matched',
        })
        if (meta.people.length) this.db.replacePeople(item.id, await this.cachePeoplePortraits(client, meta.people))
        if (canWriteSidecar) {
          const nfo: NfoData = {
            kind: 'movie',
            title: meta.title,
            originalTitle: meta.originalTitle,
            plot: meta.overview,
            year: meta.year,
            rating: meta.rating,
            genres: meta.genres,
            tmdbId: meta.tmdbId,
            imdbId: meta.imdbId,
            actors: meta.people.map((p) => ({ name: p.name, role: p.role, type: p.type })),
          }
          try { writeNfoFileAtomic(itemNfoPath(folder, item), nfo, overwriteNfo) } catch {}
          if (meta.posterPath) {
            const target = itemSidecarImagePath(folder, item, 'poster')
            if (overwriteNfo || !existsSync(target)) {
              await client.downloadImage(meta.posterPath, target)
            }
          }
          if (meta.backdropPath) {
            const target = itemSidecarImagePath(folder, item, 'backdrop')
            if (overwriteNfo || !existsSync(target)) {
              await client.downloadImage(meta.backdropPath, target)
            }
          }
        }
      }
      this.db.setScrapeJobState(itemId, 'done')
      return true
    } catch (e) {
      const msg = e instanceof Error ? e.message.replace(/api_key=[^&\s]+/gi, 'api_key=***') : '刮削失败'
      this.db.setScrapeJobState(itemId, 'failed', msg)
      return false
    } finally {
      this.activeItems.delete(itemId)
    }
  }

  private async cachePeoplePortraits(
    client: TmdbClient,
    people: { id: string; name: string; role?: string; type?: string; profilePath?: string }[],
  ) {
    const out = people.map((p) => ({ ...p }))
    const limit = Math.min(out.length, 24)
    for (let i = 0; i < limit; i++) {
      const p = out[i]
      if (!p.profilePath || !/^\/[A-Za-z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(p.profilePath)) continue
      const safeId = p.id.replace(/[^a-zA-Z0-9_-]/g, '_')
      const rel = `people/${safeId}.jpg`
      const dest = join(this.imagesDir, rel)
      if (existsSync(dest)) {
        p.profilePath = rel
        continue
      }
      if (await client.downloadImage(p.profilePath, dest, 'w185')) {
        p.profilePath = rel
      }
    }
    return out
  }
}
