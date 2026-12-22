import { basename, dirname, extname } from 'node:path'
import type { LocalContentKind } from '../../shared/types'

export const VIDEO_EXTENSIONS = [
  '.mkv',
  '.mp4',
  '.mov',
  '.m4v',
  '.avi',
  '.wmv',
  '.flv',
  '.webm',
  '.ts',
  '.m2ts',
  '.mpg',
  '.mpeg',
  '.rmvb',
  '.ogv',
] as const

const VIDEO_EXT_SET = new Set<string>(VIDEO_EXTENSIONS)

export const naturalCollator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
})

export function naturalCompare(a: string, b: string): number {
  return naturalCollator.compare(a, b)
}

export function isVideoFile(filePath: string): boolean {
  return VIDEO_EXT_SET.has(extname(filePath).toLowerCase())
}

export type ParsedMedia = {
  itemType: 'Movie' | 'Episode' | 'Video'
  title: string
  sortTitle: string
  year?: number
  seriesTitle?: string
  seriesRelDir?: string
  seasonNumber?: number
  episodeNumber?: number
  versionGroupKey?: string
  versionLabel?: string
}

const RELEASE_TAG_RE =
  /\b(?:2160p|4k|uhd|1080p|1080i|720p|480p|576p|hdr10\+?|hdr|dv|dovi|dolby[.\s-]*vision|remux|blu[.\s-]*ray|bdrip|brrip|web[.\s-]*dl|webrip|hdtv|dvdrip|x265|x264|h[.\s-]*265|h[.\s-]*264|hevc|avc|av1|vp9|10bit|8bit|flac|aac|ac3|eac3|dts(?:-hd)?|truehd|atmos|ddp?\d\.\d|dd\d\.\d|ma|chs|cht|eng|jpn|sub|subs|dub|dual[.\s-]*audio|proper|repack|extended|unrated|directors[.\s-]*cut|imax)\b/gi

const QUALITY_EXTRACT_RE =
  /\b(2160p|4k|uhd|1080p|720p|480p|remux|hdr10\+?|hdr|dovi|dv|blu[.\s-]*ray|web[.\s-]*dl|webrip|hevc|x265|x264|av1|imax)\b/gi

function splitPathParts(relPath: string): string[] {
  return relPath
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.')
}

