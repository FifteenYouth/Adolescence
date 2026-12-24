import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { allowOrdinarySecondary, explicitVideoPaths, extractVideoArgsFromArgv, hasShellFileIntent } from '../src/main/local/folder-queue'
import { LocalLibraryProvider } from '../src/main/providers/local'
import { openedFilesLibraryId } from '../src/main/local/db'

it('keeps explicit dev multi-launch for ordinary app invocation without stealing active playback on stale file intent', () => {
  const cwd = process.cwd()
  const app = join(cwd, 'app')
  expect(hasShellFileIntent(['electron', app, '--no-sandbox'], cwd, app)).toBe(false)
  expect(hasShellFileIntent(['electron', '.', '--no-sandbox'], cwd, cwd)).toBe(false)
  expect(hasShellFileIntent(['electron', app, 'missing.mp4'], cwd, app)).toBe(true)
  expect(hasShellFileIntent(['electron', app, 'unsupported.txt'], cwd, app)).toBe(true)
  expect(allowOrdinarySecondary(true, 'multi', false)).toBe(true)
  expect(allowOrdinarySecondary(true, 'multi', true)).toBe(false)
  expect(allowOrdinarySecondary(true, 'single', false)).toBe(false)
  expect(allowOrdinarySecondary(false, 'multi', false)).toBe(false)
})

it('passes only real explicit video arguments, without expanding a directory or sibling files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'adolescence-association-'))
  try {
    writeFileSync(join(dir, 'a.mkv'), 'fixture')
    writeFileSync(join(dir, 'b.mp4'), 'fixture')
    mkdirSync(join(dir, 'folder.mkv'))
    writeFileSync(join(dir, 'notes.txt'), 'not a video')
    const args = extractVideoArgsFromArgv(['Adolescence.exe', '--flag', 'b.mp4', 'a.mkv', 'b.mp4', 'missing.mp4', 'folder.mkv', 'notes.txt'])
    expect((await explicitVideoPaths(args, dir)).map(p => p.split(/[\\/]/).at(-1))).toEqual(['b.mp4', 'a.mkv'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

it('records just the opened file, persists playback, adopts its stable row when explicitly adding a folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'adolescence-association-db-'))
  const cache = join(dir, 'cache')
  const media = join(dir, 'media')
  mkdirSync(media)
  const video = join(media, 'Example.2023.mp4')
  const sibling = join(media, 'Other.mkv')
  writeFileSync(video, 'fixture')
  writeFileSync(sibling, 'fixture')
  let provider = new LocalLibraryProvider(cache, () => true)
  try {
    const source = await provider.openExplicitFiles([video, video])
    expect(source).toBeDefined()
    expect(source!.url).toBe(video)
    expect((await source!.lineup!()).map(e => e.key)).toEqual([video])
    expect(provider.db.listFolders()).toHaveLength(0)
    const all = await provider.browse({ library: openedFilesLibraryId, search: '', offset: 0 })
    expect(all.items).toHaveLength(1)
    const id = source!.itemId!
    provider.db.updateProgress(id, 42, 100)
    provider.db.setFavorite(id, true)
    await provider.scan()
    expect((await provider.browse({ library: openedFilesLibraryId, search: '', offset: 0 })).items).toHaveLength(1)
    provider.close()
    provider = new LocalLibraryProvider(cache, () => true)
    const reopened = await provider.openExplicitFiles([video])
    expect(reopened!.itemId).toBe(id)
    expect(reopened!.resume).toBe(42)
    const group = await provider.addFolder({ path: media, contentKind: 'Mixed' })
    const items = await provider.browse({ library: group.folder.id, search: '', offset: 0 })
    expect(items.items).toHaveLength(2)
    expect(provider.db.getItemRow(id)?.favorite).toBe(1)
    expect(provider.db.getItemRow(id)?.resume_sec).toBe(42)
    expect((await provider.browse({ library: openedFilesLibraryId, search: '', offset: 0 })).items).toHaveLength(0)
    const third = join(media, 'New.mp4')
    const fourth = join(media, 'Never-opened.mp4')
    writeFileSync(third, 'fixture')
    writeFileSync(fourth, 'fixture')
    const explicit = await provider.openExplicitFiles([third, video])
    expect((await explicit!.lineup!()).map(e => e.key)).toEqual([third, video])
    const updated = await provider.browse({ library: group.folder.id, search: '', offset: 0 })
    expect(updated.items).toHaveLength(3)
    expect((await provider.openExplicitFiles([join(media, 'missing.mp4')]))).toBeUndefined()
  } finally { provider.close(); rmSync(dir, { recursive: true, force: true }) }
})

it('reuses indexed junction/symlink rows and adopts previously opened files under a later configured alias', async ({ skip }) => {
  const dir = mkdtempSync(join(tmpdir(), 'adolescence-assoc-alias-'))
  const provider = new LocalLibraryProvider(join(dir,'cache'), () => true)
  try {
    const actual = join(dir, 'physical'), alias = join(dir, 'watched')
    const actual2 = join(dir, 'physical2'), alias2 = join(dir, 'watched2')
    mkdirSync(actual); mkdirSync(actual2)
    try {
      symlinkSync(actual, alias, process.platform === 'win32' ? 'junction' : 'dir')
      symlinkSync(actual2, alias2, process.platform === 'win32' ? 'junction' : 'dir')
    } catch (e) {
      if (['EPERM','EACCES','ENOTSUP'].includes((e as NodeJS.ErrnoException).code ?? '')) skip()
      throw e
    }
    const first = join(actual,'first.mp4')
    const second = join(actual2,'second.mp4')
    writeFileSync(first, 'a'); writeFileSync(second, 'b')
    const watched = await provider.addFolder({ path: alias, contentKind: 'Mixed' })
    const rows = await provider.browse({ library: watched.folder.id, search: '', offset: 0 })
    const existingId = rows.items[0].id
    provider.db.updateProgress(existingId, 31, 100)
    writeFileSync(join(actual,'do-not-scan.mp4'), 'c')
    const explicit = await provider.openExplicitFiles([first, join(alias,'first.mp4')])
    expect(explicit!.itemId).toBe(existingId)
    expect(realpathSync(explicit!.url)).toBe(realpathSync(first))
    expect(explicit!.resume).toBe(31)
    expect(await explicit!.lineup!()).toHaveLength(1)
    expect((await provider.browse({ library: watched.folder.id, search: '', offset: 0 })).items).toHaveLength(1)
    const loose = await provider.openExplicitFiles([second])
    const looseId = loose!.itemId!
    provider.db.updateProgress(looseId, 53, 100)
    provider.db.setFavorite(looseId, true)
    await provider.addFolder({ path: alias2, contentKind: 'Mixed' })
    const adopted = await provider.openExplicitFiles([second])
    expect(adopted!.itemId).toBe(looseId)
    expect(adopted!.resume).toBe(53)
    expect(provider.db.getItemRow(looseId)?.favorite).toBe(1)
    expect((await provider.browse({ library: openedFilesLibraryId, search: '', offset: 0 })).items).toHaveLength(0)
  } finally {
    provider.close()
    rmSync(dir, { recursive:true, force:true })
  }
})
