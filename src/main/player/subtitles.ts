import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { isSubtitleFile, subtitleExtension } from '../../shared/subtitles'
import { UserError } from '../utils'
import type { SubAutoMode } from '../../shared/preferences'

const timedTextCues = [
  /\d+:\d{2}[:.]\d{2}[^\r\n]*-->\s*\d+:/,                    // SRT / WebVTT
  /^\s*\{\d+\}\{\d+\}/m, /^\s*\[\d+\]\[\d+\]/m,           // MicroDVD / MPL2
  /^\s*\[\d+:\d{2}(?:[.:]\d+)?\]/m,                         // LRC
  /^\s*\d+:[0-5]\d:[0-5]\d:[^\r\n]*\S/m,                   // VPlayer
  /<sync\s+start\s*=/i, /<time\s+begin\s*=/i,                // SAMI / RealText
  /^\s*Dialogue:\s*\d+,\d+:\d{2}:\d{2}/im,                  // SSA / ASS
  /^\s*\d+:\d{2}:\d{2}(?:[.,:]\d+)?(?:\s+|,)\d+:\d{2}:\d{2}/m, // SubViewer / SBV
]

function isFile(path: string) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function prefix(path: string, bytes = 65536) {
  const fd = openSync(path, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    return buffer.subarray(0, readSync(fd, buffer, 0, bytes, 0))
  } finally {
    closeSync(fd)
  }
}

// VobSub is opened through its index; standalone text-based .sub still works.
// Windows paths are case-insensitive, but resolving actual casing also helps
// network shares and tests on other platforms.
function companion(path: string, ext: string, entries?: string[]) {
  const dir = dirname(path)
  const name = basename(path, extname(path)).toLowerCase() + '.' + ext
  const match = (entries ?? readdirSync(dir)).find((entry) => entry.toLowerCase() === name)
  return match && isFile(join(dir, match)) ? join(dir, match) : undefined
}

export function resolveSubtitleFile(path: string, entries?: string[]): string {
  if (!isSubtitleFile(path) || !isFile(path)) throw new UserError('字幕文件不存在或格式不受支持。')
  const ext = subtitleExtension(path)
  if (ext === 'txt') {
    const bytes = prefix(path)
    const encoding =
      bytes[0] === 0xff && bytes[1] === 0xfe
        ? 'utf-16le'
        : bytes[0] === 0xfe && bytes[1] === 0xff
          ? 'utf-16be'
          : 'utf-8'
    const text = new TextDecoder(encoding).decode(bytes)
    // TXT may contain subtitle formats with timecodes, but arbitrary prose is
    // not a subtitle. This is a coarse safety check, not a replacement for mpv's
    // parser (which must also succeed).
    if (!timedTextCues.some((cue) => cue.test(text)))
      throw new UserError('TXT 文件未识别到字幕时间轴；普通文本不能作为字幕。')
  } else if (ext === 'idx') {
    if (!companion(path, 'sub', entries))
      throw new UserError('VobSub 字幕需要同名 .idx 和 .sub 文件。')
  } else if (ext === 'sub') {
    const header = prefix(path, 4)
    const bitmap = header.length === 4 && header.readUInt32BE(0) === 0x000001ba
    if (bitmap) {
      const index = companion(path, 'idx', entries)
      if (!index) throw new UserError('VobSub 图形字幕缺少同名 .idx 文件。')
      return index
    }
  }
  return path
}

function matchesStem(name: string, videoStem: string, mode: SubAutoMode) {
  const stem = basename(name, extname(name)).toLowerCase()
  if (mode === 'exact') return stem === videoStem || stem.startsWith(videoStem + '.')
  // Fuzzy mode allows release/group names around the video name, but not a
  // different title or episode whose filename merely starts with the same letters.
  const boundary = (value: string | undefined) => value === undefined || '._- []()'.includes(value)
  let start = stem.indexOf(videoStem)
  while (start !== -1) {
    if (boundary(stem[start - 1]) && boundary(stem[start + videoStem.length])) return true
    start = stem.indexOf(videoStem, start + 1)
  }
  return false
}

export function findSidecarSubtitles(videoPath: string, mode: SubAutoMode = 'fuzzy'): string[] {
  if (mode === 'no') return []
  const dir = dirname(videoPath)
  const stem = basename(videoPath, extname(videoPath)).toLowerCase()
  if (!stem) return []
  const matches = new Set<string>()
  const scan = (folder: string, entries: string[]) => {
    for (const name of entries) {
      // Never automatically open ordinary .txt notes next to a video.
      if (
        !isSubtitleFile(name) ||
        subtitleExtension(name) === 'txt' ||
        !matchesStem(name, stem, mode)
      )
        continue
      try {
        matches.add(resolveSubtitleFile(join(folder, name), entries))
      } catch {
        /* A missing/incomplete subtitle cannot block playback. */
      }
      if (matches.size >= 6) break
    }
  }
  try {
    const entries = readdirSync(dir, { withFileTypes: true })
    scan(
      dir,
      entries.map((entry) => entry.name),
    )
    // Search one level in conventional subtitle directories only. Avoid symlink
    // directories and uncontrolled recursion through a user's media library.
    for (const conventional of ['sub', 'subs', 'subtitles']) {
      if (matches.size >= 6) break
      const child = entries.find(
        (entry) => entry.isDirectory() && entry.name.toLowerCase() === conventional,
      )
      if (!child) continue
      const folder = join(dir, child.name)
      try {
        scan(folder, readdirSync(folder))
      } catch {
        /* An unavailable folder is optional. */
      }
    }
  } catch {
    /* An unavailable media directory is not a playback error. */
  }
  return [...matches]
}
