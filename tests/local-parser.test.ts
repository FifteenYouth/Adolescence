import { describe, it, expect } from 'vitest'
import { isVideoFile, naturalCompare, parseMediaPath } from '../src/main/local/parser'

describe('local parser', () => {
  it('recognizes common video extensions and sorts Chinese/numeric names naturally', () => {
    expect(isVideoFile('movie.MKV')).toBe(true)
    expect(isVideoFile('clip.rmvb')).toBe(true)
    expect(isVideoFile('poster.jpg')).toBe(false)
    const list = ['第10集.mp4', '第2集.mp4', '第1集.mp4', 'EP10.mkv', 'EP2.mkv']
    const sorted = [...list].sort(naturalCompare)
    expect(sorted.indexOf('第2集.mp4')).toBeLessThan(sorted.indexOf('第10集.mp4'))
    expect(sorted.indexOf('EP2.mkv')).toBeLessThan(sorted.indexOf('EP10.mkv'))
  })

  it('parses movie release filenames and groups multiple versions together', () => {
    const v1 = parseMediaPath('Movies\\Dune.Part.Two.2024.2160p.REMUX.DV.mkv', 'Movie')
    const v2 = parseMediaPath('Movies\\Dune.Part.Two.2024.1080p.WEB-DL.x265.mp4', 'Movie')
    expect(v1.itemType).toBe('Movie')
    expect(v1.title).toBe('Dune Part Two')
    expect(v1.year).toBe(2024)
    expect(v1.versionGroupKey).toBe(v2.versionGroupKey)
    expect(v1.versionLabel).toContain('2160P')
  })

  it('parses SxxExx, season folders, Chinese episodes, and specials', () => {
    const s1 = parseMediaPath('Severance (2022)\\Season 01\\Severance.S01E02.Half.Loop.1080p.mkv', 'Mixed')
    expect(s1.itemType).toBe('Episode')
    expect(s1.seriesTitle).toBe('Severance')
    expect(s1.year).toBe(2022)
    expect(s1.seasonNumber).toBe(1)
    expect(s1.episodeNumber).toBe(2)
    expect(s1.title).toBe('Half Loop')

    const zh = parseMediaPath('繁花\\第2集.mp4', 'Series')
    expect(zh.itemType).toBe('Episode')
    expect(zh.seasonNumber).toBe(1)
    expect(zh.episodeNumber).toBe(2)

    const sp = parseMediaPath('DemoShow\\SP\\DemoShow.SP01.ova.mkv', 'Mixed')
    expect(sp.itemType).toBe('Episode')
    expect(sp.seasonNumber).toBe(0)
    expect(sp.episodeNumber).toBe(1)
  })
})