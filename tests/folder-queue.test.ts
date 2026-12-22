import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import { expandDroppedPaths, extractVideoArgsFromArgv, listSiblingVideos } from '../src/main/local/folder-queue'

const temps: string[] = []
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('folder queue', () => {
  it('loads sibling videos in Chinese natural sort order for single file open', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'adol-q-'))
    temps.push(dir)
    for (const f of ['第10集.mp4', '第2集.mp4', '第1集.mp4', 'notes.txt']) {
      writeFileSync(join(dir, f), 'x')
    }
    const target = join(dir, '第2集.mp4')
    const list = await listSiblingVideos(target, true)
    expect(list.map((p) => basename(p))).toEqual(['第1集.mp4', '第2集.mp4', '第10集.mp4'])
    const solo = await listSiblingVideos(target, false)
    expect(solo).toEqual([target])
  })

  it('expands dropped directories and extracts video paths from CLI argv', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'adol-drop-'))
    temps.push(dir)
    writeFileSync(join(dir, 'EP10.mkv'), 'x')
    writeFileSync(join(dir, 'EP2.mkv'), 'x')
    writeFileSync(join(dir, 'cover.png'), 'x')
    const expanded = await expandDroppedPaths([dir], true)
    expect(expanded.map((p) => basename(p))).toEqual(['EP2.mkv', 'EP10.mkv'])

    const args = extractVideoArgsFromArgv(['Adolescence.exe', '.', '--flag', 'D:\\a.mkv', 'D:\\b.jpg', 'D:\\c.mp4'])
    expect(args).toEqual(['D:\\a.mkv', 'D:\\c.mp4'])
  })
})