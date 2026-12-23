import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import { LocalLibraryDb } from '../src/main/local/db'
import { scanFolder } from '../src/main/local/scanner'
import { LocalLibraryProvider } from '../src/main/providers/local'
import { setVolumeDetectorForTest } from '../src/main/local/volumes'

const temps: string[] = []
function makeTemp(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

afterEach(() => {
  setVolumeDetectorForTest(null)
  while (temps.length > 0) {
    rmSync(temps.pop()!, { recursive: true, force: true })
  }
})

describe('local db and scanner', () => {
  it('preserves playback state, favorite, and items across offline disconnect and drive remap', async () => {
    const db = new LocalLibraryDb(':memory:')
    try {
      db.upsertVolume({
        id: 'vol:USB-1',
        storageKind: 'removable',
        volumeSerial: '11112222',
        volumeGuid: '\\\\?\\Volume{11111111-2222-3333-4444-555555555555}\\',
        label: 'ExtHDD',
        lastMountRoot: 'G:\\',
        isOnline: true,
      })
      const folder = db.addFolder({
        displayName: 'Movies',
        volumeId: 'vol:USB-1',
        relPath: 'Videos\\Movies',
        contentKind: 'Movie',
        storageKind: 'removable',
      })
      const { id } = db.upsertItem({
        folderId: folder.id,
        itemType: 'Movie',
        volumeId: 'vol:USB-1',
        relPath: 'Interstellar.2014.mkv',
        title: 'Interstellar',
        sortTitle: 'interstellar',
        year: 2014,
      })
      db.updateProgress(id, 420, 1000)
      db.setFavorite(id, true)

      // Drive unplugged
      const offline = db.syncVolumes([])
      expect(offline.offlineFolders).toBe(1)
      const offlineCat = db.browse({ library: '', search: '', offset: 0, mode: 'library' })
      expect(offlineCat.items).toHaveLength(1)
      expect(offlineCat.items[0].offline).toBe(true)
      expect(offlineCat.items[0].resume).toBe(420)
      expect(offlineCat.items[0].favorite).toBe(true)

      // Scanning offline folder must skip and never delete items
      const scanRes = await scanFolder(db, db.getFolder(folder.id)!)
      expect(scanRes.skippedOffline).toBe(1)
      expect(scanRes.removed).toBe(0)

      // Drive plugged back in as H:\
      const online = db.syncVolumes([
        {
          drive: 'H:\\',
          label: 'ExtHDD',
          fs: 'NTFS',
          driveType: 3,
          busType: 'USB',
          serial: '1111-2222',
          guid: '\\\\?\\Volume{11111111-2222-3333-4444-555555555555}\\',
        },
      ])
      expect(online.onlineFolders).toBe(1)
      expect(online.remapped).toHaveLength(1)
      expect(online.remapped[0].to).toBe('H:\\')
      const restored = db.detail(id)
      expect(restored.offline).toBe(false)
      expect(restored.mediaInfo?.path).toBe('H:\\Videos\\Movies\\Interstellar.2014.mkv')
      expect(restored.resume).toBe(420)
      expect(restored.favorite).toBe(true)
    } finally {
      db.close()
    }
  })

  it('scans movies and grouped series incrementally without reading video headers', async () => {
    const mediaRoot = makeTemp('adol-media-')
    const dataRoot = makeTemp('adol-data-')
    const showDir = join(mediaRoot, 'MyShow', 'Season 01')
    mkdirSync(showDir, { recursive: true })
    writeFileSync(join(mediaRoot, 'Sample.2025.1080p.mkv'), 'not-a-real-header')
    writeFileSync(join(showDir, 'MyShow.S01E01.Pilot.mp4'), 'ep1')
    writeFileSync(join(showDir, 'MyShow.S01E02.Next.mp4'), 'ep2')

    setVolumeDetectorForTest(async () => [
      {
        drive: mediaRoot.slice(0, 3),
        label: 'TestDisk',
        fs: 'NTFS',
        driveType: 3,
        busType: 'NVMe',
        serial: 'AAAA',
        guid: '',
      },
    ])

    const provider = new LocalLibraryProvider(dataRoot, () => true)
    try {
      const { folder, scan } = await provider.addFolder({ path: mediaRoot, contentKind: 'Mixed' })
      expect(scan.added).toBe(3)
      const cat = await provider.browse({ library: folder.id, search: '', offset: 0, mode: 'library' })
      expect(cat.items.map((i) => i.type).sort()).toEqual(['Movie', 'Series'])

      // Second incremental scan finds zero changes
      const second = await provider.scan(folder.id)
      expect(second.added).toBe(0)
      expect(second.updated).toBe(0)
      expect(second.removed).toBe(0)

      // Remove one episode and verify cleanup
      rmSync(join(showDir, 'MyShow.S01E02.Next.mp4'))
      const third = await provider.scan(folder.id)
      expect(third.removed).toBe(1)
    } finally {
      provider.close()
    }
  })

  it('builds subfolder tree from nested media items and filters browse by subPath', async () => {
    const dataRoot = makeTemp('adol-sub-data-')
    const mediaRoot = makeTemp('adol-sub-media-')
    const filmDir = join(mediaRoot, 'Films', '186.Barry.Lyndon.1975.1080p')
    const clipDir = join(mediaRoot, '2018', 'LGD')
    const emptyDir = join(mediaRoot, '字幕保存')
    mkdirSync(filmDir, { recursive: true })
    mkdirSync(clipDir, { recursive: true })
    mkdirSync(emptyDir, { recursive: true })
    writeFileSync(join(filmDir, 'Barry.Lyndon.1975.1080p.mkv'), 'x')
    writeFileSync(join(clipDir, 'clip1.mp4'), 'x')
    writeFileSync(join(clipDir, 'clip2.mp4'), 'x')
    writeFileSync(join(emptyDir, 'readme.txt'), 'not a video')

    setVolumeDetectorForTest(async () => [
      {
        drive: mediaRoot.slice(0, 3),
        label: 'TestDisk',
        fs: 'NTFS',
        driveType: 3,
        busType: 'NVMe',
        serial: 'AAAA',
        guid: '',
      },
    ])

    const provider = new LocalLibraryProvider(dataRoot, () => true)
    try {
      const { folder } = await provider.addFolder({ path: mediaRoot, contentKind: 'Mixed' })
      const rootCat = await provider.browse({ library: '', search: '', offset: 0, mode: 'library' })
      expect(rootCat.total).toBe(3)
      expect(rootCat.views).toHaveLength(1)
      expect(rootCat.views[0].children?.map((c) => c.name)).toEqual(['2018', 'Films'])
      expect(rootCat.views[0].children?.[0].itemCount).toBe(2)
      expect(rootCat.views[0].children?.[0].children?.map((c) => c.name)).toEqual(['LGD'])
      // Single-movie wrapper dir collapses into Films
      expect(rootCat.views[0].children?.[1].itemCount).toBe(1)
      expect(rootCat.views[0].children?.[1].children).toBeUndefined()

      // Filtering by subfolder returns only videos under that subfolder
      const clips = await provider.browse({ library: folder.id, subPath: '2018', search: '', offset: 0, mode: 'library' })
      expect(clips.total).toBe(2)
      expect(clips.items.every((i) => i.type === 'Video')).toBe(true)
      const films = await provider.browse({ library: folder.id, subPath: 'Films', search: '', offset: 0, mode: 'library' })
      expect(films.total).toBe(1)
      expect(films.items[0].type).toBe('Movie')
    } finally {
      provider.close()
    }
  })

  it('prefers Backdrop for movie artwork while keeping posterId for vertical poster walls', () => {
    const db = new LocalLibraryDb(':memory:')
    try {
      db.upsertVolume({ id: 'fixed:b', storageKind: 'fixed', volumeSerial: null, volumeGuid: null, label: 'B', lastMountRoot: 'C:\\', isOnline: true })
      const folder = db.addFolder({ displayName: 'F', volumeId: 'fixed:b', relPath: 'Films', contentKind: 'Movie', storageKind: 'fixed' })
      const { id } = db.upsertItem({
        folderId: folder.id,
        itemType: 'Movie',
        volumeId: 'fixed:b',
        relPath: 'Barry.mkv',
        title: 'Barry',
        sortTitle: 'barry',
        posterPath: 'posters/b.jpg',
        backdropPath: 'backdrops/b.jpg',
      })
      const detail = db.detail(id)
      expect(detail.image).toBe('Backdrop')
      expect(detail.posterId).toBe(id)

      const { id: epId } = db.upsertItem({
        folderId: folder.id,
        itemType: 'Episode',
        volumeId: 'fixed:b',
        relPath: 'Show/S01E01.mkv',
        title: 'Ep1',
        sortTitle: 'ep1',
        posterPath: 'posters/e.jpg',
        backdropPath: 'backdrops/e.jpg',
      })
      expect(db.detail(epId).image).toBe('Primary')
    } finally {
      db.close()
    }
  })

  it('renames and deletes real local files while syncing sidecars and DB rows', async () => {
    const dataRoot = makeTemp('adol-fs-data-')
    const mediaRoot = makeTemp('adol-fs-media-')
    const moviePath = join(mediaRoot, 'OldName.2024.mkv')
    const nfoPath = join(mediaRoot, 'OldName.2024.nfo')
    const subPath = join(mediaRoot, 'OldName.2024.zh.srt')
    writeFileSync(moviePath, 'video-bytes')
    writeFileSync(nfoPath, '<movie/>')
    writeFileSync(subPath, '1\n00:00:00,000 --> 00:00:01,000\nhi')

    setVolumeDetectorForTest(async () => [
      {
        drive: mediaRoot.slice(0, 3),
        label: 'TestDisk',
        fs: 'NTFS',
        driveType: 3,
        busType: 'NVMe',
        serial: 'AAAA',
        guid: '',
      },
    ])

    const trashed: string[] = []
    const provider = new LocalLibraryProvider(dataRoot, () => true, {
      trashItem: async (p) => {
        trashed.push(p)
        rmSync(p, { recursive: true, force: true })
      },
    })
    try {
      const { folder } = await provider.addFolder({ path: mediaRoot, contentKind: 'Mixed' })
      const cat = await provider.browse({ library: folder.id, search: '', offset: 0, mode: 'library' })
      expect(cat.items).toHaveLength(1)
      const itemId = cat.items[0].id

      // Reject path traversal and illegal chars
      expect(() => provider.renameItemFile(itemId, '../escape')).toThrow()
      expect(() => provider.renameItemFile(itemId, 'bad:name')).toThrow()

      // Rename preserving extension + syncing sidecar NFO and SRT
      const renamed = provider.renameItemFile(itemId, 'NewName.2024')
      expect(renamed.name).toBe('NewName.2024.mkv')
      expect(existsSync(moviePath)).toBe(false)
      expect(existsSync(nfoPath)).toBe(false)
      expect(existsSync(subPath)).toBe(false)
      expect(existsSync(join(mediaRoot, 'NewName.2024.mkv'))).toBe(true)
      expect(existsSync(join(mediaRoot, 'NewName.2024.nfo'))).toBe(true)
      expect(existsSync(join(mediaRoot, 'NewName.2024.zh.srt'))).toBe(true)

      const info = provider.itemFileInfo(itemId)
      expect(info.name).toBe('NewName.2024')
      expect(info.ext).toBe('.mkv')

      // Delete moves real file to trash and removes DB row
      await provider.deleteItemFile(itemId)
      expect(trashed).toEqual([join(mediaRoot, 'NewName.2024.mkv')])
      expect(existsSync(join(mediaRoot, 'NewName.2024.mkv'))).toBe(false)
      const after = await provider.browse({ library: folder.id, search: '', offset: 0, mode: 'library' })
      expect(after.total).toBe(0)
    } finally {
      provider.close()
    }
  })
})
