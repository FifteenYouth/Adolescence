// External subtitle formats tested with mpv/FFmpeg. TXT is manual-only:
// a plain-text extension does not establish that a file has subtitle timing.
export const subtitleExtensions = [
  'srt',
  'ass',
  'ssa',
  'vtt',
  'sup',
  'pgs',
  'idx',
  'sub',
  'smi',
  'sami',
  'sbv',
  'mpl2',
  'rt',
  'jss',
  'lrc',
  'scc',
  'utf',
  'utf8',
  'utf-8',
  'mks',
  'txt',
] as const

const extensions = new Set<string>(subtitleExtensions)
export function subtitleExtension(name: string) {
  return name.match(/\.([\w-]+)$/)?.[1].toLowerCase() ?? ''
}

export function isSubtitleFile(name: string) {
  return extensions.has(subtitleExtension(name))
}
