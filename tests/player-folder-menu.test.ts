import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import { LocalLibraryProvider } from '../src/main/providers/local'

it('opens a selected indexed physical folder without accidentally scanning other files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ado-player-folder-'))
  const media = join(root, 'movies')
  const nested = join(media, 'nested')
  const other = join(root, 'other')
  mkdirSync(nested, { recursive: true })
  mkdirSync(other)
  const first = join(nested, 'Movie 1.mkv')
  const second = join(nested, 'Movie 2.mkv')
  const ignored = join(other, 'Different.mkv')
  for (const p of [first, second, ignored]) writeFileSync(p, 'video')
  const provider = new LocalLibraryProvider(join(root, 'db'), () => false)
  try {
    const { folder } = await provider.addFolder({ path: media, contentKind: 'Movie' })
    await provider.addFolder({ path: other, contentKind: 'Movie' })
    writeFileSync(join(nested, 'Movie 3.mkv'), 'not indexed')
    const src = await provider.playFolder(folder.id)
    expect(src.sourceKind).toBe('local')
    expect(src.url).toBe(first)
    const queue = await src.lineup!()
    expect(queue.map(x => x.key)).toEqual([first, second])
    expect((await queue[1].load()).sourceKind).toBe('local')
    rmSync(first)
    expect((await provider.playFolder(folder.id)).url).toBe(second)
    rmSync(second)
    await expect(provider.playFolder(folder.id)).rejects.toThrow('暂无可播放影片')
    await expect(provider.playFolder('not-a-folder')).rejects.toThrow('已移除或不可用')
  } finally {
    provider.close()
    rmSync(root, { recursive: true, force: true })
  }
})
