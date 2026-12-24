import { execFile } from 'node:child_process'
import { posix, win32 } from 'node:path'
import { promisify } from 'node:util'
import type { StorageKind } from '../../shared/types'

const execFileAsync = promisify(execFile)

export type DetectedVolume = {
  drive: string
  label: string
  fs: string
  driveType: number
  busType: string
  serial: string
  guid: string
}

export type StoredVolumeRef = {
  id: string
  storageKind: StorageKind
  volumeSerial?: string | null
  volumeGuid?: string | null
  lastMountRoot: string
}

// Persisted paths carry their own dialect. A Windows drive or UNC share
// must round-trip as Windows data, even when a library is inspected off-device.
function pathFor(root: string) {
  return /^[a-z]:/i.test(root) || /^[\\/]{2}[^\\/]/.test(root) || root.startsWith('\\')
    ? win32 : root.startsWith('/') ? posix : process.platform === 'win32' ? win32 : posix
}

export function normalizeMountRoot(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return ''
  const match = /^([a-zA-Z]):/.exec(trimmed)
  if (match) return `${match[1].toUpperCase()}:\\`
  const dialect = pathFor(trimmed)
  const norm = dialect.normalize(trimmed)
  return norm.endsWith('\\') || norm.endsWith('/') ? norm : norm + dialect.sep
}

export function driveLetterOf(input: string): string {
  const match = /^([a-zA-Z]):/.exec(input.trim())
  return match ? match[1].toUpperCase() : ''
}

export function normalizeGuid(guid?: string | null): string {
  if (!guid) return ''
  return guid.trim().toLowerCase().replace(/\/+$/, '\\')
}

