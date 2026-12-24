import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { dirname, extname, join, parse, relative } from 'node:path'
import type { LocalScanResult } from '../../shared/types'
import { deterministicId, LocalLibraryDb, type FolderRow } from './db'
import { readNfoFile, type NfoData } from './nfo'
import { isVideoFile, parseMediaPath } from './parser'
import { resolveAbsolutePath, splitVolumePath } from './volumes'

export type ScanOptions = {
  readNfo?: boolean
  imagesDir?: string
  /** Prevalidated single-file imports never walk or prune their parent. */
  selectedFiles?: DiscoveredFile[]
}

const posterNames = ['poster.jpg', 'poster.png', 'poster.webp', 'folder.jpg', 'folder.png', 'folder.webp']
const backdropNames = ['fanart.jpg', 'fanart.png', 'fanart.webp', 'backdrop.jpg', 'backdrop.png', 'backdrop.webp']

function copySidecarImage(dir: string, names: string[], itemId: string, kind: 'posters' | 'backdrops', imagesDir?: string): string | undefined {
  if (!imagesDir) return undefined
  for (const name of names) {
    const src = join(dir, name)
    if (!existsSync(src)) continue
    try {
      const ext = extname(name).toLowerCase() || '.jpg'
      const rel = `${kind}/${itemId}${ext}`
      const dest = join(imagesDir, rel)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(src, dest)
      return rel
    } catch {
      return undefined
    }
  }
  return undefined
}

function findSidecarNfo(absFile: string, isSeries = false): NfoData | null {
  if (isSeries) {
    return readNfoFile(join(absFile, 'tvshow.nfo'))
  }
  const p = parse(absFile)
  const specific = readNfoFile(join(p.dir, `${p.name}.nfo`))
  if (specific) return specific
  return readNfoFile(join(p.dir, 'movie.nfo'))
}

type DiscoveredFile = {
  relPath: string
  size: number
  mtimeMs: number
}

async function walkVideos(rootDir: string, maxConcurrency: number): Promise<{ files: DiscoveredFile[]; hadError: boolean }> {
  const files: DiscoveredFile[] = []
  let hadError = false
  const queue: string[] = [rootDir]
  let active = 0

  const visitDir = async (dir: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      hadError = true
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === '$RECYCLE.BIN' || entry.name === 'System Volume Information') continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        queue.push(full)
      } else if (entry.isFile() && isVideoFile(entry.name)) {
        // Never read file headers; stat only for lightweight incremental change detection.
        try {
          const info = await stat(full)
          files.push({
            relPath: relative(rootDir, full),
            size: info.size,
            mtimeMs: Math.round(info.mtimeMs),
          })
        } catch {
          hadError = true
        }
      }
    }
  }

  while (queue.length > 0 || active > 0) {
    const batch: Promise<void>[] = []
    while (queue.length > 0 && active < maxConcurrency) {
      const next = queue.shift()!
      active++
      batch.push(
        visitDir(next).finally(() => {
          active--
        }),
      )
    }
    if (batch.length > 0) await Promise.all(batch)
  }
  return { files, hadError }
}

