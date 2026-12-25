import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { SystemFont } from '../shared/types'

const runFile = promisify(execFile)

const SYMBOL_FONT_RE =
  /^(Segoe MDL2 Assets|Segoe Fluent Icons|Segoe UI Symbol|Wingdings|Webdings|Symbol|Marlett|HoloLens MDL2 Assets)/i

const CJK_TEXT_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/

const CJK_FAMILY_RE =
  /(YaHei|JhengHei|SimHei|SimSun|NSimSun|KaiTi|FangSong|DengXian|STSong|STKaiti|STFangsong|STXihei|STZhongsong|YouYuan|LiSu|PingFang|Hiragino|Noto Sans (SC|TC|JP|KR|CJK)|Noto Serif (SC|TC|JP|KR|CJK)|Source Han|MiSans|HarmonyOS|Sarasa|WenQuanYi|Meiryo|Yu Gothic|Yu Mincho|Malgun|Microsoft Gothic|FZ[A-Z]|Adobe (Heiti|Song|Fangsong|Kaiti))/i

export function isSafeFontFamily(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 120) return false
  if (trimmed.startsWith('-')) return false
  if (/[\r\n\0'"`;{}]/.test(trimmed)) return false
  return true
}

export function normalizeSystemFonts(raw: { family?: unknown; label?: unknown }[]): SystemFont[] {
  const seen = new Set<string>()
  const list: SystemFont[] = []
  for (const entry of raw) {
    const family = typeof entry.family === 'string' ? entry.family.trim() : ''
    if (!isSafeFontFamily(family)) continue
    if (SYMBOL_FONT_RE.test(family)) continue
    const key = family.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const rawLabel = typeof entry.label === 'string' ? entry.label.trim() : ''
    const label = rawLabel && isSafeFontFamily(rawLabel) ? rawLabel : family
    const cjk = CJK_TEXT_RE.test(label) || CJK_TEXT_RE.test(family) || CJK_FAMILY_RE.test(family)
    list.push({ family, label, cjk })
  }
  return list.sort((a, b) => {
    if (Boolean(a.cjk) !== Boolean(b.cjk)) return a.cjk ? -1 : 1
    if (a.cjk) return a.label.localeCompare(b.label, 'zh-CN')
    return a.label.localeCompare(b.label, 'en', { sensitivity: 'base' })
  })
}

const WIN_FONT_SCRIPT = [
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$ErrorActionPreference = "Stop"',
  '$items = @()',
  'try {',
  '  Add-Type -AssemblyName PresentationCore',
  '  $en = [System.Windows.Markup.XmlLanguage]::GetLanguage("en-us")',
  '  $zhCn = [System.Windows.Markup.XmlLanguage]::GetLanguage("zh-cn")',
  '  $zhTw = [System.Windows.Markup.XmlLanguage]::GetLanguage("zh-tw")',
  '  $zhHk = [System.Windows.Markup.XmlLanguage]::GetLanguage("zh-hk")',
  '  foreach ($f in [System.Windows.Media.Fonts]::SystemFontFamilies) {',
  '    $n = $f.FamilyNames',
  '    $fam = if ($n.ContainsKey($en)) { $n[$en] } else { $f.Source }',
  '    $lbl = if ($n.ContainsKey($zhCn)) { $n[$zhCn] } elseif ($n.ContainsKey($zhTw)) { $n[$zhTw] } elseif ($n.ContainsKey($zhHk)) { $n[$zhHk] } else { $fam }',
  '    $items += [pscustomobject]@{ family = [string]$fam; label = [string]$lbl }',
  '  }',
  '} catch {',
  '  Add-Type -AssemblyName System.Drawing',
  '  $col = New-Object System.Drawing.Text.InstalledFontCollection',
  '  foreach ($f in $col.Families) {',
  '    $fam = try { $f.GetName(1033) } catch { $f.Name }',
  '    $lbl = [string]$f.Name',
  '    $items += [pscustomobject]@{ family = [string]$fam; label = $lbl }',
  '  }',
  '}',
  '$items | ConvertTo-Json -Compress',
].join('\n')

async function detectPlatformFonts(): Promise<SystemFont[]> {
  if (process.platform === 'win32') {
    const { stdout } = await runFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_FONT_SCRIPT],
      { timeout: 8000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
    )
    const trimmed = stdout.trim()
    if (!trimmed) return []
    const parsed = JSON.parse(trimmed) as unknown
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    return normalizeSystemFonts(
      rows.filter((r): r is { family?: unknown; label?: unknown } => !!r && typeof r === 'object'),
    )
  }
  const { stdout } = await runFile('fc-list', [':', 'family'], {
    timeout: 5000,
    maxBuffer: 2 * 1024 * 1024,
  })
  const rows = stdout
    .split(/\r?\n/)
    .flatMap((line) => line.split(','))
    .map((part) => part.trim())
    .filter(Boolean)
    .map((family) => ({ family, label: family }))
  return normalizeSystemFonts(rows)
}

let cachedFonts: SystemFont[] | undefined
let pendingLoad: Promise<SystemFont[]> | undefined
let testEnumerator: (() => Promise<SystemFont[]>) | null = null

export function setFontEnumeratorForTest(fn: (() => Promise<SystemFont[]>) | null): void {
  testEnumerator = fn
  cachedFonts = undefined
  pendingLoad = undefined
}

export async function listSystemFonts(refresh = false): Promise<SystemFont[]> {
  if (!refresh && cachedFonts) return cachedFonts
  if (!refresh && pendingLoad) return pendingLoad
  const run = async (): Promise<SystemFont[]> => {
    try {
      const result = testEnumerator ? normalizeSystemFonts(await testEnumerator()) : await detectPlatformFonts()
      cachedFonts = result
      return result
    } catch {
      return cachedFonts ?? []
    } finally {
      pendingLoad = undefined
    }
  }
  pendingLoad = run()
  return pendingLoad
}
