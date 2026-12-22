import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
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
})
