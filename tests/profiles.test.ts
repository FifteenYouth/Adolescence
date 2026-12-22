import { describe, expect, it } from 'vitest'
import { defaults } from '../src/shared/preferences'
import { DEFAULT_AUTO_PROFILES, matchesAutoProfile, mergeAutoProfiles, type AutoProfileRule } from '../src/main/player/profiles'

describe('Auto-Profiles matcher and priority merge', () => {
  it('matches path, resolution, HDR, codec, and sourceKind accurately', () => {
    const anime: AutoProfileRule = { ...DEFAULT_AUTO_PROFILES[0], enabled: true }
    expect(matchesAutoProfile(anime, { path: 'D:/Anime/Frieren/01.mkv' })).toBe(true)
    expect(matchesAutoProfile(anime, { path: 'D:/Movies/Dune.mkv' })).toBe(false)

    const hdr4k: AutoProfileRule = { ...DEFAULT_AUTO_PROFILES[1], enabled: true }
    expect(matchesAutoProfile(hdr4k, { height: 2160, hdr: true })).toBe(true)
    expect(matchesAutoProfile(hdr4k, { height: 2160, hdr: false })).toBe(false)
    expect(matchesAutoProfile(hdr4k, { height: 1080, hdr: true })).toBe(false)

    const cloud: AutoProfileRule = { ...DEFAULT_AUTO_PROFILES[2], enabled: true }
    expect(matchesAutoProfile(cloud, { sourceKind: 'cloud-mount' })).toBe(true)
    expect(matchesAutoProfile(cloud, { sourceKind: 'fixed' })).toBe(false)
  })

  it('lets smaller priority numbers win on conflicts and applies only allowlisted keys', () => {
    const rules: AutoProfileRule[] = [
      {
        id: 'low',
        name: '低优先级通用',
        enabled: true,
        priority: 50,
        match: { codec: ['hevc'] },
        apply: { renderPreset: 'fast', deband: false },
      },
      {
        id: 'high',
        name: '高优先级动画',
        enabled: true,
        priority: 10,
        match: { pathContains: ['Anime'] },
        apply: { renderPreset: 'high-quality', deband: true },
      },
    ]
    const { effective, matchedNames } = mergeAutoProfiles(defaults, rules, { path: 'D:/Anime/ep01.mkv', codec: 'HEVC' })
    expect(matchedNames).toEqual(['高优先级动画', '低优先级通用'])
    expect(effective.renderPreset).toBe('high-quality')
    expect(effective.deband).toBe(true)
  })
})