import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { isVideoFile, naturalCompare } from './parser'

export async function listSiblingVideos(targetPath: string, includeFolderPlaylist = true): Promise<string[]> {
  if (!includeFolderPlaylist) return [targetPath]
  const dir = dirname(targetPath)
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    const siblings = entries
      .filter((e) => e.isFile() && isVideoFile(e.name))
      .map((e) => e.name)
      .sort(naturalCompare)
      .map((name) => join(dir, name))
    if (siblings.length === 0) return [targetPath]
    const targetLower = targetPath.toLowerCase()
    if (!siblings.some((p) => p.toLowerCase() === targetLower)) {
      return [targetPath, ...siblings]
    }
    return siblings
  } catch {
    return [targetPath]
  }
}

export async function expandDroppedPaths(paths: string[], autoFolderPlaylist = true): Promise<string[]> {
  const results: string[] = []
  const seen = new Set<string>()
  const addUnique = (p: string) => {
    const key = p.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      results.push(p)
    }
  }

  for (const input of paths) {
    try {
      const info = await stat(input)
      if (info.isDirectory()) {
        const entries = await readdir(input, { withFileTypes: true })
        const videos = entries
          .filter((e) => e.isFile() && isVideoFile(e.name))
          .map((e) => e.name)
          .sort(naturalCompare)
          .map((name) => join(input, name))
        for (const v of videos) addUnique(v)
      } else if (info.isFile() && isVideoFile(input)) {
        addUnique(input)
      }
    } catch {
      /* Skip unreadable paths. */
    }
  }

  if (results.length === 1 && autoFolderPlaylist) {
    return listSiblingVideos(results[0], true)
  }
  return results.sort((a, b) => naturalCompare(basename(a), basename(b)))
}

export function extractVideoArgsFromArgv(argv: string[]): string[] {
  const candidates: string[] = []
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg || arg === '.' || arg.startsWith('-') || arg.startsWith('--')) continue
    if (isVideoFile(arg)) candidates.push(arg)
  }
  return candidates
}
// Shell associations are not folder imports. Resolve only explicit readable
// regular video files in their original order, following the launching cwd.
export async function explicitVideoPaths(paths: string[], cwd = process.cwd()): Promise<string[]> {
  const files: string[] = []
  const seen = new Set<string>()
  for (const value of paths) {
    if (!value || value.startsWith('-') || !isVideoFile(value)) continue
    try {
      const path = await realpath(resolve(cwd, value))
      if (!(await stat(path)).isFile() || !isVideoFile(path)) continue
      const key = process.platform === 'win32' ? path.toLowerCase() : path
      if (!seen.has(key)) {
        seen.add(key)
        files.push(path)
      }
    } catch {
      // Missing, unreadable or stale arguments never replace existing playback.
    }
  }
  return files
}

// Distinguish a plain app launch from an attempted file open even when the
// file is missing, not a supported video, or a directory. Such attempts must
// not unexpectedly bring the library over an active player.
export function hasShellFileIntent(argv: string[], cwd: string, appPath: string): boolean {
  const key = (path: string) => {
    const full = resolve(cwd, path)
    return process.platform === 'win32' ? full.toLowerCase() : full
  }
  const app = key(appPath)
  return argv.slice(1).some((arg) =>
    !!arg && arg !== '.' && !arg.startsWith('-') && key(arg) !== app)
}

export function allowOrdinarySecondary(development: boolean, mode: 'single' | 'multi', fileIntent: boolean): boolean {
  // Preserve the historical dev-only multi-window launch capability. File
  // opens always go via the primary process to prevent duplicated ingestion.
  return development && mode === 'multi' && !fileIntent
}
