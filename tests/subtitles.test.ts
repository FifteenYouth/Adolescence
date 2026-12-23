import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { subtitleExtensions, isSubtitleFile } from '../src/shared/subtitles'
import { subtitlePath } from '../src/main/utils'
import { resolveSubtitleFile, findSidecarSubtitles } from '../src/main/player/subtitles'

describe('external subtitles', () => {
  it('accepts the shared list and rejects arbitrary extensions and protocols', () => {
    for (const ext of subtitleExtensions) {
      expect(isSubtitleFile('字幕.' + ext.toUpperCase())).toBe(true)
      expect(subtitlePath.safeParse('C:\\Videos\\字幕.' + ext).success).toBe(true)
    }
    for (const path of [
      'https://example.com/srt.srt',
      'file:///foo.srt',
      'movie.srt',
      'C:\\a.tsc',
      'C:\\a.ttml',
      '\\\\.\\a.srt',
    ]) {
      expect(subtitlePath.safeParse(path).success).toBe(false)
    }
  })

  it('loads timed TXT only by explicit selection; handles paired VobSub and text SUB without duplication', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ado-sub-'))
    const write = (name: string, contents: string | Buffer) => {
      const path = join(dir, name)
      writeFileSync(path, contents)
      return path
    }
    try {
      const video = write('Movie.mkv', '')
      const timed = write('Movie.txt', '1\n00:00:00,000 --> 00:00:02,000\n你好\n')
      const note = write('Movie.notes.txt', 'A plain text note')
      const idx = write('Movie.en.IDX', '# VobSub index file, v7\n')
      const bitmap = write('Movie.en.sub', Buffer.from([0, 0, 1, 0xba, 0, 0]))
      const textSub = write('Movie.zh.sub', '{1}{1}25.000\n{25}{50}Hello')
      const orphan = write('Movie.orphan.sub', Buffer.from([0, 0, 1, 0xba]))
      const orphanIdx = write('Movie.missing.idx', '# VobSub index file, v7\n')
      const sup = write('Movie.pgs', 'PG')
      write('MovieOther.sup', '')
      mkdirSync(join(dir, 'Movie.folder.srt'))
      expect(resolveSubtitleFile(timed)).toBe(timed)
      const vplayer = write('legacy.txt', '0:00:01:Hello\n0:00:02:Next\n0:00:04:End\n')
      expect(resolveSubtitleFile(vplayer)).toBe(vplayer)
      expect(() => resolveSubtitleFile(note)).toThrow(/时间轴/)
      expect(resolveSubtitleFile(bitmap)).toBe(idx)
      expect(resolveSubtitleFile(idx)).toBe(idx)
      expect(resolveSubtitleFile(textSub)).toBe(textSub)
      expect(() => resolveSubtitleFile(orphan)).toThrow(/idx/)
      expect(() => resolveSubtitleFile(orphanIdx)).toThrow(/sub/)
      expect(findSidecarSubtitles(video).sort()).toEqual([idx, sup, textSub].sort())
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('honors no/exact/fuzzy mode and searches only conventional one-level sibling folders', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ado-sub-modes-'))
    try {
      const video = join(dir, 'Movie.mkv')
      const relative = [
        'Movie.srt',
        'Movie.zh.vtt',
        '[Release] Movie.en.ass',
        'MovieOther.srt',
        'Sub/Movie.smi',
        'subs/Movie.zh.srt',
        'subtitles/Movie.en.srt',
        'subs/deeper/Movie.srt',
        'elsewhere/Movie.srt',
        'Sub/Movie.txt',
      ]
      for (const name of ['Sub', 'subs', 'subtitles', 'subs/deeper', 'elsewhere'])
        mkdirSync(join(dir, name))
      for (const name of relative) writeFileSync(join(dir, name), 'subtitle')
      expect(findSidecarSubtitles(video, 'no')).toEqual([])
      expect(findSidecarSubtitles(video, 'exact').sort()).toEqual(
        [0, 1, 4, 5, 6].map((i) => join(dir, relative[i])).sort(),
      )
      expect(findSidecarSubtitles(video, 'fuzzy').sort()).toEqual(
        [0, 1, 2, 4, 5, 6].map((i) => join(dir, relative[i])).sort(),
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
