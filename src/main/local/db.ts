import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  Browse,
  Catalog,
  LibraryView,
  LocalContentKind,
  LocalFolder,
  LocalLibrary,
  MediaDetail,
  MediaInfo,
  MetadataUpdate,
  Movie,
  Season,
  StorageKind,
} from '../../shared/types'
import { pageSize } from '../../shared/types'
import { UserError } from '../utils'
import {
  driveLetterOf,
  matchDetectedVolume,
  normalizeMountRoot,
  resolveAbsolutePath,
  type DetectedVolume,
} from './volumes'

export type VolumeRow = {
  id: string
  storage_kind: StorageKind
  volume_serial: string | null
  volume_guid: string | null
  label: string
  last_mount_root: string
  is_online: number
  last_seen_at: string
}

export const openedFilesLibraryId = 'opened-files'
export const openedFilesFolderPath = '?adolescence-opened-files'

export type FolderRow = {
  file_only: number
  id: string
  display_name: string
  volume_id: string
  rel_path: string
  content_kind: LocalContentKind
  write_nfo: number
  read_nfo: number
  auto_scrape: number
  sort_order: number
  created_at: string
  last_scanned_at: string | null
  storage_kind: StorageKind
  volume_label: string
  last_mount_root: string
  is_online: number
}

export type ItemRow = {
  id: string
  folder_id: string
  parent_id: string | null
  item_type: 'Movie' | 'Series' | 'Episode' | 'Video'
  volume_id: string
  rel_path: string
  file_size: number | null
  file_mtime_ms: number | null
  version_group_id: string | null
  title: string
  sort_title: string
  original_title: string
  overview: string
  year: number | null
  rating: number | null
  genres_json: string
  season_number: number | null
  episode_number: number | null
  duration_sec: number
  tmdb_id: string | null
  imdb_id: string | null
  scrape_status: string
  poster_path: string | null
  backdrop_path: string | null
  media_info_json: string | null
  date_created: string
  updated_at: string
  resume_sec?: number | null
  played?: number | null
  favorite?: number | null
  play_count?: number | null
  last_played_at?: string | null
  is_online?: number | null
  storage_kind?: StorageKind | null
  volume_label?: string | null
  last_mount_root?: string | null
  folder_rel_path?: string | null
  series_title?: string | null
}

export type UpsertItemInput = {
  id?: string
  folderId: string
  parentId?: string | null
  itemType: 'Movie' | 'Series' | 'Episode' | 'Video'
  volumeId: string
  relPath: string
  fileSize?: number | null
  fileMtimeMs?: number | null
  versionGroupId?: string | null
  title: string
  sortTitle: string
  originalTitle?: string
  overview?: string
  year?: number | null
  rating?: number | null
  genres?: string[]
  seasonNumber?: number | null
  episodeNumber?: number | null
  durationSec?: number
  tmdbId?: string | null
  imdbId?: string | null
  posterPath?: string | null
  backdropPath?: string | null
  mediaInfoJson?: string | null
  scrapeStatus?: 'pending' | 'matched' | 'manual' | 'failed' | 'local-only'
}

export type SyncVolumesResult = {
  onlineFolders: number
  offlineFolders: number
  remapped: { volumeId: string; label: string; from: string; to: string }[]
}

const SCHEMA_SQL = [
  'PRAGMA journal_mode = WAL;',
  'PRAGMA busy_timeout = 5000;',
  'PRAGMA foreign_keys = ON;',
  'CREATE TABLE IF NOT EXISTS volumes (',
  '  id              TEXT PRIMARY KEY,',
  "  storage_kind    TEXT NOT NULL CHECK (storage_kind IN ('fixed', 'removable', 'cloud-mount')),",
  '  volume_serial   TEXT,',
  '  volume_guid     TEXT,',
  "  label           TEXT NOT NULL DEFAULT '',",
  '  last_mount_root TEXT NOT NULL,',
  '  is_online       INTEGER NOT NULL DEFAULT 1,',
  '  last_seen_at    TEXT NOT NULL',
  ');',
  'CREATE TABLE IF NOT EXISTS folders (',
  '  id              TEXT PRIMARY KEY,',
  '  display_name    TEXT NOT NULL,',
  '  volume_id       TEXT NOT NULL REFERENCES volumes(id),',
  '  rel_path        TEXT NOT NULL,',
  "  content_kind    TEXT NOT NULL DEFAULT 'Mixed' CHECK (content_kind IN ('Movie', 'Series', 'Mixed')),",
  '  write_nfo       INTEGER NOT NULL DEFAULT 0,',
  '  read_nfo        INTEGER NOT NULL DEFAULT 1,',
  '  auto_scrape     INTEGER NOT NULL DEFAULT 1,',
  '  sort_order      INTEGER NOT NULL DEFAULT 0,',
  '  created_at      TEXT NOT NULL,',
  '  last_scanned_at TEXT,',
  '  UNIQUE(volume_id, rel_path)',
  ');',
  'CREATE TABLE IF NOT EXISTS local_libraries (',
  '  id TEXT PRIMARY KEY,',
  '  name TEXT NOT NULL,',
  '  created_at TEXT NOT NULL',
  ');',
  'CREATE TABLE IF NOT EXISTS local_library_members (',
  '  folder_id TEXT PRIMARY KEY REFERENCES folders(id) ON DELETE CASCADE,',
  '  library_id TEXT NOT NULL REFERENCES local_libraries(id) ON DELETE CASCADE',
  ');',
  'CREATE INDEX IF NOT EXISTS idx_local_library_members ON local_library_members(library_id);',
  'CREATE TABLE IF NOT EXISTS items (',
  '  id               TEXT PRIMARY KEY,',
  '  folder_id        TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,',
  '  parent_id        TEXT REFERENCES items(id) ON DELETE CASCADE,',
  "  item_type        TEXT NOT NULL CHECK (item_type IN ('Movie', 'Series', 'Episode', 'Video')),",
  '  volume_id        TEXT NOT NULL REFERENCES volumes(id),',
  '  rel_path         TEXT NOT NULL,',
  '  file_size        INTEGER,',
  '  file_mtime_ms    INTEGER,',
  '  version_group_id TEXT,',
  '  title            TEXT NOT NULL,',
  '  sort_title       TEXT NOT NULL,',
  "  original_title   TEXT NOT NULL DEFAULT '',",
  "  overview         TEXT NOT NULL DEFAULT '',",
  '  year             INTEGER,',
  '  rating           REAL,',
  "  genres_json      TEXT NOT NULL DEFAULT '[]',",
  '  season_number    INTEGER,',
  '  episode_number   INTEGER,',
  '  duration_sec     REAL NOT NULL DEFAULT 0,',
  '  tmdb_id          TEXT,',
  '  imdb_id          TEXT,',
  "  scrape_status    TEXT NOT NULL DEFAULT 'pending' CHECK (scrape_status IN ('pending', 'matched', 'manual', 'failed', 'local-only')),",
  '  poster_path      TEXT,',
  '  backdrop_path    TEXT,',
  '  media_info_json  TEXT,',
  '  date_created     TEXT NOT NULL,',
  '  updated_at       TEXT NOT NULL,',
  '  UNIQUE(folder_id, rel_path)',
  ');',
  'CREATE TABLE IF NOT EXISTS seasons (',
  '  id            TEXT PRIMARY KEY,',
  '  series_id     TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,',
  '  season_number INTEGER NOT NULL,',
  '  name          TEXT NOT NULL,',
  "  overview      TEXT NOT NULL DEFAULT '',",
  '  poster_path   TEXT,',
  '  UNIQUE(series_id, season_number)',
  ');',
  'CREATE TABLE IF NOT EXISTS people (',
  '  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,',
  '  person_id  TEXT NOT NULL,',
  '  name       TEXT NOT NULL,',
  "  role       TEXT NOT NULL DEFAULT '',",
  "  kind       TEXT NOT NULL DEFAULT 'Actor',",
  '  image_path TEXT,',
  '  ord        INTEGER NOT NULL DEFAULT 0,',
  '  PRIMARY KEY (item_id, person_id, ord)',
  ');',
  'CREATE TABLE IF NOT EXISTS playback_state (',
  '  item_id        TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,',
  '  resume_sec     REAL NOT NULL DEFAULT 0,',
  '  played         INTEGER NOT NULL DEFAULT 0,',
  '  favorite       INTEGER NOT NULL DEFAULT 0,',
  '  play_count     INTEGER NOT NULL DEFAULT 0,',
  '  audio_pref     TEXT,',
  '  sub_pref       TEXT,',
  '  last_played_at TEXT',
  ');',
  'CREATE TABLE IF NOT EXISTS scrape_jobs (',
  '  item_id    TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,',
  "  state      TEXT NOT NULL CHECK (state IN ('queued', 'running', 'done', 'failed')),",
  '  attempts   INTEGER NOT NULL DEFAULT 0,',
  '  last_error TEXT,',
  '  updated_at TEXT NOT NULL',
  ');',
  'CREATE INDEX IF NOT EXISTS idx_items_folder_type ON items(folder_id, item_type);',
  'CREATE INDEX IF NOT EXISTS idx_items_parent ON items(parent_id, season_number, episode_number);',
  'CREATE INDEX IF NOT EXISTS idx_items_year ON items(year);',
  'CREATE INDEX IF NOT EXISTS idx_items_sort ON items(sort_title);',
  'CREATE INDEX IF NOT EXISTS idx_items_volume ON items(volume_id);',
  'CREATE INDEX IF NOT EXISTS idx_state_resume ON playback_state(resume_sec DESC) WHERE resume_sec > 0;',
  'CREATE INDEX IF NOT EXISTS idx_state_fav ON playback_state(favorite) WHERE favorite = 1;',
].join('\n')