function cleanSeparators(raw: string): string {
  return raw
    .replace(/\[[^\]]*(?:sub|group|rip|10bit|hevc|x265|x264|1080p|720p|2160p|4k|flac|aac|chs|cht|gb|big5|ass|srt)[^\]]*\]/gi, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\s*-\s*$/g, '')
    .replace(/^\s*-\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function stripReleaseTags(raw: string): string {
  let out = raw
  out = out.replace(/\((?:19|20)\d{2}\)|\[(?:19|20)\d{2}\]/g, ' ')
  out = out.replace(/\s*[-\[(]\s*$/g, '')
  const tagMatch = new RegExp(RELEASE_TAG_RE.source, 'i').exec(out)
  if (tagMatch && tagMatch.index > 0) {
    out = out.slice(0, tagMatch.index)
  }
  out = out.replace(/[\s._\-\[(]+$/g, '')
  return cleanSeparators(out)
}

function extractYear(text: string): number | undefined {
  const paren = /[(\[]\s*((?:19|20)\d{2})\s*[)\]]/.exec(text)
  if (paren) return Number(paren[1])
  const sep = /(?:^|[.\s_-])((?:19|20)\d{2})(?:$|[.\s_-])/.exec(text)
  if (sep) {
    const yr = Number(sep[1])
    if (yr >= 1900 && yr <= 2099) return yr
  }
  return undefined
}

function extractVersionLabel(stem: string): string | undefined {
  const matches = stem.match(QUALITY_EXTRACT_RE)
  if (!matches || matches.length === 0) return undefined
  const unique = Array.from(new Set(matches.map((m) => m.toUpperCase())))
  return unique.slice(0, 4).join(' ')
}

function stripYearAndTrailing(title: string, year?: number): string {
  let out = title
  if (year) {
    const yrRe = new RegExp(`[(\\[]?\\s*${year}\\s*[)\\]]?`, 'g')
    const idx = out.search(yrRe)
    if (idx > 0) out = out.slice(0, idx)
  }
  return out.replace(/[\s._\-\[(]+$/g, '').trim() || title.trim()
}

function makeSortTitle(title: string): string {
  return title.replace(/^(?:the|a|an)\s+/i, '').trim().toLowerCase() || title.toLowerCase()
}

function parseSeasonDir(dirName: string): { seasonNumber: number; isSeasonDir: boolean } {
  const trimmed = dirName.trim()
  if (/^(?:sp|specials?|ova|oad|extras?|花絮|特别篇|番外)$/i.test(trimmed)) {
    return { seasonNumber: 0, isSeasonDir: true }
  }
  const sMatch = /^(?:season|s)\s*0*(\d{1,2})$/i.exec(trimmed)
  if (sMatch) return { seasonNumber: Number(sMatch[1]), isSeasonDir: true }
  const zhMatch = /^第\s*(\d{1,2})\s*季$/.exec(trimmed)
  if (zhMatch) return { seasonNumber: Number(zhMatch[1]), isSeasonDir: true }
  return { seasonNumber: 1, isSeasonDir: false }
}

function parseEpisodeStem(stem: string): {
  seriesHint?: string
  seasonNumber?: number
  episodeNumber?: number
  episodeTitle?: string
  isSpecial?: boolean
} | null {
  // S01E02 - 标题 / Show.Name.S01E02.Title
  const sxe = /^(.*?)[.\s_-]*S(\d{1,2})[.\s_-]*E(\d{1,3})(?:[.\s_-]*[-–]?[.\s_-]*(.*))?$/i.exec(stem)
  if (sxe) {
    const season = Number(sxe[2])
    const ep = Number(sxe[3])
    const seriesHint = stripReleaseTags(sxe[1] || '') || undefined
    const rawRest = (sxe[4] || '').trim()
    const restClean = stripReleaseTags(rawRest)
    return {
      seriesHint,
      seasonNumber: season,
      episodeNumber: ep,
      episodeTitle: restClean || undefined,
      isSpecial: season === 0,
    }
  }

  // 1x02 format
  const xFmt = /^(.*?)[.\s_-]+(\d{1,2})x(\d{2,3})(?:[.\s_-]*[-–]?[.\s_-]*(.*))?$/i.exec(stem)
  if (xFmt) {
    const season = Number(xFmt[2])
    const ep = Number(xFmt[3])
    return {
      seriesHint: stripReleaseTags(xFmt[1] || '') || undefined,
      seasonNumber: season,
      episodeNumber: ep,
      episodeTitle: stripReleaseTags(xFmt[4] || '') || undefined,
      isSpecial: season === 0,
    }
  }

  // 第2集 / 第02话
  const zhEp = /^(.*?)第\s*(\d{1,3})\s*[集话回期](?:[.\s_-]*[-–]?[.\s_-]*(.*))?$/.exec(stem)
  if (zhEp) {
    return {
      seriesHint: stripReleaseTags(zhEp[1] || '') || undefined,
      episodeNumber: Number(zhEp[2]),
      episodeTitle: stripReleaseTags(zhEp[3] || '') || undefined,
    }
  }

  // EP02 / E02
  const epFmt = /^(.*?)(?:^|[.\s_-])EP?\s*0*(\d{1,3})(?:[.\s_-]*[-–]?[.\s_-]*(.*))?$/i.exec(stem)
  if (epFmt && !/^(?:19|20)\d{2}$/.test(epFmt[2])) {
    return {
      seriesHint: stripReleaseTags(epFmt[1] || '') || undefined,
      episodeNumber: Number(epFmt[2]),
      episodeTitle: stripReleaseTags(epFmt[3] || '') || undefined,
    }
  }

  // SP01 / OVA01
  const spFmt = /^(.*?)(?:^|[.\s_-])(?:SP|OVA|OAD)\s*0*(\d{1,3})(?:[.\s_-]*[-–]?[.\s_-]*(.*))?$/i.exec(stem)
  if (spFmt) {
    return {
      seriesHint: stripReleaseTags(spFmt[1] || '') || undefined,
      seasonNumber: 0,
      episodeNumber: Number(spFmt[2]),
      episodeTitle: stripReleaseTags(spFmt[3] || '') || undefined,
      isSpecial: true,
    }
  }

  // [02] / Title [02]
  const bracketEp = /^(.*?)\[(\d{1,3})\](?:[.\s_-]*(.*))?$/.exec(stem)
  if (bracketEp) {
    return {
      seriesHint: stripReleaseTags(bracketEp[1] || '') || undefined,
      episodeNumber: Number(bracketEp[2]),
      episodeTitle: stripReleaseTags(bracketEp[3] || '') || undefined,
    }
  }

  return null
}

export function parseMediaPath(relPath: string, contentKind: LocalContentKind): ParsedMedia {
  const parts = splitPathParts(relPath)
  const fileName = parts[parts.length - 1] ?? basename(relPath)
  const ext = extname(fileName)
  const stem = ext ? fileName.slice(0, -ext.length) : fileName
  const dirs = parts.slice(0, -1)
  const parentDir = dirs.length > 0 ? dirs[dirs.length - 1] : undefined
  const seasonDirInfo = parentDir ? parseSeasonDir(parentDir) : { seasonNumber: 1, isSeasonDir: false }

  const epParsed = contentKind === 'Movie' ? null : parseEpisodeStem(stem)
  const looksLikeEpisode =
    epParsed !== null &&
    (contentKind === 'Series' || seasonDirInfo.isSeasonDir || epParsed.seasonNumber !== undefined || epParsed.episodeNumber !== undefined)

  if (looksLikeEpisode && epParsed) {
    let seriesRelDir = ''
    let seriesRawName = epParsed.seriesHint || ''
    if (seasonDirInfo.isSeasonDir && dirs.length >= 2) {
      seriesRelDir = dirs.slice(0, -1).join('\\')
      seriesRawName = dirs[dirs.length - 2]
    } else if (dirs.length >= 1) {
      seriesRelDir = dirs.join('\\')
      if (!seriesRawName || seasonDirInfo.isSeasonDir) seriesRawName = dirs[dirs.length - 1]
    }

    const year = extractYear(seriesRawName) ?? extractYear(stem)
    const seriesTitle = stripYearAndTrailing(stripReleaseTags(seriesRawName || '未命名剧集'), year)
    const seasonNumber = seasonDirInfo.isSeasonDir
      ? seasonDirInfo.seasonNumber
      : (epParsed.seasonNumber ?? 1)
    const episodeNumber = epParsed.episodeNumber ?? 1
    const defaultEpTitle = seasonNumber === 0 ? `特别篇 ${episodeNumber}` : `第 ${episodeNumber} 集`
    const title = epParsed.episodeTitle || defaultEpTitle

    return {
      itemType: 'Episode',
      title,
      sortTitle: `${makeSortTitle(seriesTitle)}-s${String(seasonNumber).padStart(2, '0')}e${String(episodeNumber).padStart(3, '0')}`,
      year,
      seriesTitle,
      seriesRelDir: seriesRelDir || seriesTitle,
      seasonNumber,
      episodeNumber,
    }
  }

  // Movie or standalone video
  const dirHint = dirs.length > 0 ? dirs[dirs.length - 1] : undefined
  const rawYear = extractYear(stem) ?? (dirHint ? extractYear(dirHint) : undefined)
  const stripped = stripReleaseTags(stem)
  const title = stripYearAndTrailing(stripped || stem, rawYear) || stem
  const versionLabel = extractVersionLabel(stem)
  const dirPrefix = dirname(relPath.replace(/\\/g, '/'))
  const normalizedDir = dirPrefix === '.' ? '' : dirPrefix.toLowerCase()
  const groupKey = `${normalizedDir}|${makeSortTitle(title)}|${rawYear ?? ''}`

  return {
    itemType: contentKind === 'Movie' || rawYear !== undefined || !!versionLabel ? 'Movie' : 'Video',
    title,
    sortTitle: makeSortTitle(title),
    year: rawYear,
    versionGroupKey: groupKey,
    versionLabel,
  }
}