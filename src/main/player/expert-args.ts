export const BLOCKED_MPV_FLAGS = new Set([
  '--input-ipc-server',
  '--wid',
  '--script',
  '--scripts',
  '--script-opts',
  '--load-scripts',
  '--o',
  '--vo',
  '--config-dir',
  '--no-config',
  '--config',
  '--include',
  '--profile-desc',
  '--log-file',
  '--dump-stats',
  '--ytdl-raw-options',
])

export function parseExpertArgLines(raw: string): { valid: string[]; blocked: string[] } {
  const valid: string[] = []
  const blocked: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (!trimmed.startsWith('--') || /[\r\n\0]/.test(trimmed)) {
      blocked.push(trimmed)
      continue
    }
    const eq = trimmed.indexOf('=')
    const flag = (eq >= 0 ? trimmed.slice(0, eq) : trimmed).trim().toLowerCase()
    if (BLOCKED_MPV_FLAGS.has(flag)) {
      blocked.push(trimmed)
      continue
    }
    valid.push(trimmed)
  }
  return { valid: valid.slice(0, 24), blocked }
}

export function assertSafeExpertArgs(args: string[]): void {
  for (const entry of args) {
    const { valid, blocked } = parseExpertArgLines(entry)
    if (blocked.length > 0 || valid.length !== 1) {
      throw new Error(`不允许的 mpv 专家参数：${entry}`)
    }
  }
}

const SECRET_KEYS = ['tmdbApiKey', 'apiKey', 'api_key', 'token', 'accessToken', 'password', 'servers']

export function sanitizePreferencesForExport(prefs: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(prefs)) {
    if (SECRET_KEYS.includes(k)) continue
    out[k] = v
  }
  return out
}