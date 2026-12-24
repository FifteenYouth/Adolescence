import { realpath, stat } from 'node:fs/promises'
import { defaultMetadataLanguages } from '../../shared/metadataLanguages'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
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
import { explicitVideoPaths, listSiblingVideos } from '../local/folder-queue'
import { probeMediaFile } from '../local/probe'
import { scanAllFolders, scanFolder } from '../local/scanner'
import { parseMediaPath } from '../local/parser'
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
  trashItem?: (path: string) => Promise<void>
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
  private readonly trashItem?: (path: string) => Promise<void>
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
    this.trashItem = deps?.trashItem
    this.savePreferences = deps?.savePreferences
    this.getPreferences =
      deps?.getPreferences ??
      (() =>
        ({
          tmdbBaseUrl: 'https://api.themoviedb.org/3',
          tmdbImageBaseUrl: 'https://image.tmdb.org/t/p',
          tmdbLanguage: 'zh-CN',
          tmdbMetadataLanguages: defaultMetadataLanguages(),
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
        metadataLanguages: p.tmdbMetadataLanguages,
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
      metadataLanguages: p.tmdbMetadataLanguages ?? defaultMetadataLanguages(p.tmdbLanguage),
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
    if (input.metadataLanguages !== undefined) patch.tmdbMetadataLanguages = input.metadataLanguages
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

  listLibraries() { return this.db.listLibraries() }
  createLibrary(name: string) { return this.db.createLibrary(name) }
  renameLibrary(id: string, name: string) { return this.db.renameLibrary(id, name) }
  removeLibrary(id: string) { this.db.removeLibrary(id) }

  async scanLibrary(id: string): Promise<LocalScanResult> {
    const ids = this.db.libraryRootIds(id)
    const total: LocalScanResult = { added: 0, updated: 0, removed: 0, skippedOffline: 0, errors: 0 }
    for (const row of this.db.listFolderRows().filter(row => ids.has(row.id))) {
      const r = await scanFolder(this.db, row, { readNfo: this.getPreferences().tmdbReadNfo, imagesDir: this.imagesDir })
      for (const key of ['added', 'updated', 'removed', 'skippedOffline', 'errors'] as const) total[key] += r[key]
    }
    return total
  }

  listFolders() {
    return this.db.listFolders()
  }

  async addFolder(input: LocalFolderAddInput) {
    // Verify the chosen root before writing anything to the index. Compare
    // canonical existing paths as well as volume-relative aliases (junctions).
    try {
      if (!statSync(input.path).isDirectory()) throw new Error()
      const normalized = (path: string) => realpathSync(path).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
      const chosen = normalized(input.path)
      for (const folder of this.db.listFolders()) {
        if (!folder.isOnline) continue
        let existing: string
        try { existing = normalized(folder.absolutePath) } catch { continue }
        if (chosen === existing || chosen.startsWith(existing + '/') || existing.startsWith(chosen + '/')) {
          throw new UserError('该目录与已有媒体文件夹重叠，请直接将现有文件夹归入媒体库。')
        }
      }
    } catch (e) {
      if (e instanceof UserError) throw e
      throw new UserError('文件夹不存在或无法访问。')
    }
    if (input.libraryId) this.db.getLibrary(input.libraryId)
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
      libraryId: input.libraryId,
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
              sourceKind: 'local',
              isCloudMount,
            }),
          }))
        }
      : undefined

    return {
      sourceKind: 'local',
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

  /** Import explicit files without a directory walk, in the association's order.
   * Existing library rows keep their ID, metadata, and playback state. */
  async openExplicitFiles(raw: string[]): Promise<MediaSource | undefined> {
    const paths = await explicitVideoPaths(raw)
    if (!paths.length) return
    const detected = await detectVolumes(false)
    const entries: QueueEntry[] = []
    let canonicalRoots: Promise<{ folder: ReturnType<LocalLibraryDb['listFolderRows']>[number]; root: string }[]> | undefined
    const getCanonicalRoots = () => canonicalRoots ??= Promise.all(
      this.db.listFolderRows().filter((folder) => !folder.file_only && folder.is_online === 1)
        .map(async (folder) => {
          try {
            const root = await realpath(resolveAbsolutePath(folder.last_mount_root, folder.rel_path))
            return { folder, root }
          } catch { return undefined }
        }),
    ).then(rows => rows.filter(row => row !== undefined))
    for (const path of paths) {
      const info = statSync(path, { throwIfNoEntry: false })
      if (!info?.isFile()) continue
      const { root, relPath } = splitVolumePath(path)
      const synthetic: DetectedVolume = detected.find((d) => normalizeMountRoot(d.drive) === root) ??
        { drive: root, label: '', fs: '', driveType: 3, busType: '', serial: '', guid: '' }
      const matched = this.db.listVolumes().find((v) => matchDetectedVolume({
        id: v.id, storageKind: v.storage_kind, volumeSerial: v.volume_serial,
        volumeGuid: v.volume_guid, lastMountRoot: v.last_mount_root,
      }, [synthetic]))
      const storageKind = matched?.storage_kind ?? inferStorageKind(synthetic)
      const volumeId = matched?.id ?? makeVolumeId(storageKind, synthetic)
      const volume = this.db.upsertVolume({
        id: volumeId, storageKind, volumeSerial: synthetic.serial || matched?.volume_serial || null,
        volumeGuid: synthetic.guid || matched?.volume_guid || null, label: synthetic.label || matched?.label || '',
        lastMountRoot: root, isOnline: true,
      })
      const contains = (rel: string) => !!rel && !isAbsolute(rel) && rel !== '..' && !/^\.\.[\\/]/.test(rel)
      let roots = this.db.listFolderRows().filter((f) => !f.file_only && f.volume_id === volumeId && f.is_online === 1)
        .map((folder) => ({ folder, rel: relative(resolveAbsolutePath(root, folder.rel_path), path) }))
        .filter((f) => contains(f.rel)).sort((a,b) => b.folder.rel_path.length - a.folder.rel_path.length)
      // Explorer paths are canonicalized. A configured junction can point to
      // the same directory with a different lexical path (even on another
      // drive). Resolve each online configured root only once, and only when
      // ordinary lexical matching couldn't locate the opened file.
      if (!roots.length) {
        roots = (await getCanonicalRoots()).map(({ folder, root }) => ({ folder, rel: relative(root, path) }))
          .filter(f => contains(f.rel)).sort((a, b) => b.folder.rel_path.length - a.folder.rel_path.length)
      }
      let item = roots.map(({ folder, rel }) => this.db.getItemByFolderRel(folder.id, rel)).find(Boolean)
      if (!item && roots[0]) {
        const { folder, rel } = roots[0]
        await scanFolder(this.db, folder, {
          selectedFiles: [{ relPath: rel, size: info.size, mtimeMs: Math.round(info.mtimeMs) }],
          readNfo: this.getPreferences().tmdbReadNfo, imagesDir: this.imagesDir,
        })
        item = this.db.getItemByFolderRel(folder.id, rel)
      }
      if (!item) {
        item = this.db.findOpenedFile(volumeId, relPath)
        if (!item) {
          const folder = this.db.getOpenedFilesFolder(volume)
          const parsed = parseMediaPath(basename(path), 'Mixed')
          const saved = this.db.upsertItem({
            folderId: folder.id, volumeId, relPath, title: parsed.title || basename(path),
            sortTitle: (parsed.title || basename(path)).toLowerCase(), itemType: 'Video',
            fileSize: info.size, fileMtimeMs: Math.round(info.mtimeMs), year: parsed.year,
          })
          item = this.db.getItemRow(saved.id)
        }
      }
      if (item) entries.push(await this.queueEntry(item.id))
    }
    if (!entries.length) return
    const first = await entries[0].load()
    return { ...first, entry: entries[0], lineup: async () => entries }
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

  async playFolder(folderId: string): Promise<MediaSource> {
    const folder = this.listFolders().find(f => f.id === folderId)
    if (!folder?.isOnline) throw new UserError('文件夹已移除或不可用。')
    const items = this.db.listFolderItemPaths(folderId)
      .filter(item => item.item_type !== 'Series')
      .sort((a, b) => a.rel_path.localeCompare(b.rel_path, undefined, { numeric: true }))
    const queue: QueueEntry[] = []
    let first: MediaSource | undefined
    for (const item of items) {
      const row = this.db.getItemRow(item.id)
      if (!row) continue
      const path = this.db.getAbsoluteItemPath(row)
      if (!first) {
        // Do not launch a deleted or unreadable first file; no directory scan.
        try {
          if (!(await stat(path)).isFile()) continue
        } catch { continue }
        first = this.rowToSource(row, undefined, false)
      }
      queue.push(await this.queueEntry(item.id))
    }
    if (!first) throw new UserError('该文件夹暂无可播放影片；请先扫描媒体库。')
    return { ...first, entry: queue[0], lineup: async () => queue }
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
    if (input.mode === 'language') return this.scraper.refreshLocalized(client, input.id)
    const ok = await this.scraper.scrapeOne(client, input.id, undefined, input.mode === 'replace')
    if (!ok) throw new UserError('刷新元数据失败，请检查 TMDB 配置或影片名称。')
  }

  private assertPathInsideFolder(folderRoot: string, targetPath: string): void {
    const root = resolve(folderRoot)
    const target = resolve(targetPath)
    const rel = relative(root, target)
    if (!rel || rel.startsWith("..") || /^([a-zA-Z]:|\\|\/)/.test(rel)) {
      throw new UserError("目标路径超出所属媒体文件夹范围，已阻止操作。")
    }
  }

  private validateFileName(raw: string): string {
    const name = raw.trim()
    if (!name) throw new UserError("文件名不能为空。")
    if (name.length > 180) throw new UserError("文件名过长（最多 180 个字符）。")
    if (name === "." || name === ".." || name.includes("/") || name.includes("\\")) {
      throw new UserError("文件名不能包含路径分隔符或相对路径。")
    }
    if (/[<>:"|?*\x00-\x1f]/.test(name)) {
      throw new UserError("文件名包含 Windows 非法字符。")
    }
    if (/[. ]$/.test(name)) {
      throw new UserError("文件名不能以空格或句点结尾。")
    }
    return name
  }

  itemFileInfo(itemId: string): { path: string; name: string; ext: string; isDirectory: boolean; offline: boolean } {
    const row = this.db.getItemRow(itemId)
    if (!row) throw new UserError("条目不存在。")
    const absPath = this.db.getAbsoluteItemPath(row)
    const isDirectory = row.item_type === "Series"
    const base = basename(absPath)
    const ext = isDirectory ? "" : extname(base)
    return {
      path: absPath,
      name: ext ? base.slice(0, -ext.length) : base,
      ext,
      isDirectory,
      offline: row.is_online !== 1,
    }
  }

  renameItemFile(itemId: string, rawName: string): { name: string; path: string } {
    const row = this.db.getItemRow(itemId)
    if (!row) throw new UserError("条目不存在。")
    if (row.is_online !== 1) throw new UserError("所在磁盘未接入，无法重命名实际文件。")
    const folder = this.db.getFolder(row.folder_id)
    if (!folder) throw new UserError("所属文件夹记录不存在。")
    const folderRoot = resolveAbsolutePath(folder.last_mount_root, folder.rel_path)
    const oldAbs = this.db.getAbsoluteItemPath(row)
    this.assertPathInsideFolder(folderRoot, oldAbs)
    if (!existsSync(oldAbs)) throw new UserError("实际文件或目录不存在，可能已被移动或删除。")

    const isDir = row.item_type === "Series"
    const cleaned = this.validateFileName(rawName)
    const oldBase = basename(oldAbs)
    const oldExt = isDir ? "" : extname(oldBase)
    let finalBase = cleaned
    if (!isDir && oldExt) {
      finalBase = cleaned.toLowerCase().endsWith(oldExt.toLowerCase()) ? cleaned : `${cleaned}${oldExt}`
    }
    const parentDir = dirname(oldAbs)
    const newAbs = join(parentDir, finalBase)
    this.assertPathInsideFolder(folderRoot, newAbs)
    if (newAbs === oldAbs) return { name: finalBase, path: oldAbs }

    const caseOnly = newAbs.toLowerCase() === oldAbs.toLowerCase()
    if (!caseOnly && existsSync(newAbs)) {
      throw new UserError(`已存在同名${isDir ? "目录" : "文件"}「${finalBase}」，请换一个名称。`)
    }

    try {
      renameSync(oldAbs, newAbs)
    } catch (e) {
      const msg = e instanceof Error ? e.message : "未知错误"
      throw new UserError(`重命名失败：${msg}`)
    }

    // Also rename matching sidecar NFO / subtitles for single video files.
    if (!isDir && oldExt) {
      const oldStem = oldBase.slice(0, -oldExt.length)
      const newStem = finalBase.slice(0, -oldExt.length)
      const sidecarRe = /\.(nfo|srt|ass|ssa|vtt|sub|idx)$/i
      try {
        for (const entry of readdirSync(parentDir)) {
          if (entry === oldBase || entry === finalBase) continue
          if (!sidecarRe.test(entry)) continue
          if (entry.toLowerCase().startsWith(oldStem.toLowerCase() + ".")) {
            const suffix = entry.slice(oldStem.length)
            const targetSidecar = join(parentDir, `${newStem}${suffix}`)
            if (!existsSync(targetSidecar)) {
              try { renameSync(join(parentDir, entry), targetSidecar) } catch {}
            }
          }
        }
      } catch {}
    }

    const newRel = relative(folderRoot, newAbs)
    const oldRel = row.rel_path
    const now = new Date().toISOString()
    let mtimeMs = row.file_mtime_ms
    if (!isDir) {
      try { mtimeMs = statSync(newAbs).mtimeMs } catch {}
    }
    this.db.db.exec("BEGIN")
    try {
      this.db.db
        .prepare(`UPDATE items SET rel_path = ?, file_mtime_ms = ?, updated_at = ? WHERE id = ?`)
        .run(newRel, mtimeMs, now, itemId)
      if (isDir) {
        const prefixOld = oldRel.replace(/\\/g, "/").replace(/\/+$/, "") + "/"
        const eps = this.db.db
          .prepare(`SELECT id, rel_path FROM items WHERE parent_id = ?`)
          .all(itemId) as { id: string; rel_path: string }[]
        const updEp = this.db.db.prepare(`UPDATE items SET rel_path = ?, updated_at = ? WHERE id = ?`)
        for (const ep of eps) {
          const normEp = ep.rel_path.replace(/\\/g, "/")
          if (normEp.startsWith(prefixOld)) {
            const suffix = ep.rel_path.slice(prefixOld.length)
            updEp.run(join(newRel, suffix), now, ep.id)
          }
        }
      }
      this.db.db.exec("COMMIT")
    } catch (e) {
      this.db.db.exec("ROLLBACK")
      throw e
    }
    return { name: finalBase, path: newAbs }
  }

  async deleteItemFile(itemId: string): Promise<void> {
    const row = this.db.getItemRow(itemId)
    if (!row) throw new UserError("条目不存在。")
    if (row.is_online !== 1) throw new UserError("所在磁盘未接入，无法删除实际文件。")
    const folder = this.db.getFolder(row.folder_id)
    if (!folder) throw new UserError("所属文件夹记录不存在。")
    const folderRoot = resolveAbsolutePath(folder.last_mount_root, folder.rel_path)
    const absPath = this.db.getAbsoluteItemPath(row)
    this.assertPathInsideFolder(folderRoot, absPath)

    const targetImages: string[] = []
    if (row.poster_path) targetImages.push(join(this.imagesDir, row.poster_path))
    if (row.backdrop_path) targetImages.push(join(this.imagesDir, row.backdrop_path))
    if (row.item_type === "Series") {
      const epImgs = this.db.db
        .prepare(`SELECT poster_path, backdrop_path FROM items WHERE parent_id = ?`)
        .all(itemId) as { poster_path: string | null; backdrop_path: string | null }[]
      for (const e of epImgs) {
        if (e.poster_path) targetImages.push(join(this.imagesDir, e.poster_path))
        if (e.backdrop_path) targetImages.push(join(this.imagesDir, e.backdrop_path))
      }
    }

    if (existsSync(absPath)) {
      if (!this.trashItem) {
        throw new UserError("当前环境不支持移入系统回收站，已取消删除。")
      }
      try {
        await this.trashItem(absPath)
      } catch (e) {
        const msg = e instanceof Error ? e.message : "未知错误"
        throw new UserError(`移入回收站失败：${msg}`)
      }
    }

    this.db.db.prepare(`DELETE FROM items WHERE id = ?`).run(itemId)
    for (const img of targetImages) {
      try { if (existsSync(img)) rmSync(img, { force: true }) } catch {}
    }
  }
}
