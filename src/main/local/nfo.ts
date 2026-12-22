import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

export type NfoActor = {
  name: string
  role?: string
  type?: string
  thumb?: string
}

export type NfoData = {
  kind: 'movie' | 'tvshow' | 'episodedetails'
  title?: string
  originalTitle?: string
  plot?: string
  year?: number
  rating?: number
  genres: string[]
  tmdbId?: string
  imdbId?: string
  season?: number
  episode?: number
  actors: NfoActor[]
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function unescapeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
}

function firstTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i')
  const m = re.exec(xml)
  if (!m) return undefined
  const val = unescapeXml(m[1]).trim()
  return val || undefined
}

function allTags(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi')
  const out: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    const val = unescapeXml(m[1]).trim()
    if (val) out.push(val)
  }
  return out
}

function parseUniqueIds(xml: string): { tmdbId?: string; imdbId?: string } {
  let tmdbId: string | undefined
  let imdbId: string | undefined
  const re = /<uniqueid\s+([^>]*)>([\s\S]*?)<\/uniqueid>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1]
    const val = unescapeXml(m[2]).trim()
    if (!val) continue
    const typeMatch = /type\s*=\s*["']([^"']+)["']/i.exec(attrs)
    const t = typeMatch ? typeMatch[1].toLowerCase() : ''
    if (t === 'tmdb') tmdbId = val
    else if (t === 'imdb') imdbId = val
  }
  if (!tmdbId) tmdbId = firstTag(xml, 'tmdbid')
  if (!imdbId) imdbId = firstTag(xml, 'imdbid') ?? firstTag(xml, 'id')
  if (imdbId && !/^tt\d+$/i.test(imdbId)) imdbId = undefined
  return { tmdbId, imdbId }
}

function parseActors(xml: string): NfoActor[] {
  const actors: NfoActor[] = []
  const re = /<actor(?:\s[^>]*)?>([\s\S]*?)<\/actor>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    const block = m[1]
    const name = firstTag(block, 'name')
    if (!name) continue
    actors.push({
      name,
      role: firstTag(block, 'role'),
      type: firstTag(block, 'type') ?? 'Actor',
      thumb: firstTag(block, 'thumb'),
    })
  }
  return actors
}

function parseNumber(raw?: string): number | undefined {
  if (!raw) return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

export function parseNfo(rawXml: string): NfoData | null {
  const xml = rawXml.replace(/^\uFEFF/, '').trim()
  if (!xml) return null
  let kind: NfoData['kind'] | null = null
  if (/<episodedetails(?:\s|>)/i.test(xml)) kind = 'episodedetails'
  else if (/<tvshow(?:\s|>)/i.test(xml)) kind = 'tvshow'
  else if (/<movie(?:\s|>)/i.test(xml)) kind = 'movie'
  if (!kind) return null

  const yearNum = parseNumber(firstTag(xml, 'year'))
  const aired = firstTag(xml, 'premiered') ?? firstTag(xml, 'aired') ?? firstTag(xml, 'releasedate')
  const airedYear = aired ? /^((?:19|20)\d{2})/.exec(aired) : null
  const year = yearNum !== undefined && yearNum >= 1870 && yearNum <= 2200
    ? Math.round(yearNum)
    : airedYear ? Number(airedYear[1]) : undefined

  const ratingVal = parseNumber(firstTag(xml, 'rating'))
  const seasonVal = parseNumber(firstTag(xml, 'season'))
  const episodeVal = parseNumber(firstTag(xml, 'episode'))
  const { tmdbId, imdbId } = parseUniqueIds(xml)

  return {
    kind,
    title: firstTag(xml, 'title'),
    originalTitle: firstTag(xml, 'originaltitle'),
    plot: firstTag(xml, 'plot') ?? firstTag(xml, 'outline'),
    year,
    rating: ratingVal !== undefined ? Math.round(ratingVal * 10) / 10 : undefined,
    genres: allTags(xml, 'genre'),
    tmdbId,
    imdbId,
    season: seasonVal !== undefined ? Math.round(seasonVal) : undefined,
    episode: episodeVal !== undefined ? Math.round(episodeVal) : undefined,
    actors: parseActors(xml),
  }
}

export function serializeNfo(data: NfoData): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', `<${data.kind}>`]
  const push = (tag: string, val?: string | number | null) => {
    if (val === undefined || val === null || val === '') return
    lines.push(`  <${tag}>${escapeXml(String(val))}</${tag}>`)
  }
  push('title', data.title)
  push('originaltitle', data.originalTitle)
  push('plot', data.plot)
  push('year', data.year)
  push('rating', data.rating)
  if (data.kind === 'episodedetails') {
    push('season', data.season)
    push('episode', data.episode)
  }
  for (const genre of data.genres) {
    push('genre', genre)
  }
  if (data.tmdbId) {
    lines.push(`  <uniqueid type="tmdb" default="true">${escapeXml(data.tmdbId)}</uniqueid>`)
  }
  if (data.imdbId) {
    lines.push(`  <uniqueid type="imdb">${escapeXml(data.imdbId)}</uniqueid>`)
  }
  for (const actor of data.actors) {
    lines.push('  <actor>')
    lines.push(`    <name>${escapeXml(actor.name)}</name>`)
    if (actor.role) lines.push(`    <role>${escapeXml(actor.role)}</role>`)
    if (actor.type) lines.push(`    <type>${escapeXml(actor.type)}</type>`)
    if (actor.thumb) lines.push(`    <thumb>${escapeXml(actor.thumb)}</thumb>`)
    lines.push('  </actor>')
  }
  lines.push(`</${data.kind}>`, '')
  return lines.join('\n')
}

export function readNfoFile(filePath: string): NfoData | null {
  if (!existsSync(filePath)) return null
  try {
    return parseNfo(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

export function writeNfoFileAtomic(filePath: string, data: NfoData, overwrite = false): boolean {
  if (!overwrite && existsSync(filePath)) return false
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(tmp, serializeNfo(data), 'utf8')
  renameSync(tmp, filePath)
  return true
}