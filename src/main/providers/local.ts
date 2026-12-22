import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type {
  Browse,
  Catalog,
  Identification,
  LocalFolderAddInput,
  LocalFolderUpdateInput,
  LocalScanResult,
  LocalScrapeConfig,
  LocalScrapeConfigUpdate,
  LocalScrapeStatus,
  MediaDetail,
  MediaInfo,
  MetadataUpdate,
  Movie,
  RefreshItemInput,
  RemoteImage,
  Season,
  StreamSelection,
} from '../../shared/types'
import { LOCAL_SERVER_ID } from '../../shared/types'
import type { Preferences } from '../../shared/preferences'
import { LocalLibraryDb, type ItemRow } from '../local/db'
import { listSiblingVideos } from '../local/folder-queue'
import { probeMediaFile } from '../local/probe'
import { scanAllFolders, scanFolder } from '../local/scanner'
import { LocalScraper } from '../local/scraper'
import { TmdbClient, TmdbSecretStore, type FetchLike, type SecretCipher } from '../local/tmdb'
import {
  detectVolumes,
  inferStorageKind,
  makeVolumeId,
  matchDetectedVolume,
  normalizeMountRoot,
  resolveAbsolutePath,
  splitVolumePath,
  type DetectedVolume,
} from '../local/volumes'
import { orderedEpisodes, type LoadOptions, type MediaSource, type QueueEntry } from '../player/queue'
import { UserError } from '../utils'
import type { MediaProvider } from './types'

export type LocalProviderDeps = {
  getPreferences?: () => Preferences
  savePreferences?: (patch: Partial<Preferences>) => Preferences
  cipher?: SecretCipher
  secretPath?: string
  fetchFn?: FetchLike
  mpvExe?: () => string | undefined
}

