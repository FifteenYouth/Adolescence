import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { escapeXml, parseNfo, serializeNfo, unescapeXml, writeNfoFileAtomic, type NfoData } from '../src/main/local/nfo'

describe('local .nfo parser & writer', () => {
  it('round-trips movie metadata with XML special characters', () => {
    const data: NfoData = {
      kind: 'movie',
      title: 'A & B: <Special> "Edition"',
      originalTitle: "O'Connor's Tale",
      plot: 'Line 1 & Line 2 <tag>',
      year: 2024,
      rating: 8.4,
      genres: ['科幻', '悬疑'],
      tmdbId: '123456',
      imdbId: 'tt1234567',
      actors: [{ name: '张三 & 李四', role: 'Lead <1>', type: 'Actor' }],
    }
    const xml = serializeNfo(data)
    expect(xml).toContain('&amp;')
    expect(xml).toContain('&lt;Special&gt;')
    expect(escapeXml(unescapeXml(escapeXml(data.title!)))).toBe(escapeXml(data.title!))
    const parsed = parseNfo(xml)
    expect(parsed).toEqual(data)
  })

  it('parses tvshow and episodedetails with CDATA and legacy tmdbid', () => {
    const xml = [
      '<episodedetails>',
      '  <title><![CDATA[第二集：风起]]></title>',
      '  <plot>故事继续推进。</plot>',
      '  <season>1</season>',
      '  <episode>2</episode>',
      '  <tmdbid>9876</tmdbid>',
      '</episodedetails>',
    ].join('\n')
    const parsed = parseNfo(xml)
    expect(parsed?.kind).toBe('episodedetails')
    expect(parsed?.title).toBe('第二集：风起')
    expect(parsed?.season).toBe(1)
    expect(parsed?.episode).toBe(2)
    expect(parsed?.tmdbId).toBe('9876')
  })

  it('writes atomically and respects overwrite=false', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adol-nfo-'))
    try {
      const file = join(dir, 'movie.nfo')
      const first = writeNfoFileAtomic(file, { kind: 'movie', title: 'Alpha', genres: [], actors: [] }, false)
      expect(first).toBe(true)
      const skipped = writeNfoFileAtomic(file, { kind: 'movie', title: 'Beta', genres: [], actors: [] }, false)
      expect(skipped).toBe(false)
      expect(readFileSync(file, 'utf8')).toContain('Alpha')
      const replaced = writeNfoFileAtomic(file, { kind: 'movie', title: 'Gamma', genres: [], actors: [] }, true)
      expect(replaced).toBe(true)
      expect(readFileSync(file, 'utf8')).toContain('Gamma')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})