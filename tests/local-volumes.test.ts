import { describe, it, expect } from 'vitest'
import {
  inferStorageKind,
  makeVolumeId,
  matchDetectedVolume,
  normalizeMountRoot,
  parseDetectedVolumesJson,
  resolveAbsolutePath,
  splitVolumePath,
  type DetectedVolume,
} from '../src/main/local/volumes'

describe('local volumes', () => {
  it('infers fixed, removable, and cloud-mount storage kinds accurately', () => {
    expect(inferStorageKind({ driveType: 3, busType: 'NVMe' })).toBe('fixed')
    expect(inferStorageKind({ driveType: 3, busType: 'USB' })).toBe('removable')
    expect(inferStorageKind({ driveType: 2, busType: 'USB' })).toBe('removable')
    expect(inferStorageKind({ driveType: 4, busType: '' })).toBe('cloud-mount')
  })

  it('builds stable volume IDs for removable drives across letter changes', () => {
    const base: DetectedVolume = {
      drive: 'G:\\',
      label: 'MyPassport',
      fs: 'NTFS',
      driveType: 3,
      busType: 'USB',
      serial: 'A1B2-C3D4',
      guid: '\\\\?\\Volume{12345678-aaaa-bbbb-cccc-1234567890ab}\\',
    }
    const idG = makeVolumeId('removable', base)
    const idH = makeVolumeId('removable', { ...base, drive: 'H:\\' })
    expect(idG).toBe(idH)
    expect(idG).toBe('vol:12345678-AAAA-BBBB-CCCC-1234567890AB')

    const serialOnly = makeVolumeId('removable', { ...base, guid: '' })
    expect(serialOnly).toBe('vol:SN-A1B2C3D4')
  })

  it('remaps removable drive by GUID/serial even when drive letter shifts G: -> H:', () => {
    const stored = {
      id: 'vol:SN-A1B2C3D4',
      storageKind: 'removable' as const,
      volumeSerial: 'A1B2C3D4',
      volumeGuid: '\\\\?\\Volume{aaaa0000-1111-2222-3333-444455556666}\\',
      lastMountRoot: 'G:\\',
    }
    const hit = matchDetectedVolume(stored, [
      { drive: 'C:\\', label: 'OS', fs: 'NTFS', driveType: 3, busType: 'NVMe', serial: 'FFFF', guid: '' },
      { drive: 'H:\\', label: 'MyPassport', fs: 'NTFS', driveType: 3, busType: 'USB', serial: 'A1B2-C3D4', guid: '\\\\?\\Volume{AAAA0000-1111-2222-3333-444455556666}\\' },
    ])
    expect(hit?.drive).toBe('H:\\')
    expect(resolveAbsolutePath(hit!.drive, 'Movies', 'Dune.mkv')).toBe('H:\\Movies\\Dune.mkv')
  })

  it('never falsely matches a different removable drive plugged into the old letter', () => {
    const stored = {
      id: 'vol:SN-A1B2C3D4',
      storageKind: 'removable' as const,
      volumeSerial: 'A1B2C3D4',
      volumeGuid: null,
      lastMountRoot: 'G:\\',
    }
    const hit = matchDetectedVolume(stored, [
      { drive: 'G:\\', label: 'OtherUSB', fs: 'exFAT', driveType: 2, busType: 'USB', serial: '99998888', guid: '' },
    ])
    expect(hit).toBeUndefined()
  })

  it('round-trips physical folder and single-file paths from their own volume dialect', () => {
    for (const [path, canonical] of [
      ['G:/动画/作品.mkv', 'G:\\动画\\作品.mkv'],
      ['\\\\storage\\video\\剧集\\A.mkv', '\\\\storage\\video\\剧集\\A.mkv'],
      ['/mnt/series/Episode.mkv', '/mnt/series/Episode.mkv'],
    ]) {
      const { root, relPath } = splitVolumePath(path)
      expect(resolveAbsolutePath(root, '', relPath)).toBe(canonical)
    }
  })

  it('splits and normalizes Windows paths cleanly', () => {
    expect(normalizeMountRoot('d:/')).toBe('D:\\')
    expect(splitVolumePath('G:\\Videos\\Movies\\')).toEqual({
      root: 'G:\\',
      relPath: 'Videos\\Movies',
    })
    const parsed = parseDetectedVolumesJson(JSON.stringify({ drive: 'e:\\', label: 'Ext', fs: 'NTFS', driveType: 3, busType: 'USB', serial: '1122', guid: '' }))
    expect(parsed).toHaveLength(1)
    expect(parsed[0].drive).toBe('E:\\')
  })
})