function dirSizeBytes(dir: string): number {
  if (!existsSync(dir)) return 0
  let total = 0
  const stack = [dir]
  while (stack.length > 0) {
    const cur = stack.pop()!
    let entries
    try { entries = readdirSync(cur, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      const full = join(cur, e.name)
      if (e.isDirectory()) stack.push(full)
      else if (e.isFile()) {
        try { total += statSync(full).size } catch {}
      }
    }
  }
  return total
}

export class LocalLibraryProvider implements MediaProvider {
  readonly kind = 'local' as const
  readonly id = LOCAL_SERVER_ID
  readonly db: LocalLibraryDb
  readonly imagesDir: string
  readonly secrets: TmdbSecretStore
  readonly scraper: LocalScraper
  private readonly getPreferences: () => Preferences
  private readonly savePreferences?: (patch: Partial<Preferences>) => Preferences
  private readonly fetchFn?: FetchLike
  private readonly mpvExe?: () => string | undefined
  private readonly pendingPersonImages = new Map<string, Promise<string>>()

  constructor(
    readonly baseDir: string,
    private readonly getAutoFolderPlaylist: () => boolean = () => true,
    deps?: LocalProviderDeps,
  ) {
    mkdirSync(baseDir, { recursive: true })
    this.imagesDir = join(baseDir, 'images')
    mkdirSync(join(this.imagesDir, 'posters'), { recursive: true })
    mkdirSync(join(this.imagesDir, 'backdrops'), { recursive: true })
    mkdirSync(join(this.imagesDir, 'people'), { recursive: true })
    this.db = new LocalLibraryDb(join(baseDir, 'library.db'))
    this.secrets = new TmdbSecretStore(deps?.secretPath ?? join(baseDir, 'tmdb.bin'), deps?.cipher)
    this.fetchFn = deps?.fetchFn
    this.mpvExe = deps?.mpvExe
    this.savePreferences = deps?.savePreferences
    this.getPreferences =
      deps?.getPreferences ??
      (() =>
        ({
          tmdbBaseUrl: 'https://api.themoviedb.org/3',
          tmdbImageBaseUrl: 'https://image.tmdb.org/t/p',
          tmdbLanguage: 'zh-CN',
          tmdbReadNfo: true,
          tmdbWriteNfo: false,
        }) as Preferences)
    this.scraper = new LocalScraper(this.db, this.imagesDir, () => this.createTmdbClient(false))
  }

  close() {
    this.scraper.cancel()
    this.db.close()
  }

  private createTmdbClient(required: true): TmdbClient
  private createTmdbClient(required: false): TmdbClient | null
  private createTmdbClient(required: boolean): TmdbClient | null {
    const key = this.secrets.getKey()
    if (!key) {
      if (required) throw new UserError('尚未配置 TMDB API Key，请先在「设置 → 元数据刮削」中填写。')
      return null
    }
    const p = this.getPreferences()
    return new TmdbClient(
      {
        apiKey: key,
        baseUrl: p.tmdbBaseUrl,
        imageBaseUrl: p.tmdbImageBaseUrl,
        language: p.tmdbLanguage,
      },
      this.fetchFn,
    )
  }

  scrapeConfig(): LocalScrapeConfig {
    const p = this.getPreferences()
    return {
      hasKey: this.secrets.hasKey(),
      baseUrl: p.tmdbBaseUrl || 'https://api.themoviedb.org/3',
      imageBaseUrl: p.tmdbImageBaseUrl || 'https://image.tmdb.org/t/p',
      language: p.tmdbLanguage || 'zh-CN',
      readNfo: p.tmdbReadNfo,
      writeNfo: p.tmdbWriteNfo,
      cacheBytes: dirSizeBytes(this.imagesDir),
      status: this.scraper.status(),
    }
  }

  saveScrapeConfig(input: LocalScrapeConfigUpdate): LocalScrapeConfig {
    if (input.clearKey) this.secrets.clearKey()
    else if (input.apiKey && input.apiKey.trim()) this.secrets.saveKey(input.apiKey)
    const patch: Partial<Preferences> = {}
    if (input.baseUrl !== undefined) patch.tmdbBaseUrl = input.baseUrl.trim()
    if (input.imageBaseUrl !== undefined) patch.tmdbImageBaseUrl = input.imageBaseUrl.trim()
    if (input.language !== undefined) patch.tmdbLanguage = input.language.trim()
    if (input.readNfo !== undefined) patch.tmdbReadNfo = input.readNfo
    if (input.writeNfo !== undefined) patch.tmdbWriteNfo = input.writeNfo
    if (Object.keys(patch).length > 0 && this.savePreferences) {
      this.savePreferences(patch)
    }
    if (input.writeNfo !== undefined) {
      // Sync folder write_nfo flag for non-cloud folders only.
      this.db.db
        .prepare(
          `UPDATE folders SET write_nfo = ? WHERE volume_id IN (SELECT id FROM volumes WHERE storage_kind != 'cloud-mount')`,
        )
        .run(input.writeNfo ? 1 : 0)
    }
    return this.scrapeConfig()
  }

  async testTmdb(): Promise<boolean> {
    const client = this.createTmdbClient(true)
    return client.testConnection()
  }

  startScrape(folderId?: string): LocalScrapeStatus {
    this.createTmdbClient(true)
    this.scraper.enqueueFolder(folderId)
    return this.scraper.status()
  }

  retryFailedScrape(): LocalScrapeStatus {
    this.createTmdbClient(true)
    this.scraper.retryFailed()
    return this.scraper.status()
  }

  pauseScrape(paused: boolean): LocalScrapeStatus {
    this.scraper.setPaused(paused)
    return this.scraper.status()
  }

  cancelScrape(): LocalScrapeStatus {
    this.scraper.cancel()
    return this.scraper.status()
  }

  clearImageCache(): { freedBytes: number } {
    const before = dirSizeBytes(this.imagesDir)
    for (const sub of ['posters', 'backdrops', 'people']) {
      const target = join(this.imagesDir, sub)
      try {
        rmSync(target, { recursive: true, force: true })
        mkdirSync(target, { recursive: true })
      } catch {}
    }
    this.db.db.prepare(`UPDATE items SET poster_path = NULL, backdrop_path = NULL`).run()
    return { freedBytes: before }
  }

  async probeItem(itemId: string): Promise<MediaInfo | null> {
    const row = this.db.getItemRow(itemId)
    if (!row || row.item_type === 'Series' || row.is_online === 0) return null
    if (row.storage_kind === 'cloud-mount') return null
    const absPath = this.db.getAbsoluteItemPath(row)
    if (!existsSync(absPath)) return null
    const res = await probeMediaFile(this.mpvExe?.(), absPath, row.file_size ?? undefined)
    if (!res) return null
    this.db.updateMediaInfo(row.id, res.mediaInfo, res.durationSec)
    return res.mediaInfo
  }

  async syncVolumes(force = false) {
    const detected = await detectVolumes(force)
    return this.db.syncVolumes(detected)
  }

  listFolders() {
    return this.db.listFolders()
  }

  async addFolder(input: LocalFolderAddInput) {
    const { root, relPath } = splitVolumePath(input.path)
    if (!root) throw new UserError('无效的文件夹路径。')
    const detected = await detectVolumes(false)
    const hit = detected.find((d) => normalizeMountRoot(d.drive) === root)
    const synthetic: DetectedVolume = hit ?? {
      drive: root,
      label: '',
      fs: '',
      driveType: 3,
      busType: '',
      serial: '',
      guid: '',
    }
    const storageKind = input.storageKind ?? inferStorageKind(synthetic)
    const volumeId = makeVolumeId(storageKind, synthetic)
    const matchedStored = this.db
      .listVolumes()
      .find((v) =>
        matchDetectedVolume(
          {
            id: v.id,
            storageKind: v.storage_kind,
            volumeSerial: v.volume_serial,
            volumeGuid: v.volume_guid,
            lastMountRoot: v.last_mount_root,
          },
          [synthetic],
        ),
      )
    const effectiveVolumeId = matchedStored?.id ?? volumeId
    this.db.upsertVolume({
      id: effectiveVolumeId,
      storageKind,
      volumeSerial: synthetic.serial || null,
      volumeGuid: synthetic.guid || null,
      label: synthetic.label,
      lastMountRoot: root,
      isOnline: true,
    })
    const defaultName = basename(input.path.replace(/[\\/]+$/, '')) || root
    const folderRow = this.db.addFolder({
      displayName: input.displayName?.trim() || defaultName,
      volumeId: effectiveVolumeId,
      relPath,
      contentKind: input.contentKind ?? 'Mixed',
      storageKind,
    })
    const scan = await scanFolder(this.db, folderRow, {
      readNfo: this.getPreferences().tmdbReadNfo,
      imagesDir: this.imagesDir,
    })
    const folder = this.db.listFolders().find((f) => f.id === folderRow.id)!
    return { folder, scan }
  }

  updateFolder(input: LocalFolderUpdateInput) {
    this.db.updateFolder(input)
    const updated = this.db.listFolders().find((f) => f.id === input.id)
    if (!updated) throw new UserError('文件夹不存在。')
    return updated
  }

  removeFolder(id: string) {
    this.db.removeFolder(id)
  }

  async scan(folderId?: string): Promise<LocalScanResult> {
    const opts = {
      readNfo: this.getPreferences().tmdbReadNfo,
      imagesDir: this.imagesDir,
    }
    if (folderId) {
      const row = this.db.getFolder(folderId)
      if (!row) throw new UserError('文件夹不存在。')
      return scanFolder(this.db, row, opts)
    }
    return scanAllFolders(this.db, opts)
  }

  browse(input: Browse): Promise<Catalog> {
    return Promise.resolve(this.db.browse(input))
  }

  detail(itemId: string): Promise<MediaDetail> {
    return Promise.resolve(this.db.detail(itemId))
  }

  episodes(seriesId: string, seasonId?: string): Promise<Movie[]> {
    return Promise.resolve(this.db.listEpisodes(seriesId, seasonId).map((r) => this.db.rowToMovie(r)))
  }

  seasons(seriesId: string): Promise<Season[]> {
    return Promise.resolve(this.db.listSeasons(seriesId))
  }

  async image(itemId: string, kind: 'Primary' | 'Backdrop' | 'Person'): Promise<string> {
    if (kind === 'Person' || itemId.startsWith('tmdb_')) {
      return this.personImage(itemId)
    }
    const filePath = this.db.resolveSafeImagePath(itemId, kind, this.imagesDir)
    return filePath ? this.readImageFile(filePath) : ''
  }

  private readImageFile(filePath: string): string {
    if (!existsSync(filePath)) return ''
    try {
      const bytes = readFileSync(filePath)
      const lower = filePath.toLowerCase()
      const mime = lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
      return `data:${mime};base64,${bytes.toString('base64')}`
    } catch {
      return ''
    }
  }

  private async personImage(personId: string): Promise<string> {
    const safeId = personId.replace(/[^a-zA-Z0-9_-]/g, '_')
    const localRel = `people/${safeId}.jpg`
    const localPath = join(this.imagesDir, localRel)
    if (existsSync(localPath)) return this.readImageFile(localPath)

    const stored = this.db.resolvePersonImage(personId)
    if (!stored) return ''
    if (!stored.startsWith('/')) {
      return this.readImageFile(join(this.imagesDir, stored))
    }
    if (!/^\/[A-Za-z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(stored)) return ''

    const inflight = this.pendingPersonImages.get(safeId)
    if (inflight) return inflight

    const task = (async () => {
      try {
        const client = this.createTmdbClient(false)
        let ok = false
        if (client) {
          ok = await client.downloadImage(stored, localPath, 'w185')
        } else {
          const base = (this.getPreferences().tmdbImageBaseUrl || 'https://image.tmdb.org/t/p').replace(/\/+$/, '')
          const res = await (this.fetchFn ?? globalThis.fetch)(`${base}/w185${stored}`)
          if (res.ok) {
            const bytes = Buffer.from(await res.arrayBuffer())
            if (bytes.length > 0 && bytes.length <= 8 * 1024 * 1024) {
              mkdirSync(join(this.imagesDir, 'people'), { recursive: true })
              writeFileSync(localPath, bytes)
              ok = true
            }
          }
        }
        if (!ok) return ''
        this.db.setPersonImagePath(personId, localRel)
        return this.readImageFile(localPath)
      } catch {
        return ''
      } finally {
        this.pendingPersonImages.delete(safeId)
      }
    })()
    this.pendingPersonImages.set(safeId, task)
    return task
  }

  async setPlayed(itemId: string, played: boolean): Promise<{ played: boolean }> {
    this.db.setPlayed(itemId, played)
    return { played }
  }

  async setFavorite(itemId: string, favorite: boolean): Promise<void> {
    this.db.setFavorite(itemId, favorite)
  }

  private buildOfflineError(row: ItemRow): UserError {
    const label = row.volume_label ? `「${row.volume_label}」` : ''
    const drive = row.last_mount_root ? row.last_mount_root.slice(0, 2) : ''
    const driveHint = drive ? `（上次盘符 ${drive}）` : ''
    if (row.storage_kind === 'cloud-mount') {
      return new UserError(`网盘挂载目录${label}${driveHint}未就绪，请检查挂载状态后重试。`)
    }
    return new UserError(`移动硬盘${label}${driveHint}未接入，插上后自动恢复播放。`)
  }

  private rowToSource(row: ItemRow, options?: StreamSelection & LoadOptions, includeLineup = true): MediaSource {
    if (row.is_online === 0) throw this.buildOfflineError(row)
    const absPath = resolveAbsolutePath(
      row.last_mount_root ?? '',
      row.folder_rel_path ?? '',
      row.rel_path,
    )
    const isCloudMount = row.storage_kind === 'cloud-mount'
    const resume = options?.fromStart ? 0 : (options?.resume ?? row.resume_sec ?? 0)
    const subTitle =
      row.item_type === 'Episode' && row.series_title
        ? `${row.series_title} · S${String(row.season_number ?? 1).padStart(2, '0')}E${String(row.episode_number ?? 1).padStart(2, '0')}`
        : undefined
    const entry: QueueEntry = {
      itemId: row.id,
      key: absPath,
      label: row.title,
      load: async (nextOpts) => {
        const latest = this.db.getItemRow(row.id)
        if (!latest) throw new UserError('条目已移除。')
        return this.rowToSource(latest, nextOpts, false)
      },
    }

    const lineup = includeLineup
      ? async (): Promise<QueueEntry[]> => {
          if (row.item_type === 'Episode' && row.parent_id) {
            const eps = this.db.listEpisodes(row.parent_id).map((e) => this.db.rowToMovie(e))
            const ordered = orderedEpisodes(eps, this.db.rowToMovie(row))
            return ordered.map((ep) => {
              const epRow = this.db.getItemRow(ep.id)!
              return {
                itemId: ep.id,
                key: this.db.getAbsoluteItemPath(epRow),
                label: ep.seasonNumber !== undefined && ep.episodeNumber !== undefined
                  ? `S${String(ep.seasonNumber).padStart(2, '0')}E${String(ep.episodeNumber).padStart(2, '0')} · ${ep.title}`
                  : ep.title,
                load: async (nextOpts) => {
                  const latest = this.db.getItemRow(ep.id)
                  if (!latest) throw new UserError('分集已移除。')
                  return this.rowToSource(latest, nextOpts, false)
                },
              }
            })
          }
          if (!this.getAutoFolderPlaylist()) return [entry]
          const siblings = await listSiblingVideos(absPath, true)
          return siblings.map((filePath) => ({
            key: filePath,
            label: basename(filePath),
            load: async () => ({
              url: filePath,
              title: basename(filePath),
              isCloudMount,
            }),
          }))
        }
      : undefined

    return {
      itemId: row.id,
      title: row.title,
      subTitle,
      url: absPath,
      episode: row.item_type === 'Episode',
      resume,
      isCloudMount,
      entry,
      lineup,
      report: async (_event, time, _paused) => {
        this.db.updateProgress(row.id, time)
      },
    }
  }

  async play(itemId: string, options?: StreamSelection & LoadOptions): Promise<MediaSource> {
    const row = this.db.getItemRow(itemId)
    if (!row) throw new UserError('条目不存在。')
    if (row.item_type === 'Series') {
      const detail = this.db.detail(itemId)
      if (!detail.nextEpisode) throw new UserError('该剧集暂无可播放分集。')
      return this.play(detail.nextEpisode.id, options)
    }
    return this.rowToSource(row, options, true)
  }

  async queueEntry(itemId: string): Promise<QueueEntry> {
    const row = this.db.getItemRow(itemId)
    if (!row) throw new UserError('条目不存在。')
    const absPath = this.db.getAbsoluteItemPath(row)
    return {
      itemId: row.id,
      key: absPath,
      label: row.title,
      load: async (nextOpts) => {
        const latest = this.db.getItemRow(itemId)
        if (!latest) throw new UserError('条目不存在。')
        return this.rowToSource(latest, nextOpts, false)
      },
    }
  }

  async updateMetadata(input: MetadataUpdate): Promise<void> {
    this.db.updateMetadata(input)
  }

  async searchIdentify(input: { itemId: string; type: 'Movie' | 'Series'; name: string; year?: number }): Promise<Identification[]> {
    const client = this.createTmdbClient(true)
    return input.type === 'Series'
      ? client.searchTv(input.name, input.year)
      : client.searchMovies(input.name, input.year)
  }

  async applyIdentify(itemId: string, result: Identification): Promise<void> {
    const client = this.createTmdbClient(true)
    const tmdbId = result.providerIds?.Tmdb
    if (!tmdbId) throw new UserError('该匹配结果缺少 TMDB ID。')
    const ok = await this.scraper.scrapeOne(client, itemId, tmdbId, true)
    if (!ok) throw new UserError('拉取 TMDB 元数据失败，请检查网络或 API Key。')
  }

  async removeIdentify(itemId: string): Promise<void> {
    this.db.clearIdentification(itemId)
  }

  async remoteImages(itemId: string, type: 'Primary' | 'Backdrop'): Promise<RemoteImage[]> {
    const row = this.db.getItemRow(itemId)
    if (!row) throw new UserError('条目不存在。')
    if (!row.tmdb_id) {
      throw new UserError('该条目尚未关联 TMDB ID，请先使用「识别」功能匹配影片。')
    }
    const client = this.createTmdbClient(true)
    return client.images(row.item_type === 'Series' ? 'Series' : 'Movie', row.tmdb_id, type)
  }

  async applyRemoteImage(itemId: string, type: 'Primary' | 'Backdrop', image: RemoteImage): Promise<void> {
    const client = this.createTmdbClient(true)
    const subdir = type === 'Primary' ? 'posters' : 'backdrops'
    const rel = `${subdir}/${itemId}.jpg`
    const ok = await client.downloadImage(image.url, join(this.imagesDir, rel))
    if (!ok) throw new UserError('下载远程图片失败，请检查网络或反代地址。')
    const col = type === 'Primary' ? 'poster_path' : 'backdrop_path'
    this.db.db.prepare(`UPDATE items SET ${col} = ?, updated_at = ? WHERE id = ?`).run(
      rel,
      new Date().toISOString(),
      itemId,
    )
  }

  async uploadLocalImage(itemId: string, kind: 'Primary' | 'Backdrop', bytes: Uint8Array, mime: string): Promise<void> {
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
    const subdir = kind === 'Primary' ? 'posters' : 'backdrops'
    const rel = `${subdir}/${itemId}.${ext}`
    const full = join(this.imagesDir, rel)
    mkdirSync(join(this.imagesDir, subdir), { recursive: true })
    writeFileSync(full, bytes)
    const col = kind === 'Primary' ? 'poster_path' : 'backdrop_path'
    this.db.db.prepare(`UPDATE items SET ${col} = ?, updated_at = ? WHERE id = ?`).run(
      rel,
      new Date().toISOString(),
      itemId,
    )
  }

  async refreshItem(input?: RefreshItemInput): Promise<void> {
    if (!input) return
    const client = this.createTmdbClient(true)
    const ok = await this.scraper.scrapeOne(client, input.id, undefined, input.mode === 'replace')
    if (!ok) throw new UserError('刷新元数据失败，请检查 TMDB 配置或影片名称。')
  }
}