export async function scanFolder(db: LocalLibraryDb, folder: FolderRow, options?: ScanOptions): Promise<LocalScanResult> {
  const result: LocalScanResult = {
    folderId: folder.id,
    added: 0,
    updated: 0,
    removed: 0,
    skippedOffline: 0,
    errors: 0,
  }
  if (folder.file_only) return result
  if (folder.is_online !== 1) {
    result.skippedOffline = 1
    return result
  }
  const absRoot = resolveAbsolutePath(folder.last_mount_root, folder.rel_path)
  const concurrency = folder.storage_kind === 'cloud-mount' ? 1 : 4
  const { files, hadError } = options?.selectedFiles
    ? { files: options.selectedFiles, hadError: false }
    : await walkVideos(absRoot, concurrency)
  if (hadError && files.length === 0) {
    result.errors = 1
    return result
  }
  if (hadError) result.errors = 1

  // Resolve the watched root once only if there are loose files to adopt.
  // The walk uses lexical paths; previously opened loose files use realpath.
  let canonicalBase: { volumeId: string; relPath: string } | undefined
  const openedFolders = db.listFolderRows().filter((f) => f.file_only && f.is_online === 1)
  if (openedFolders.length) {
    try {
      const canonical = await realpath(absRoot)
      const { root, relPath } = splitVolumePath(canonical)
      const loose = openedFolders.find((f) => f.last_mount_root === root)
      if (loose) canonicalBase = { volumeId: loose.volume_id, relPath }
    } catch { /* An unreachable directory is already handled by the walk. */ }
  }

  const existing = db.listFolderItemPaths(folder.id)
  const existingById = new Map(existing.map((e) => [e.id, e]))
  const existingByPath = new Map(existing.map((e) => [e.rel_path.toLowerCase(), e]))
  const seenPaths = new Set<string>()
  const seriesCache = new Map<string, string>()
  const canReadNfo = (status?: string) => status !== 'manual' && status !== 'matched'
  const allowSidecar = folder.storage_kind !== 'cloud-mount' && folder.read_nfo === 1 && options?.readNfo !== false

  db.transaction(() => {
    for (const file of files) {
      const lowerRel = file.relPath.toLowerCase()
      seenPaths.add(lowerRel)
      const prev = existingByPath.get(lowerRel)
      const nfoOwned = allowSidecar && (prev?.scrape_status === 'local-only' || (prev?.parent_id && existingById.get(prev.parent_id)?.scrape_status === 'local-only'))
      if (prev && prev.file_size === file.size && prev.file_mtime_ms === file.mtimeMs && !nfoOwned) {
        continue
      }
      const parsed = parseMediaPath(file.relPath, folder.content_kind)
      let parentId: string | null = null
      if (parsed.itemType === 'Episode' && parsed.seriesRelDir && parsed.seriesTitle) {
        const seriesKey = parsed.seriesRelDir.toLowerCase()
        parentId = seriesCache.get(seriesKey) ?? null
        if (!parentId) {
          const seriesId = deterministicId('ser', `${folder.id}:${seriesKey}`)
          const seriesAbs = join(absRoot, parsed.seriesRelDir)
          const seriesPrevious = db.getItemRow(seriesId)
          const seriesProtected = !canReadNfo(seriesPrevious?.scrape_status)
          const seriesNfo = allowSidecar && !seriesProtected ? findSidecarNfo(seriesAbs, true) : null
          const seriesPoster = allowSidecar && !seriesProtected && !seriesPrevious?.poster_path ? copySidecarImage(seriesAbs, posterNames, seriesId, 'posters', options?.imagesDir) : undefined
          const seriesBackdrop = allowSidecar && !seriesProtected && !seriesPrevious?.backdrop_path ? copySidecarImage(seriesAbs, backdropNames, seriesId, 'backdrops', options?.imagesDir) : undefined
          const seriesRes = db.upsertItem({
            id: seriesId,
            folderId: folder.id,
            itemType: 'Series',
            volumeId: folder.volume_id,
            relPath: parsed.seriesRelDir,
            title: seriesNfo?.title ?? seriesPrevious?.title ?? parsed.seriesTitle,
            sortTitle: seriesNfo?.title?.toLowerCase() ?? seriesPrevious?.sort_title ?? parsed.seriesTitle.toLowerCase(),
            originalTitle: seriesNfo?.originalTitle,
            overview: seriesNfo?.plot,
            year: seriesNfo?.year ?? seriesPrevious?.year ?? parsed.year ?? null,
            rating: seriesNfo?.rating ?? null,
            genres: seriesNfo?.genres,
            tmdbId: seriesNfo?.tmdbId ?? null,
            imdbId: seriesNfo?.imdbId ?? null,
            posterPath: seriesPoster ?? null,
            backdropPath: seriesBackdrop ?? null,
            scrapeStatus: seriesNfo ? 'local-only' : 'pending',
          })
          parentId = seriesRes.id
          seriesCache.set(seriesKey, parentId)
          if (seriesNfo?.actors.length) {
            db.replacePeople(parentId, seriesNfo.actors.map((a, idx) => ({ id: `nfo_${idx}`, name: a.name, role: a.role, type: a.type })), true)
          }
        }
        if (parsed.seasonNumber !== undefined) {
          db.upsertSeason(parentId, parsed.seasonNumber)
        }
      }
      const versionGroupId = parsed.versionGroupKey
        ? deterministicId('grp', parsed.versionGroupKey)
        : null
      const absFile = join(absRoot, file.relPath)
      const volumeRel = join(folder.rel_path, file.relPath)
      const adopted = db.adoptOpenedFile(folder.volume_id, volumeRel, folder.id, file.relPath) ??
        (canonicalBase ? db.adoptOpenedFile(canonicalBase.volumeId,
          join(canonicalBase.relPath, file.relPath), folder.id, file.relPath) : undefined)
      const fileId = adopted?.id ?? prev?.id ?? deterministicId('itm', `${folder.id}:${file.relPath.toLowerCase()}`)
      const filePrevious = db.getItemRow(fileId)
      const fileProtected = !canReadNfo(filePrevious?.scrape_status)
      const fileNfo = allowSidecar && !fileProtected ? findSidecarNfo(absFile, false) : null
      const isMovieLike = parsed.itemType !== 'Episode'
      const filePoster = allowSidecar && !fileProtected && isMovieLike && !filePrevious?.poster_path ? copySidecarImage(dirname(absFile), posterNames, fileId, 'posters', options?.imagesDir) : undefined
      const fileBackdrop = allowSidecar && !fileProtected && isMovieLike && !filePrevious?.backdrop_path ? copySidecarImage(dirname(absFile), backdropNames, fileId, 'backdrops', options?.imagesDir) : undefined
      const saved = db.upsertItem({
        id: fileId,
        folderId: folder.id,
        parentId,
        itemType: parsed.itemType,
        volumeId: folder.volume_id,
        relPath: file.relPath,
        fileSize: file.size,
        fileMtimeMs: file.mtimeMs,
        versionGroupId,
        title: fileNfo?.title ?? filePrevious?.title ?? parsed.title,
        sortTitle: fileNfo?.title?.toLowerCase() ?? filePrevious?.sort_title ?? parsed.title.toLowerCase(),
        originalTitle: fileNfo?.originalTitle,
        overview: fileNfo?.plot,
        year: fileNfo?.year ?? filePrevious?.year ?? parsed.year ?? null,
        rating: fileNfo?.rating ?? null,
        genres: fileNfo?.genres,
        tmdbId: fileNfo?.tmdbId ?? null,
        imdbId: fileNfo?.imdbId ?? null,
        posterPath: filePoster ?? null,
        backdropPath: fileBackdrop ?? null,
        scrapeStatus: fileNfo ? 'local-only' : 'pending',
        seasonNumber: parsed.seasonNumber ?? null,
        episodeNumber: parsed.episodeNumber ?? null,
      })
      if (fileNfo?.actors.length && isMovieLike) {
        db.replacePeople(saved.id, fileNfo.actors.map((a, idx) => ({ id: `nfo_${idx}`, name: a.name, role: a.role, type: a.type })), true)
      }
      if (saved.inserted) result.added++
      else result.updated++
    }

    // Guard against accidental deletions: only prune missing files when volume is online and walk had zero I/O errors.
    if (!options?.selectedFiles && !hadError && folder.is_online === 1) {
      const toDelete = existing
        .filter((e) => e.item_type !== 'Series' && !seenPaths.has(e.rel_path.toLowerCase()))
        .map((e) => e.id)
      if (toDelete.length > 0) {
        db.deleteItemsByIds(toDelete)
        result.removed = toDelete.length
      }
      db.pruneEmptySeriesAndSeasons(folder.id)
    }
    if (!options?.selectedFiles) db.markFolderScanned(folder.id)
  })

  return result
}

export async function scanAllFolders(db: LocalLibraryDb, options?: ScanOptions): Promise<LocalScanResult> {
  const total: LocalScanResult = { added: 0, updated: 0, removed: 0, skippedOffline: 0, errors: 0 }
  for (const folder of db.listFolderRows()) {
    const r = await scanFolder(db, folder, options)
    total.added += r.added
    total.updated += r.updated
    total.removed += r.removed
    total.skippedOffline += r.skippedOffline
    total.errors += r.errors
  }
  return total
}