export function deterministicId(prefix: string, input: string): string {
  const hash = createHash('sha256').update(input).digest('hex').slice(0, 20)
  return `${prefix}_${hash}`
}

function parseGenres(json: string): string[] {
  try {
    const parsed = JSON.parse(json)
    return Array.isArray(parsed) ? parsed.filter((g): g is string => typeof g === 'string') : []
  } catch {
    return []
  }
}

export class LocalLibraryDb {
  readonly db: DatabaseSync

  constructor(readonly dbPath: string) {
    if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.db.exec(SCHEMA_SQL)
    const columns = this.db.prepare('PRAGMA table_info(folders)').all()
    if (!columns.some((column) => column.name === 'file_only')) {
      this.db.exec('ALTER TABLE folders ADD COLUMN file_only INTEGER NOT NULL DEFAULT 0')
    }
  }

  close() {
    this.db.close()
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN')
    try {
      const out = fn()
      this.db.exec('COMMIT')
      return out
    } catch (err) {
      try { this.db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

  upsertVolume(input: {
    id: string
    storageKind: StorageKind
    volumeSerial?: string | null
    volumeGuid?: string | null
    label: string
    lastMountRoot: string
    isOnline?: boolean
  }): VolumeRow {
    const now = new Date().toISOString()
    const root = normalizeMountRoot(input.lastMountRoot)
    const existing = this.getVolume(input.id)
    if (existing) {
      this.db
        .prepare(
          `UPDATE volumes SET storage_kind = ?, volume_serial = ?, volume_guid = ?, label = ?, last_mount_root = ?, is_online = ?, last_seen_at = ? WHERE id = ?`,
        )
        .run(
          input.storageKind,
          input.volumeSerial ?? existing.volume_serial,
          input.volumeGuid ?? existing.volume_guid,
          input.label || existing.label,
          root,
          input.isOnline === false ? 0 : 1,
          now,
          input.id,
        )
    } else {
      this.db
        .prepare(
          `INSERT INTO volumes (id, storage_kind, volume_serial, volume_guid, label, last_mount_root, is_online, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.storageKind,
          input.volumeSerial ?? null,
          input.volumeGuid ?? null,
          input.label || '',
          root,
          input.isOnline === false ? 0 : 1,
          now,
        )
    }
    return this.getVolume(input.id)!
  }

  getVolume(id: string): VolumeRow | undefined {
    return this.db.prepare(`SELECT * FROM volumes WHERE id = ?`).get(id) as VolumeRow | undefined
  }

  listVolumes(): VolumeRow[] {
    return this.db.prepare(`SELECT * FROM volumes ORDER BY last_seen_at DESC`).all() as VolumeRow[]
  }

  syncVolumes(detected: DetectedVolume[]): SyncVolumesResult {
    const now = new Date().toISOString()
    const remapped: SyncVolumesResult['remapped'] = []
    this.transaction(() => {
      const stored = this.listVolumes()
      for (const vol of stored) {
        const hit = matchDetectedVolume(
          {
            id: vol.id,
            storageKind: vol.storage_kind,
            volumeSerial: vol.volume_serial,
            volumeGuid: vol.volume_guid,
            lastMountRoot: vol.last_mount_root,
          },
          detected,
        )
        if (hit) {
          const newRoot = normalizeMountRoot(hit.drive)
          const oldRoot = normalizeMountRoot(vol.last_mount_root)
          if (newRoot !== oldRoot) {
            remapped.push({
              volumeId: vol.id,
              label: hit.label || vol.label || oldRoot,
              from: oldRoot,
              to: newRoot,
            })
          }
          this.db
            .prepare(
              `UPDATE volumes SET is_online = 1, last_mount_root = ?, label = ?, volume_serial = COALESCE(NULLIF(?, ''), volume_serial), volume_guid = COALESCE(NULLIF(?, ''), volume_guid), last_seen_at = ? WHERE id = ?`,
            )
            .run(newRoot, hit.label || vol.label, hit.serial, hit.guid, now, vol.id)
        } else {
          // Never delete items, playback_state, or cached images when a volume goes offline.
          this.db.prepare(`UPDATE volumes SET is_online = 0 WHERE id = ?`).run(vol.id)
        }
      }
    })
    const counts = this.db
      .prepare(
        `SELECT SUM(CASE WHEN v.is_online = 1 THEN 1 ELSE 0 END) AS online, SUM(CASE WHEN v.is_online = 0 THEN 1 ELSE 0 END) AS offline FROM folders f JOIN volumes v ON v.id = f.volume_id`,
      )
      .get() as { online: number | null; offline: number | null }
    return {
      onlineFolders: counts.online ?? 0,
      offlineFolders: counts.offline ?? 0,
      remapped,
    }
  }

  listLibraries(): LocalLibrary[] {
    return this.db.prepare('SELECT id, name FROM local_libraries ORDER BY created_at, id').all() as LocalLibrary[]
  }

  private checkedLibraryName(name: string): string {
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 120 || /[\r\n\0]/.test(trimmed)) throw new UserError('请输入有效的媒体库名称。')
    return trimmed
  }

  createLibrary(name: string): LocalLibrary {
    const library = { id: 'lib_' + randomUUID().replace(/-/g, ''), name: this.checkedLibraryName(name) }
    this.db.prepare('INSERT INTO local_libraries (id, name, created_at) VALUES (?, ?, ?)').run(library.id, library.name, new Date().toISOString())
    return library
  }

  getLibrary(id: string): LocalLibrary {
    const library = this.db.prepare('SELECT id, name FROM local_libraries WHERE id = ?').get(id) as LocalLibrary | undefined
    if (!library) throw new UserError('媒体库不存在。')
    return library
  }

  renameLibrary(id: string, name: string): LocalLibrary {
    this.getLibrary(id)
    this.db.prepare('UPDATE local_libraries SET name = ? WHERE id = ?').run(this.checkedLibraryName(name), id)
    return this.getLibrary(id)
  }

  removeLibrary(id: string) {
    // Dissolve membership only. Existing folder/item IDs, metadata and watch state remain intact.
    this.getLibrary(id)
    this.db.prepare('DELETE FROM local_libraries WHERE id = ?').run(id)
  }

  libraryRootIds(id: string): Set<string> {
    this.getLibrary(id)
    return new Set((this.db.prepare('SELECT folder_id FROM local_library_members WHERE library_id = ?').all(id) as { folder_id: string }[]).map(r => r.folder_id))
  }

  private setFolderLibrary(folderId: string, libraryId: string | null) {
    if (libraryId === null) {
      this.db.prepare('DELETE FROM local_library_members WHERE folder_id = ?').run(folderId)
    } else {
      this.getLibrary(libraryId)
      this.db.prepare('INSERT INTO local_library_members (folder_id, library_id) VALUES (?, ?) ON CONFLICT(folder_id) DO UPDATE SET library_id=excluded.library_id').run(folderId, libraryId)
    }
  }

  private folderMembership(): Map<string, string> {
    const members = this.db.prepare('SELECT folder_id, library_id FROM local_library_members').all() as { folder_id: string; library_id: string }[]
    return new Map(members.map(r => [r.folder_id, r.library_id]))
  }

  // Keep physical root identities in the nested tree. The group itself is a
  // virtual collection; filtering a root or its nested dirs retains exact paths.
  private groupLibraryViews(views: LibraryView[]): LibraryView[] {
    const membership = this.folderMembership()
    return [
      ...this.listLibraries().map(library => {
        const children = views.filter(v => membership.get(v.id) === library.id)
        return {
          id: library.id,
          name: library.name,
          subtitle: children.length + ' 个文件夹',
          itemCount: children.reduce((total, v) => total + (v.itemCount ?? 0), 0),
          offline: children.length > 0 && children.every(v => v.offline),
          children,
        }
      }),
      ...views.filter(v => !membership.has(v.id)),
    ]
  }

  addFolder(input: {
    id?: string
    displayName: string
    volumeId: string
    relPath: string
    contentKind: LocalContentKind
    storageKind: StorageKind
    libraryId?: string
  }): FolderRow {
    if (input.libraryId) this.getLibrary(input.libraryId)
    const normalized = (value: string) => value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
    const rel = normalized(input.relPath)
    const overlapping = this.listFolderRows().find(row => {
      if (row.volume_id !== input.volumeId || row.file_only) return false
      const existing = normalized(row.rel_path)
      return existing === rel || !existing || !rel || rel.startsWith(existing + '/') || existing.startsWith(rel + '/')
    })
    if (overlapping) throw new UserError('该目录与已有媒体文件夹重叠，请直接将现有文件夹归入媒体库。')
    const existing = this.db
      .prepare(`SELECT id FROM folders WHERE volume_id = ? AND rel_path = ?`)
      .get(input.volumeId, input.relPath) as { id: string } | undefined
    if (existing) throw new UserError('该文件夹已在本地媒体库中。')
    const id = input.id ?? deterministicId('fld', `${input.volumeId}:${input.relPath.toLowerCase()}`)
    const maxOrder = this.db
      .prepare(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM folders`)
      .get() as { m: number }
    const now = new Date().toISOString()
    const isCloud = input.storageKind === 'cloud-mount'
    this.db
      .prepare(
        `INSERT INTO folders (id, display_name, volume_id, rel_path, content_kind, write_nfo, read_nfo, auto_scrape, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.displayName,
        input.volumeId,
        input.relPath,
        input.contentKind,
        isCloud ? 0 : 1,
        isCloud ? 0 : 1,
        maxOrder.m + 1,
        now,
      )
    if (input.libraryId) this.setFolderLibrary(id, input.libraryId)
    return this.getFolder(id)!
  }

  getFolder(id: string): FolderRow | undefined {
    return this.db
      .prepare(
        `SELECT f.*, v.storage_kind, v.label AS volume_label, v.last_mount_root, v.is_online
         FROM folders f JOIN volumes v ON v.id = f.volume_id WHERE f.id = ?`,
      )
      .get(id) as FolderRow | undefined
  }

  listFolderRows(): FolderRow[] {
    return this.db
      .prepare(
        `SELECT f.*, v.storage_kind, v.label AS volume_label, v.last_mount_root, v.is_online
         FROM folders f JOIN volumes v ON v.id = f.volume_id ORDER BY f.sort_order ASC, f.created_at ASC`,
      )
      .all() as FolderRow[]
  }

  listFolders(): LocalFolder[] {
    const rows = this.listFolderRows().filter((row) => !row.file_only)
    const membership = this.folderMembership()
    const countStmt = this.db.prepare(
      `SELECT COUNT(*) AS c FROM items WHERE folder_id = ? AND item_type IN ('Movie', 'Series', 'Video')`,
    )
    return rows.map((row) => {
      const countRow = countStmt.get(row.id) as { c: number }
      return {
        id: row.id,
        libraryId: membership.get(row.id),
        displayName: row.display_name,
        volumeId: row.volume_id,
        volumeLabel: row.volume_label,
        lastMountRoot: row.last_mount_root,
        relPath: row.rel_path,
        absolutePath: resolveAbsolutePath(row.last_mount_root, row.rel_path),
        storageKind: row.storage_kind,
        contentKind: row.content_kind,
        isOnline: row.is_online === 1,
        writeNfo: row.write_nfo === 1,
        readNfo: row.read_nfo === 1,
        autoScrape: row.auto_scrape === 1,
        itemCount: countRow.c,
        createdAt: row.created_at,
        lastScannedAt: row.last_scanned_at ?? undefined,
      }
    })
  }

  listViews(): LibraryView[] {
    const folderRows = this.listFolderRows()
    const items = this.db
      .prepare(
        `SELECT folder_id, rel_path, item_type, version_group_id FROM items WHERE item_type IN ('Movie', 'Series', 'Video')`,
      )
      .all() as { folder_id: string; rel_path: string; item_type: string; version_group_id: string | null }[]

    const byFolder = new Map<string, typeof items>()
    for (const item of items) {
      let list = byFolder.get(item.folder_id)
      if (!list) {
        list = []
        byFolder.set(item.folder_id, list)
      }
      list.push(item)
    }

    const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

    const buildChildren = (
      folderId: string,
      folderItems: typeof items,
      offline: boolean,
      storageKind: StorageKind,
    ): { total: number; children: LibraryView[] } => {
      const parsed = folderItems.map((item) => {
        const norm = item.rel_path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
        const parts = norm ? norm.split('/').filter(Boolean) : []
        const dirParts = item.item_type === 'Series' ? parts.slice(0, -1) : parts.slice(0, -1)
        const groupKey = item.version_group_id ?? norm.toLowerCase()
        return { item, dirParts, groupKey }
      })

      // Count distinct logical items per exact directory and detect subdirectories.
      const dirGroups = new Map<string, Set<string>>()
      const dirTypes = new Map<string, Set<string>>()
      const hasChildDir = new Set<string>()
      for (const p of parsed) {
        const dirKey = p.dirParts.join('/')
        if (!dirGroups.has(dirKey)) dirGroups.set(dirKey, new Set())
        dirGroups.get(dirKey)!.add(p.groupKey)
        if (!dirTypes.has(dirKey)) dirTypes.set(dirKey, new Set())
        dirTypes.get(dirKey)!.add(p.item.item_type)
        for (let i = 1; i < p.dirParts.length; i++) {
          hasChildDir.add(p.dirParts.slice(0, i).join('/'))
        }
      }

      type TreeNode = {
        name: string
        subPath: string
        groups: Set<string>
        children: Map<string, TreeNode>
      }
      const rootChildren = new Map<string, TreeNode>()
      const totalGroups = new Set<string>()

      for (const p of parsed) {
        totalGroups.add(p.groupKey)
        let effectiveDirs = p.dirParts
        // Collapse single-movie wrapper directories like Films/186.Barry.Lyndon.../file.mkv -> Films
        if (effectiveDirs.length > 0 && p.item.item_type === 'Movie') {
          const dirKey = effectiveDirs.join('/')
          const types = dirTypes.get(dirKey)
          const groups = dirGroups.get(dirKey)
          if (
            !hasChildDir.has(dirKey) &&
            types?.size === 1 &&
            types.has('Movie') &&
            (groups?.size ?? 0) === 1
          ) {
            effectiveDirs = effectiveDirs.slice(0, -1)
          }
        }
        let map = rootChildren
        let prefix = ''
        for (const seg of effectiveDirs) {
          prefix = prefix ? `${prefix}/${seg}` : seg
          let node = map.get(seg)
          if (!node) {
            node = { name: seg, subPath: prefix, groups: new Set(), children: new Map() }
            map.set(seg, node)
          }
          node.groups.add(p.groupKey)
          map = node.children
        }
      }

      const toViews = (map: Map<string, TreeNode>): LibraryView[] =>
        [...map.values()]
          .sort((a, b) => collator.compare(a.name, b.name))
          .map((node) => ({
            id: folderId,
            name: node.name,
            subPath: node.subPath,
            itemCount: node.groups.size,
            offline,
            storageKind,
            children: node.children.size > 0 ? toViews(node.children) : undefined,
          }))

      return { total: totalGroups.size, children: toViews(rootChildren) }
    }

    const views: LibraryView[] = folderRows.filter((row) => !row.file_only).map((row) => {
      const absPath = resolveAbsolutePath(row.last_mount_root, row.rel_path)
      const offline = row.is_online !== 1
      const { total, children } = buildChildren(row.id, byFolder.get(row.id) ?? [], offline, row.storage_kind)
      return {
        id: row.id,
        name: row.display_name,
        subtitle: offline ? `上次 ${absPath} · 未接入` : absPath,
        offline,
        storageKind: row.storage_kind,
        itemCount: total,
        children: children.length > 0 ? children : undefined,
      }
    })
    const opened = folderRows.filter((row) => row.file_only)
    const count = opened.reduce((n, row) => n + (byFolder.get(row.id)?.length ?? 0), 0)
    if (count) views.push({ id: openedFilesLibraryId, name: '单独打开的视频', itemCount: count })
    return this.groupLibraryViews(views)
  }

  getOpenedFilesFolder(volume: VolumeRow): FolderRow {
    const id = deterministicId('opened', volume.id)
    this.db.prepare(`INSERT OR IGNORE INTO folders (id,display_name,volume_id,rel_path,content_kind,read_nfo,write_nfo,auto_scrape,created_at,file_only)
      VALUES (?, '单独打开的视频', ?, ?, 'Mixed', 0, 0, 0, ?, 1)`).run(id, volume.id, openedFilesFolderPath, new Date().toISOString())
    return this.getFolder(id)!
  }

  // Only exact volume-relative filenames are matched, never just a basename.
  findOpenedFile(volumeId: string, relPath: string): ItemRow | undefined {
    return this.db.prepare(`SELECT i.* FROM items i JOIN folders f ON f.id=i.folder_id
      WHERE i.volume_id=? AND f.file_only=1 AND i.rel_path=? COLLATE NOCASE`).get(volumeId, relPath) as ItemRow | undefined
  }

  adoptOpenedFile(volumeId: string, volumeRel: string, folderId: string, itemRel: string): ItemRow | undefined {
    const item = this.findOpenedFile(volumeId, volumeRel)
    if (!item || this.getItemByFolderRel(folderId, itemRel)) return undefined
    const folder = this.getFolder(folderId)
    if (!folder) return undefined
    this.db.prepare('UPDATE items SET folder_id=?, volume_id=?, rel_path=? WHERE id=?')
      .run(folderId,folder.volume_id,itemRel,item.id)
    return this.getItemRow(item.id)
  }

  updateFolder(input: {
    id: string
    displayName?: string
    contentKind?: LocalContentKind
    storageKind?: StorageKind
    libraryId?: string | null
    readNfo?: boolean
    writeNfo?: boolean
    autoScrape?: boolean
  }): FolderRow {
    const row = this.getFolder(input.id)
    if (!row || row.file_only) throw new UserError('文件夹不存在。')
    if (input.libraryId) this.getLibrary(input.libraryId)
    this.db
      .prepare(
        `UPDATE folders SET display_name = ?, content_kind = ?, read_nfo = ?, write_nfo = ?, auto_scrape = ? WHERE id = ?`,
      )
      .run(
        input.displayName ?? row.display_name,
        input.contentKind ?? row.content_kind,
        input.readNfo !== undefined ? (input.readNfo ? 1 : 0) : row.read_nfo,
        input.writeNfo !== undefined ? (input.writeNfo ? 1 : 0) : row.write_nfo,
        input.autoScrape !== undefined ? (input.autoScrape ? 1 : 0) : row.auto_scrape,
        input.id,
      )
    if (input.storageKind && input.storageKind !== row.storage_kind) {
      this.db.prepare(`UPDATE volumes SET storage_kind = ? WHERE id = ?`).run(input.storageKind, row.volume_id)
    }
    if (input.libraryId !== undefined) this.setFolderLibrary(input.id, input.libraryId)
    return this.getFolder(input.id)!
  }

  markFolderScanned(folderId: string) {
    this.db
      .prepare(`UPDATE folders SET last_scanned_at = ? WHERE id = ?`)
      .run(new Date().toISOString(), folderId)
  }

  removeFolder(folderId: string) {
    this.db.prepare(`DELETE FROM folders WHERE id = ?`).run(folderId)
  }

  getItemByFolderRel(folderId: string, relPath: string): ItemRow | undefined {
    return this.db
      .prepare(`SELECT * FROM items WHERE folder_id = ? AND rel_path = ?`)
      .get(folderId, relPath) as ItemRow | undefined
  }

  listFolderItemPaths(folderId: string): { id: string; rel_path: string; item_type: string; file_size: number | null; file_mtime_ms: number | null; scrape_status: string; parent_id: string | null }[] {
    return this.db
      .prepare(`SELECT id, rel_path, item_type, file_size, file_mtime_ms, scrape_status, parent_id FROM items WHERE folder_id = ?`)
      .all(folderId) as { id: string; rel_path: string; item_type: string; file_size: number | null; file_mtime_ms: number | null; scrape_status: string; parent_id: string | null }[]
  }

  upsertItem(input: UpsertItemInput): { id: string; inserted: boolean } {
    const now = new Date().toISOString()
    const existing = this.getItemByFolderRel(input.folderId, input.relPath)
    if (existing) {
      // Scanning must not replace localized or manually maintained catalog data
      // with parsed filenames or an older sidecar. Only media descriptors change.
      if (['matched', 'manual'].includes(existing.scrape_status) || (existing.scrape_status === 'local-only' && input.scrapeStatus !== 'local-only')) {
        this.db.prepare(`UPDATE items SET parent_id = ?, item_type = ?, file_size = ?, file_mtime_ms = ?, version_group_id = ?, season_number = ?, episode_number = ?, updated_at = ? WHERE id = ?`)
          .run(input.parentId ?? existing.parent_id, input.itemType, input.fileSize ?? null, input.fileMtimeMs ?? null, input.versionGroupId ?? null, input.seasonNumber ?? null, input.episodeNumber ?? null, now, existing.id)
        return { id: existing.id, inserted: false }
      }
      this.db
        .prepare(
          `UPDATE items SET parent_id = ?, item_type = ?, file_size = ?, file_mtime_ms = ?, version_group_id = ?, title = ?, sort_title = ?, original_title = COALESCE(NULLIF(?, ''), original_title), overview = COALESCE(NULLIF(?, ''), overview), year = COALESCE(?, year), rating = COALESCE(?, rating), genres_json = CASE WHEN ? != '[]' THEN ? ELSE genres_json END, tmdb_id = COALESCE(?, tmdb_id), imdb_id = COALESCE(?, imdb_id), poster_path = COALESCE(?, poster_path), backdrop_path = COALESCE(?, backdrop_path), season_number = ?, episode_number = ?, scrape_status = CASE WHEN ? = 'local-only' THEN 'local-only' ELSE scrape_status END, updated_at = ? WHERE id = ?`,
        )
        .run(
          input.parentId ?? existing.parent_id,
          input.itemType,
          input.fileSize ?? null,
          input.fileMtimeMs ?? null,
          input.versionGroupId ?? null,
          existing.scrape_status === 'manual' ? existing.title : input.title,
          existing.scrape_status === 'manual' ? existing.sort_title : input.sortTitle,
          existing.scrape_status === 'manual' ? '' : (input.originalTitle ?? ''),
          existing.scrape_status === 'manual' ? '' : (input.overview ?? ''),
          input.year ?? null,
          input.rating ?? null,
          JSON.stringify(input.genres ?? []),
          JSON.stringify(input.genres ?? []),
          input.tmdbId ?? null,
          input.imdbId ?? null,
          input.posterPath ?? null,
          input.backdropPath ?? null,
          input.seasonNumber ?? null,
          input.episodeNumber ?? null,
          input.scrapeStatus ?? null,
          now,
          existing.id,
        )
      return { id: existing.id, inserted: false }
    }
    const id = input.id ?? deterministicId('itm', `${input.folderId}:${input.relPath.toLowerCase()}`)
    this.db
      .prepare(
        `INSERT INTO items (id, folder_id, parent_id, item_type, volume_id, rel_path, file_size, file_mtime_ms, version_group_id, title, sort_title, original_title, overview, year, rating, genres_json, season_number, episode_number, duration_sec, tmdb_id, imdb_id, scrape_status, poster_path, backdrop_path, media_info_json, date_created, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.folderId,
        input.parentId ?? null,
        input.itemType,
        input.volumeId,
        input.relPath,
        input.fileSize ?? null,
        input.fileMtimeMs ?? null,
        input.versionGroupId ?? null,
        input.title,
        input.sortTitle,
        input.originalTitle ?? '',
        input.overview ?? '',
        input.year ?? null,
        input.rating ?? null,
        JSON.stringify(input.genres ?? []),
        input.seasonNumber ?? null,
        input.episodeNumber ?? null,
        input.durationSec ?? 0,
        input.tmdbId ?? null,
        input.imdbId ?? null,
        input.scrapeStatus ?? 'pending',
        input.posterPath ?? null,
        input.backdropPath ?? null,
        input.mediaInfoJson ?? null,
        now,
        now,
      )
    return { id, inserted: true }
  }

  upsertSeason(seriesId: string, seasonNumber: number, name?: string): string {
    const id = deterministicId('sea', `${seriesId}:s${seasonNumber}`)
    const existing = this.db
      .prepare(`SELECT id FROM seasons WHERE series_id = ? AND season_number = ?`)
      .get(seriesId, seasonNumber) as { id: string } | undefined
    if (existing) return existing.id
    const label = name ?? (seasonNumber === 0 ? '特别篇' : `第 ${seasonNumber} 季`)
    this.db
      .prepare(`INSERT INTO seasons (id, series_id, season_number, name) VALUES (?, ?, ?, ?)`)
      .run(id, seriesId, seasonNumber, label)
    return id
  }

  pruneEmptySeriesAndSeasons(folderId: string) {
    this.db
      .prepare(
        `DELETE FROM items WHERE folder_id = ? AND item_type = 'Series' AND NOT EXISTS (SELECT 1 FROM items ep WHERE ep.parent_id = items.id)`,
      )
      .run(folderId)
    this.db
      .prepare(
        `DELETE FROM seasons WHERE series_id IN (SELECT id FROM items WHERE folder_id = ?) AND NOT EXISTS (SELECT 1 FROM items ep WHERE ep.parent_id = seasons.series_id AND ep.season_number = seasons.season_number)`,
      )
      .run(folderId)
  }

  deleteItemsByIds(ids: string[]) {
    const stmt = this.db.prepare(`DELETE FROM items WHERE id = ?`)
    for (const id of ids) stmt.run(id)
  }

  getItemRow(id: string): ItemRow | undefined {
    return this.db
      .prepare(
        `SELECT i.*, p.resume_sec, p.played, p.favorite, p.play_count, p.last_played_at,
                v.is_online, v.storage_kind, v.label AS volume_label, v.last_mount_root,
                CASE WHEN f.file_only=1 THEN '' ELSE f.rel_path END AS folder_rel_path, s.title AS series_title
         FROM items i
         JOIN folders f ON f.id = i.folder_id
         JOIN volumes v ON v.id = i.volume_id
         LEFT JOIN playback_state p ON p.item_id = i.id
         LEFT JOIN items s ON s.id = i.parent_id
         WHERE i.id = ?`,
      )
      .get(id) as ItemRow | undefined
  }

  getAbsoluteItemPath(row: ItemRow): string {
    return resolveAbsolutePath(row.last_mount_root ?? '', row.folder_rel_path ?? '', row.rel_path)
  }

  rowToMovie(row: ItemRow): Movie {
    const offline = row.is_online === 0
    let unplayedCount: number | undefined
    if (row.item_type === 'Series') {
      const c = this.db
        .prepare(
          `SELECT COUNT(*) AS c FROM items ep LEFT JOIN playback_state p ON p.item_id = ep.id WHERE ep.parent_id = ? AND COALESCE(p.played, 0) = 0`,
        )
        .get(row.id) as { c: number }
      unplayedCount = c.c
    }
    const driveLetter = row.last_mount_root ? driveLetterOf(row.last_mount_root) : undefined
    return {
      id: row.id,
      title: row.title,
      type: row.item_type,
      seriesId: row.parent_id ?? undefined,
      seriesName: row.series_title ?? undefined,
      seasonNumber: row.season_number ?? undefined,
      episodeNumber: row.episode_number ?? undefined,
      year: row.year ?? undefined,
      rating: row.rating ?? undefined,
      resume: row.resume_sec ?? 0,
      duration: row.duration_sec ?? 0,
      played: row.played === 1,
      favorite: row.favorite === 1,
      originalTitle: row.original_title || undefined,
      genres: parseGenres(row.genres_json),
      unplayedCount,
      overview: row.overview || undefined,
      image:
        row.item_type === 'Episode'
          ? row.poster_path ? 'Primary' : row.backdrop_path ? 'Backdrop' : undefined
          : row.backdrop_path ? 'Backdrop' : row.poster_path ? 'Primary' : undefined,
      posterId: row.poster_path ? row.id : undefined,
      offline,
      volumeLabel: row.volume_label || undefined,
      lastDriveLetter: driveLetter || undefined,
      storageKind: row.storage_kind ?? undefined,
    }
  }

  browse(input: Browse): Catalog {
    const views = this.listViews()
    const mode = input.mode ?? 'library'
    const where: string[] = []
    const params: (string | number)[] = []

    if (input.library === openedFilesLibraryId) {
      where.push('i.folder_id IN (SELECT id FROM folders WHERE file_only=1)')
    } else if (input.library) {
      where.push(`(i.folder_id = ? OR i.folder_id IN (SELECT folder_id FROM local_library_members WHERE library_id=?))`)
      params.push(input.library, input.library)
    }
    if (input.subPath) {
      const normSub = input.subPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      if (normSub) {
        const escaped = normSub.replace(/([\\%_])/g, '\\$1')
        where.push(`REPLACE(i.rel_path, '\\', '/') LIKE ? ESCAPE '\\'`)
        params.push(`${escaped}/%`)
      }
    }
    if (mode === 'favorites') {
      where.push(`COALESCE(p.favorite, 0) = 1`)
      where.push(`i.item_type IN ('Movie', 'Series', 'Video')`)
    } else if (mode === 'history') {
      where.push(`(p.last_played_at IS NOT NULL OR COALESCE(p.played, 0) = 1 OR COALESCE(p.resume_sec, 0) > 0)`)
    } else if (mode === 'resume') {
      where.push(`COALESCE(p.resume_sec, 0) > 0`)
    } else {
      if (input.kind) {
        where.push(`i.item_type = ?`)
        params.push(input.kind)
      } else {
        where.push(`i.item_type IN ('Movie', 'Series', 'Video')`)
      }
    }
    if (input.search) {
      where.push(`(i.title LIKE ? OR i.original_title LIKE ? OR i.rel_path LIKE ?)`)
      const q = `%${input.search}%`
      params.push(q, q, q)
    }
    if (input.watched !== undefined) {
      where.push(`COALESCE(p.played, 0) = ?`)
      params.push(input.watched ? 1 : 0)
    }
    if (input.year !== undefined) {
      where.push(`i.year = ?`)
      params.push(input.year)
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const dir = input.ascending ? 'ASC' : 'DESC'
    let orderSql = `i.date_created ${dir}`
    if (input.sort === 'CommunityRating') orderSql = `COALESCE(i.rating, -1) ${dir}, i.sort_title ASC`
    else if (input.sort === 'ProductionYear') orderSql = `COALESCE(i.year, 0) ${dir}, i.sort_title ASC`
    else if (input.sort === 'SortName') orderSql = `i.sort_title ${input.ascending === false ? 'DESC' : 'ASC'}`
    else if (input.sort === 'DatePlayed' || mode === 'history' || mode === 'resume') {
      orderSql = `COALESCE(p.last_played_at, i.updated_at) ${dir}`
    }

    const totalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS c FROM items i LEFT JOIN playback_state p ON p.item_id = i.id ${whereSql}`,
      )
      .get(...params) as { c: number }

    const limit = mode === 'home' ? 24 : pageSize
    const rows = this.db
      .prepare(
        `SELECT i.*, p.resume_sec, p.played, p.favorite, p.play_count, p.last_played_at,
                v.is_online, v.storage_kind, v.label AS volume_label, v.last_mount_root,
                CASE WHEN f.file_only=1 THEN '' ELSE f.rel_path END AS folder_rel_path, s.title AS series_title
         FROM items i
         JOIN folders f ON f.id = i.folder_id
         JOIN volumes v ON v.id = i.volume_id
         LEFT JOIN playback_state p ON p.item_id = i.id
         LEFT JOIN items s ON s.id = i.parent_id
         ${whereSql}
         ORDER BY ${orderSql}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, input.offset) as ItemRow[]

    // Group multi-version movies/videos when browsing top-level.
    const seenGroups = new Set<string>()
    const deduped: ItemRow[] = []
    for (const r of rows) {
      if (r.version_group_id && r.item_type !== 'Episode' && r.item_type !== 'Series') {
        const k = `${r.folder_id}|${r.version_group_id}`
        if (seenGroups.has(k)) continue
        seenGroups.add(k)
      }
      deduped.push(r)
    }

    const resumeRows =
      mode === 'home'
        ? (this.db
            .prepare(
              `SELECT i.*, p.resume_sec, p.played, p.favorite, p.play_count, p.last_played_at,
                      v.is_online, v.storage_kind, v.label AS volume_label, v.last_mount_root,
                      CASE WHEN f.file_only=1 THEN '' ELSE f.rel_path END AS folder_rel_path, s.title AS series_title
               FROM items i
               JOIN folders f ON f.id = i.folder_id
               JOIN volumes v ON v.id = i.volume_id
               JOIN playback_state p ON p.item_id = i.id
               LEFT JOIN items s ON s.id = i.parent_id
               WHERE p.resume_sec > 0 AND COALESCE(p.played, 0) = 0
               ORDER BY COALESCE(p.last_played_at, i.updated_at) DESC
               LIMIT 16`,
            )
            .all() as ItemRow[])
        : []

    return {
      views,
      items: deduped.map((r) => this.rowToMovie(r)),
      resume: resumeRows.map((r) => this.rowToMovie(r)),
      total: totalRow.c,
    }
  }

  listSeasons(seriesId: string): Season[] {
    const rows = this.db
      .prepare(`SELECT * FROM seasons WHERE series_id = ? ORDER BY season_number ASC`)
      .all(seriesId) as { id: string; season_number: number; name: string; overview: string }[]
    const countStmt = this.db.prepare(
      `SELECT COUNT(*) AS c FROM items ep LEFT JOIN playback_state p ON p.item_id = ep.id
       WHERE ep.parent_id = ? AND ep.season_number = ? AND COALESCE(p.played, 0) = 0`,
    )
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      overview: s.overview || undefined,
      indexNumber: s.season_number,
      unplayedCount: (countStmt.get(seriesId, s.season_number) as { c: number }).c,
    }))
  }

  listEpisodes(seriesId: string, seasonId?: string): ItemRow[] {
    if (seasonId) {
      const sea = this.db
        .prepare(`SELECT season_number FROM seasons WHERE id = ? AND series_id = ?`)
        .get(seasonId, seriesId) as { season_number: number } | undefined
      if (sea) {
        return this.db
          .prepare(
            `SELECT i.*, p.resume_sec, p.played, p.favorite, p.play_count, p.last_played_at,
                    v.is_online, v.storage_kind, v.label AS volume_label, v.last_mount_root,
                    CASE WHEN f.file_only=1 THEN '' ELSE f.rel_path END AS folder_rel_path, s.title AS series_title
             FROM items i
             JOIN folders f ON f.id = i.folder_id
             JOIN volumes v ON v.id = i.volume_id
             LEFT JOIN playback_state p ON p.item_id = i.id
             LEFT JOIN items s ON s.id = i.parent_id
             WHERE i.parent_id = ? AND i.season_number = ?
             ORDER BY i.episode_number ASC, i.sort_title ASC`,
          )
          .all(seriesId, sea.season_number) as ItemRow[]
      }
    }
    return this.db
      .prepare(
        `SELECT i.*, p.resume_sec, p.played, p.favorite, p.play_count, p.last_played_at,
                v.is_online, v.storage_kind, v.label AS volume_label, v.last_mount_root,
                CASE WHEN f.file_only=1 THEN '' ELSE f.rel_path END AS folder_rel_path, s.title AS series_title
         FROM items i
         JOIN folders f ON f.id = i.folder_id
         JOIN volumes v ON v.id = i.volume_id
         LEFT JOIN playback_state p ON p.item_id = i.id
         LEFT JOIN items s ON s.id = i.parent_id
         WHERE i.parent_id = ?
         ORDER BY COALESCE(i.season_number, 999) ASC, COALESCE(i.episode_number, 999) ASC, i.sort_title ASC`,
      )
      .all(seriesId) as ItemRow[]
  }

  detail(itemId: string): MediaDetail {
    const row = this.getItemRow(itemId)
    if (!row) throw new UserError('条目不存在。')
    const movie = this.rowToMovie(row)
    const peopleRows = this.db
      .prepare(`SELECT person_id, name, role, kind, image_path FROM people WHERE item_id = ? ORDER BY ord ASC`)
      .all(itemId) as { person_id: string; name: string; role: string; kind: string; image_path: string | null }[]
    const seasons = row.item_type === 'Series' ? this.listSeasons(itemId) : []
    let nextEpisode: Movie | undefined
    if (row.item_type === 'Series') {
      const eps = this.listEpisodes(itemId)
      const resumed = eps.find((e) => (e.resume_sec ?? 0) > 0 && e.played !== 1)
      const unplayed = eps.find((e) => e.played !== 1)
      const picked = resumed ?? unplayed ?? eps[0]
      if (picked) nextEpisode = this.rowToMovie(picked)
    }

    let mediaInfo: MediaInfo | undefined
    let otherVersions: MediaInfo[] | undefined
    if (row.item_type !== 'Series') {
      const absPath = this.getAbsoluteItemPath(row)
      let cached: MediaInfo | undefined
      if (row.media_info_json) {
        try { cached = JSON.parse(row.media_info_json) as MediaInfo } catch {}
      }
      mediaInfo = {
        ...(cached ?? {}),
        sourceId: row.id,
        path: absPath,
        audio: cached?.audio ?? [],
        subtitles: cached?.subtitles ?? [],
        size: row.file_size ?? undefined,
      }
      if (row.version_group_id) {
        const peers = this.db
          .prepare(
            `SELECT i.*, v.last_mount_root, CASE WHEN f.file_only=1 THEN '' ELSE f.rel_path END AS folder_rel_path
             FROM items i JOIN folders f ON f.id = i.folder_id JOIN volumes v ON v.id = i.volume_id
             WHERE i.folder_id = ? AND i.version_group_id = ? AND i.id != ?`,
          )
          .all(row.folder_id, row.version_group_id, row.id) as ItemRow[]
        if (peers.length > 0) {
          otherVersions = peers.map((p) => ({
            sourceId: p.id,
            path: this.getAbsoluteItemPath(p),
            audio: [],
            subtitles: [],
            size: p.file_size ?? undefined,
          }))
        }
      }
    } else {
      const absPath = this.getAbsoluteItemPath(row)
      mediaInfo = {
        path: absPath,
        audio: [],
        subtitles: [],
      }
    }

    return {
      ...movie,
      people: peopleRows.map((p) => ({
        id: p.person_id,
        name: p.name,
        role: p.role || undefined,
        type: p.kind || undefined,
        imageTag: p.image_path ?? undefined,
      })),
      seasons,
      nextEpisode,
      dateCreated: row.date_created,
      mediaInfo,
      otherVersions,
    }
  }

  private ensureState(itemId: string) {
    this.db
      .prepare(`INSERT OR IGNORE INTO playback_state (item_id) VALUES (?)`)
      .run(itemId)
  }

  setPlayed(itemId: string, played: boolean) {
    const row = this.getItemRow(itemId)
    if (!row) throw new UserError('条目不存在。')
    const now = new Date().toISOString()
    this.transaction(() => {
      this.ensureState(itemId)
      this.db
        .prepare(
          `UPDATE playback_state SET played = ?, resume_sec = CASE WHEN ? = 1 THEN 0 ELSE resume_sec END, last_played_at = ? WHERE item_id = ?`,
        )
        .run(played ? 1 : 0, played ? 1 : 0, now, itemId)
      if (row.item_type === 'Series') {
        const eps = this.db.prepare(`SELECT id FROM items WHERE parent_id = ?`).all(itemId) as { id: string }[]
        for (const ep of eps) {
          this.ensureState(ep.id)
          this.db
            .prepare(
              `UPDATE playback_state SET played = ?, resume_sec = CASE WHEN ? = 1 THEN 0 ELSE resume_sec END, last_played_at = ? WHERE item_id = ?`,
            )
            .run(played ? 1 : 0, played ? 1 : 0, now, ep.id)
        }
      }
    })
  }

  setFavorite(itemId: string, favorite: boolean) {
    this.ensureState(itemId)
    this.db
      .prepare(`UPDATE playback_state SET favorite = ? WHERE item_id = ?`)
      .run(favorite ? 1 : 0, itemId)
  }

  updateProgress(itemId: string, resumeSec: number, durationSec?: number) {
    const now = new Date().toISOString()
    this.ensureState(itemId)
    const safeResume = Number.isFinite(resumeSec) ? Math.max(0, resumeSec) : 0
    const finished = durationSec && durationSec > 0 && safeResume >= durationSec * 0.92
    this.db
      .prepare(
        `UPDATE playback_state SET resume_sec = ?, played = CASE WHEN ? = 1 THEN 1 ELSE played END, play_count = play_count + CASE WHEN ? = 1 THEN 1 ELSE 0 END, last_played_at = ? WHERE item_id = ?`,
      )
      .run(finished ? 0 : safeResume, finished ? 1 : 0, finished ? 1 : 0, now, itemId)
    if (durationSec && Number.isFinite(durationSec) && durationSec > 0) {
      this.db.prepare(`UPDATE items SET duration_sec = ? WHERE id = ?`).run(durationSec, itemId)
    }
  }

  updateMetadata(input: MetadataUpdate) {
    const row = this.getItemRow(input.id)
    if (!row) throw new UserError('条目不存在。')
    const sortTitle = input.name.replace(/^(?:the|a|an)\s+/i, '').trim().toLowerCase() || input.name.toLowerCase()
    this.db
      .prepare(
        `UPDATE items SET title = ?, sort_title = ?, original_title = ?, overview = ?, year = ?, scrape_status = 'manual', updated_at = ? WHERE id = ?`,
      )
      .run(
        input.name,
        sortTitle,
        input.originalTitle,
        input.overview,
        input.productionYear ?? null,
        new Date().toISOString(),
        input.id,
      )
  }

  makeItemId(prefix = 'itm') {
    return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`
  }

  resolveSafeImagePath(itemId: string, kind: 'Primary' | 'Backdrop', imagesRoot: string): string | null {
    const row = this.db
      .prepare(`SELECT poster_path, backdrop_path FROM items WHERE id = ?`)
      .get(itemId) as { poster_path: string | null; backdrop_path: string | null } | undefined
    if (!row) return null
    const rel = kind === 'Primary' ? row.poster_path : row.backdrop_path
    if (!rel) return null
    return join(imagesRoot, rel)
  }

  resolvePersonImage(personId: string): string | null {
    const row = this.db
      .prepare(`SELECT image_path FROM people WHERE person_id = ? AND image_path IS NOT NULL LIMIT 1`)
      .get(personId) as { image_path: string | null } | undefined
    return row?.image_path ?? null
  }

  setPersonImagePath(personId: string, relPath: string): void {
    this.db
      .prepare(`UPDATE people SET image_path = ? WHERE person_id = ?`)
      .run(relPath, personId)
  }

  applyScrapeMetadata(itemId: string, meta: {
    title?: string
    originalTitle?: string
    overview?: string
    year?: number
    rating?: number
    genres?: string[]
    tmdbId?: string
    imdbId?: string
    durationSec?: number
    posterPath?: string
    backdropPath?: string
    scrapeStatus?: 'pending' | 'matched' | 'manual' | 'failed' | 'local-only'
  }) {
    const row = this.getItemRow(itemId)
    if (!row) return
    const title = meta.title?.trim() || row.title
    const sortTitle = title.replace(/^(?:the|a|an)\s+/i, '').trim().toLowerCase() || title.toLowerCase()
    this.db
      .prepare(
        `UPDATE items SET title = ?, sort_title = ?, original_title = COALESCE(?, original_title), overview = COALESCE(?, overview), year = COALESCE(?, year), rating = COALESCE(?, rating), genres_json = COALESCE(?, genres_json), tmdb_id = COALESCE(?, tmdb_id), imdb_id = COALESCE(?, imdb_id), duration_sec = CASE WHEN ? > 0 THEN ? ELSE duration_sec END, poster_path = COALESCE(?, poster_path), backdrop_path = COALESCE(?, backdrop_path), scrape_status = COALESCE(?, scrape_status), updated_at = ? WHERE id = ?`,
      )
      .run(
        title,
        sortTitle,
        meta.originalTitle?.trim() || null,
        meta.overview?.trim() || null,
        meta.year ?? null,
        meta.rating ?? null,
        meta.genres?.length ? JSON.stringify(meta.genres) : null,
        meta.tmdbId ?? null,
        meta.imdbId ?? null,
        meta.durationSec ?? 0,
        meta.durationSec ?? 0,
        meta.posterPath ?? null,
        meta.backdropPath ?? null,
        meta.scrapeStatus ?? null,
        new Date().toISOString(),
        itemId,
      )
  }

  clearIdentification(itemId: string) {
    this.db
      .prepare(`UPDATE items SET tmdb_id = NULL, imdb_id = NULL, scrape_status = 'pending', updated_at = ? WHERE id = ?`)
      .run(new Date().toISOString(), itemId)
  }

  replacePeople(itemId: string, people: { id: string; name: string; role?: string; type?: string; profilePath?: string }[], inTransaction = false) {
    const replace = () => {
      this.db.prepare(`DELETE FROM people WHERE item_id = ?`).run(itemId)
      const ins = this.db.prepare(`INSERT INTO people (item_id, person_id, name, role, kind, image_path, ord) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      people.forEach((p, idx) => {
        ins.run(itemId, p.id, p.name, p.role ?? '', p.type ?? 'Actor', p.profilePath ?? null, idx)
      })
    }
    if (inTransaction) replace()
    else this.transaction(replace)
  }

  // Explicit language refresh changes only title and synopsis. Missing translated
  // data never clears useful text or rewrites credits, genres, IDs or artwork.
  applyLocalizedText(itemId: string, text: { title?: string; overview?: string }) {
    const row = this.getItemRow(itemId)
    if (!row || ['manual', 'local-only'].includes(row.scrape_status)) return
    const title = text.title?.trim()
    const sortTitle = title?.replace(/^(?:the|a|an)\s+/i, '').trim().toLowerCase() || title?.toLowerCase()
    this.db.prepare(`UPDATE items SET title = COALESCE(?, title), sort_title = COALESCE(?, sort_title), overview = COALESCE(?, overview), scrape_status = CASE WHEN item_type = 'Episode' THEN 'matched' ELSE scrape_status END, updated_at = ? WHERE id = ?`)
      .run(title || null, sortTitle || null, text.overview?.trim() || null, new Date().toISOString(), itemId)
  }

  upsertSeasonMeta(seriesId: string, seasonNumber: number, name: string, overview: string) {
    const id = deterministicId('sea', `${seriesId}:s${seasonNumber}`)
    this.db
      .prepare(
        `INSERT INTO seasons (id, series_id, season_number, name, overview) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(series_id, season_number) DO UPDATE SET name = COALESCE(NULLIF(excluded.name, ''), seasons.name), overview = COALESCE(NULLIF(excluded.overview, ''), seasons.overview)`,
      )
      .run(id, seriesId, seasonNumber, name.trim() || this.listSeasons(seriesId).find((s) => s.indexNumber === seasonNumber)?.name || (seasonNumber === 0 ? '特别篇' : `第 ${seasonNumber} 季`), overview.trim())
  }

  updateMediaInfo(itemId: string, info: MediaInfo, durationSec?: number) {
    this.db
      .prepare(`UPDATE items SET media_info_json = ?, duration_sec = CASE WHEN ? > 0 THEN ? ELSE duration_sec END, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(info), durationSec ?? 0, durationSec ?? 0, new Date().toISOString(), itemId)
  }

  enqueueScrapeJob(itemId: string) {
    this.db
      .prepare(
        `INSERT INTO scrape_jobs (item_id, state, attempts, last_error, updated_at) VALUES (?, 'queued', 0, NULL, ?)
         ON CONFLICT(item_id) DO UPDATE SET state = 'queued', last_error = NULL, updated_at = excluded.updated_at WHERE scrape_jobs.state NOT IN ('queued', 'running')`,
      )
      .run(itemId, new Date().toISOString())
  }

  enqueuePendingScrapeItems(folderId?: string): number {
    const where = folderId
      ? `WHERE i.folder_id = ? AND i.item_type IN ('Movie', 'Series', 'Video') AND i.scrape_status IN ('pending', 'failed') AND v.is_online = 1 AND v.storage_kind != 'cloud-mount'`
      : `WHERE i.item_type IN ('Movie', 'Series', 'Video') AND i.scrape_status IN ('pending', 'failed') AND v.is_online = 1 AND v.storage_kind != 'cloud-mount'`
    const rows = folderId
      ? (this.db.prepare(`SELECT i.id FROM items i JOIN volumes v ON v.id = i.volume_id ${where}`).all(folderId) as { id: string }[])
      : (this.db.prepare(`SELECT i.id FROM items i JOIN volumes v ON v.id = i.volume_id ${where}`).all() as { id: string }[])
    this.transaction(() => {
      for (const r of rows) this.enqueueScrapeJob(r.id)
    })
    return rows.length
  }

  claimQueuedScrapeJobs(limit: number): string[] {
    const rows = this.db.prepare(`SELECT item_id FROM scrape_jobs WHERE state = 'queued' ORDER BY updated_at ASC LIMIT ?`).all(limit) as { item_id: string }[]
    const now = new Date().toISOString()
    this.transaction(() => {
      const upd = this.db.prepare(`UPDATE scrape_jobs SET state = 'running', attempts = attempts + 1, updated_at = ? WHERE item_id = ?`)
      for (const r of rows) upd.run(now, r.item_id)
    })
    return rows.map((r) => r.item_id)
  }

  setScrapeJobState(itemId: string, state: 'queued' | 'running' | 'done' | 'failed', error?: string) {
    this.db
      .prepare(
        `INSERT INTO scrape_jobs (item_id, state, attempts, last_error, updated_at) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET state = excluded.state, last_error = excluded.last_error, updated_at = excluded.updated_at`,
      )
      .run(itemId, state, error ?? null, new Date().toISOString())
  }

  deleteScrapeJob(itemId: string) {
    this.db.prepare(`DELETE FROM scrape_jobs WHERE item_id = ?`).run(itemId)
  }

  retryFailedScrapeJobs(): number {
    const res = this.db
      .prepare(`UPDATE scrape_jobs SET state = 'queued', last_error = NULL, updated_at = ? WHERE state = 'failed'`)
      .run(new Date().toISOString())
    return Number(res.changes ?? 0)
  }

  scrapeStatusCounts(): { queued: number; running: number; done: number; failed: number } {
    const rows = this.db
      .prepare(`SELECT state, COUNT(*) AS c FROM scrape_jobs GROUP BY state`)
      .all() as { state: string; c: number }[]
    const out = { queued: 0, running: 0, done: 0, failed: 0 }
    for (const r of rows) {
      if (r.state in out) out[r.state as keyof typeof out] = r.c
    }
    return out
  }
}