export function normalizeSerial(serial?: string | null): string {
  if (!serial) return ''
  return serial.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function inferStorageKind(v: Pick<DetectedVolume, 'driveType' | 'busType'>): StorageKind {
  if (v.driveType === 4) return 'cloud-mount'
  if (v.driveType === 2 || v.busType.trim().toUpperCase() === 'USB') return 'removable'
  return 'fixed'
}

export function makeVolumeId(
  kind: StorageKind,
  v: Pick<DetectedVolume, 'drive' | 'serial' | 'guid'>,
): string {
  const letter = driveLetterOf(v.drive)
  if (kind === 'removable') {
    const guidMatch = /\{([0-9a-fA-F-]+)\}/.exec(v.guid)
    const serial = normalizeSerial(v.serial)
    if (guidMatch) return `vol:${guidMatch[1].toUpperCase()}`
    if (serial) return `vol:SN-${serial}`
    return `vol:${letter || 'UNKNOWN'}:`
  }
  if (kind === 'cloud-mount') return `cloud:${letter || 'NET'}:`
  return `fixed:${letter || 'SYS'}:`
}

export function splitVolumePath(absPath: string): { root: string; relPath: string } {
  const dialect = pathFor(absPath.trim())
  const clean = dialect.normalize(absPath.trim())
  const parsed = dialect.parse(clean)
  const root = normalizeMountRoot(parsed.root || clean)
  let rel = clean.slice(parsed.root.length)
  while (rel.startsWith('\\') || rel.startsWith('/')) rel = rel.slice(1)
  rel = rel.replace(/\/+$/, '').replace(/\\+$/, '')
  return { root, relPath: rel }
}

export function resolveAbsolutePath(
  lastMountRoot: string,
  folderRelPath: string,
  itemRelPath?: string,
): string {
  const root = normalizeMountRoot(lastMountRoot)
  const parts = [root]
  if (folderRelPath) parts.push(folderRelPath)
  if (itemRelPath) parts.push(itemRelPath)
  return pathFor(root).join(...parts)
}

export function matchDetectedVolume(
  stored: StoredVolumeRef,
  detected: DetectedVolume[],
): DetectedVolume | undefined {
  if (stored.storageKind === 'removable') {
    const targetGuid = normalizeGuid(stored.volumeGuid)
    if (targetGuid) {
      const byGuid = detected.find((d) => normalizeGuid(d.guid) === targetGuid)
      if (byGuid) return byGuid
    }
    const targetSerial = normalizeSerial(stored.volumeSerial)
    if (targetSerial) {
      const bySerial = detected.find((d) => normalizeSerial(d.serial) === targetSerial)
      if (bySerial) return bySerial
    }
    // For removable volumes without guid/serial metadata, fall back to exact drive+id match only.
    if (!targetGuid && !targetSerial) {
      const root = normalizeMountRoot(stored.lastMountRoot)
      return detected.find(
        (d) => normalizeMountRoot(d.drive) === root && makeVolumeId('removable', d) === stored.id,
      )
    }
    return undefined
  }

  const storedRoot = normalizeMountRoot(stored.lastMountRoot)
  const byDrive = detected.find((d) => normalizeMountRoot(d.drive) === storedRoot)
  if (byDrive) return byDrive

  if (stored.storageKind === 'fixed') {
    const targetSerial = normalizeSerial(stored.volumeSerial)
    if (targetSerial) {
      return detected.find((d) => normalizeSerial(d.serial) === targetSerial)
    }
  }
  return undefined
}

const VOLUME_SCRIPT = [
  '$items = Get-Volume | Where-Object DriveLetter | ForEach-Object {',
  '  $d = "$($_.DriveLetter):"',
  "  $ld = Get-CimInstance Win32_LogicalDisk -Filter ('DeviceID=' + [char]39 + $d + [char]39) -ErrorAction SilentlyContinue",
  '  $bus = ""',
  '  try { $bus = [string](Get-Partition -DriveLetter $_.DriveLetter -ErrorAction SilentlyContinue | Get-Disk -ErrorAction SilentlyContinue).BusType } catch {}',
  '  [pscustomobject]@{',
  '    drive     = $d + "\\"',
  '    label     = [string]$_.FileSystemLabel',
  '    fs        = [string]$_.FileSystem',
  '    driveType = [int]$ld.DriveType',
  '    busType   = $bus',
  '    serial    = [string]$ld.VolumeSerialNumber',
  '    guid      = [string]$_.UniqueId',
  '  }',
  '}',
  'if ($null -eq $items) { "[]" } else { @($items) | ConvertTo-Json -Compress }',
].join('\n')

export function parseDetectedVolumesJson(raw: string): DetectedVolume[] {
  const text = raw.trim()
  if (!text) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  const arr = Array.isArray(parsed) ? parsed : [parsed]
  const result: DetectedVolume[] = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const drive = typeof rec.drive === 'string' ? normalizeMountRoot(rec.drive) : ''
    if (!drive) continue
    result.push({
      drive,
      label: typeof rec.label === 'string' ? rec.label : '',
      fs: typeof rec.fs === 'string' ? rec.fs : '',
      driveType: typeof rec.driveType === 'number' && Number.isFinite(rec.driveType) ? rec.driveType : 3,
      busType: typeof rec.busType === 'string' ? rec.busType : '',
      serial: typeof rec.serial === 'string' ? rec.serial : '',
      guid: typeof rec.guid === 'string' ? rec.guid : '',
    })
  }
  return result
}

export type VolumeDetector = () => Promise<DetectedVolume[]>

let cachedVolumes: { at: number; items: DetectedVolume[] } | null = null
let customDetector: VolumeDetector | null = null

export function setVolumeDetectorForTest(fn: VolumeDetector | null) {
  customDetector = fn
  cachedVolumes = null
}

export async function detectVolumes(force = false): Promise<DetectedVolume[]> {
  if (customDetector) return customDetector()
  if (process.platform !== 'win32') return []
  if (!force && cachedVolumes && Date.now() - cachedVolumes.at < 3000) {
    return cachedVolumes.items
  }
  try {
    const shell = 'powershell.exe'
    const { stdout } = await execFileAsync(
      shell,
      ['-NoProfile', '-NonInteractive', '-Command', VOLUME_SCRIPT],
      { timeout: 6000, windowsHide: true, maxBuffer: 1024 * 1024, encoding: 'utf8' },
    )
    const items = parseDetectedVolumesJson(stdout)
    cachedVolumes = { at: Date.now(), items }
    return items
  } catch {
    return cachedVolumes?.items ?? []
  }
}
