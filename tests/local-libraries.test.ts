import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { LocalLibraryDb } from '../src/main/local/db'
import { LocalLibraryProvider } from '../src/main/providers/local'

const browse = (db: LocalLibraryDb, library: string, subPath?: string) =>
  db.browse({ library, subPath, search: '', offset: 0, mode: 'library' })

it('adds groups to an existing database without changing physical/item IDs and survives reopen, rename, move and dissolve', () => {
  const root = mkdtempSync(join(tmpdir(), 'adol-groups-'))
  const path = join(root, 'old.db')
  let db = new LocalLibraryDb(path)
  try {
    db.upsertVolume({ id: 'volume', storageKind: 'fixed', label: 'Disk', lastMountRoot: root })
    const add = (name: string) => db.addFolder({
      volumeId: 'volume', displayName: name, storageKind: 'fixed', relPath: name, contentKind: 'Movie',
    })
    const a = add('A'), b = add('B'), c = add('C')
    const movie = (folderId: string, title: string) => db.upsertItem({
      folderId, volumeId: 'volume', title, sortTitle: title, itemType: 'Movie', relPath: 'Films/' + title + '.mkv',
      overview: 'existing metadata',
    }).id
    const a1 = movie(a.id, 'a1'), b1 = movie(b.id, 'a1'), c1 = movie(c.id, 'c1')
    db.setFavorite(a1, true)
    db.updateProgress(a1, 40, 200)
    db.close()
    // Emulate the schema just before named libraries existed.
    const legacy = new DatabaseSync(path)
    legacy.exec('DROP TABLE local_library_members; DROP TABLE local_libraries;')
    legacy.close()
    db = new LocalLibraryDb(path)
    expect(db.listViews().map(v => v.id)).toEqual([a.id,b.id,c.id])
    const first = db.createLibrary('电影')
    db.updateFolder({ id: a.id, libraryId: first.id })
    db.updateFolder({ id: b.id, libraryId: first.id })
    expect(db.listViews()[0].children?.map(v => v.id)).toEqual([a.id,b.id])
    expect(db.listViews()[0].itemCount).toBe(2)
    expect(browse(db, first.id).items.map(i => i.id).sort()).toEqual([a1,b1].sort())
    expect(browse(db, a.id, 'Films').items.map(i => i.id)).toEqual([a1])
    expect(browse(db, b.id, 'Films').items.map(i => i.id)).toEqual([b1])
    expect(a1).not.toBe(b1)
    expect(browse(db, c.id).items.map(i => i.id)).toEqual([c1])
    expect(() => db.updateFolder({ id: a.id, libraryId: 'missing' })).toThrow()
    expect(() => add('a/sub')).toThrow(/重叠/)
    db.close()
    db = new LocalLibraryDb(path)
    expect(db.listFolders().find(f => f.id === a.id)?.libraryId).toBe(first.id)
    db.renameLibrary(first.id, '混合电影')
    expect(db.listViews()[0].name).toBe('混合电影')
    const second = db.createLibrary('其他')
    db.updateFolder({ id: b.id, libraryId: second.id })
    expect(browse(db, first.id).items.map(i => i.id)).toEqual([a1])
    expect(browse(db, second.id).items.map(i => i.id)).toEqual([b1])
    db.removeLibrary(first.id)
    expect(db.listFolders().find(f => f.id === a.id)?.libraryId).toBeUndefined()
    expect(browse(db, a.id).items[0]).toMatchObject({ id: a1, favorite: true, resume: 40 })
    expect(db.getItemRow(a1)?.overview).toBe('existing metadata')
    db.removeFolder(b.id)
    expect(browse(db, second.id).items).toHaveLength(0)
    expect(db.libraryRootIds(second.id).size).toBe(0)
  } finally { db.close(); rmSync(root, { recursive: true, force: true }) }
})

it('scans just the selected named media library across its members', async () => {
  const root = mkdtempSync(join(tmpdir(), 'adol-group-scan-'))
  const provider = new LocalLibraryProvider(join(root, 'db'))
  try {
    const lib = provider.createLibrary('Movies')
    const paths = ['A', 'B', 'C'].map(name => { const p = join(root,name); mkdirSync(p); return p })
    await provider.addFolder({ path: paths[0], libraryId: lib.id })
    await provider.addFolder({ path: paths[1], libraryId: lib.id })
    const outsider = (await provider.addFolder({ path: paths[2] })).folder
    for (const [index,p] of paths.entries()) writeFileSync(join(p, 'Movie' + index + '.mkv'), 'fixture')
    expect((await provider.scanLibrary(lib.id)).added).toBe(2)
    expect((await provider.browse({ library: lib.id, search:'', offset:0 })).items).toHaveLength(2)
    expect((await provider.browse({ library: outsider.id, search:'', offset:0 })).items).toHaveLength(0)
  } finally { provider.close(); rmSync(root,{recursive:true,force:true}) }
})
