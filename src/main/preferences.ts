import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { defaults, fonts, colors, type Preferences } from '../shared/preferences'
import { UserError } from './utils'

const mode = z.enum(['off', 'ask', 'auto'])
const duration = z.int().min(0).max(600)
const schema = z.strictObject({
  autoplay: z.boolean(),
  speed: z.literal([0.75, 1, 1.25, 1.5, 1.75, 2]),
  hwdec: z.enum(['auto-safe', 'd3d11va', 'no']),
  intro: mode,
  credits: mode,
  introSeconds: duration,
  creditsSeconds: duration,
  font: z.enum(fonts),
  size: z.int().min(20).max(72),
  color: z.enum(colors),
  outline: z.number().min(0).max(5).multipleOf(0.5),
  position: z.int().min(65).max(100),
  overrideAss: z.boolean(),
  cacheMB: z.literal([64, 150, 256, 512, 1024]),
  cacheSeconds: z.literal([15, 30, 60, 120, 300, 600]),
})

export class PreferenceStore {
  value: Preferences = { ...defaults }
  constructor(private path: string) {
    try {
      this.value = schema.parse({ ...defaults, ...JSON.parse(readFileSync(path, 'utf8')) })
    } catch {
      /* First launch or an unreadable preferences file. Never touch accounts here. */
    }
  }
  save(input: unknown) {
    const parsed = schema.safeParse(input)
    if (!parsed.success) throw new UserError('请检查设置范围，片头和片尾时长应为 0 到 600 秒的整数。')
    try {
      writeFileSync(this.path + '.tmp', JSON.stringify(parsed.data, null, 2))
      renameSync(this.path + '.tmp', this.path)
    } catch {
      throw new UserError('设置未保存，请检查磁盘空间和目录权限。')
    }
    this.value = parsed.data
    return this.value
  }
}

export function subtitleOptions(p: Preferences) {
  return {
    'sub-font': p.font,
    'sub-font-size': p.size,
    'sub-color': p.color,
    'sub-outline-size': p.outline,
    'sub-pos': p.position,
    'sub-ass-override': p.overrideAss ? 'force' : 'no',
  }
}
export function playerOptions(p: Preferences) {
  return Object.entries({
    ...subtitleOptions(p),
    hwdec: p.hwdec,
    speed: p.speed,
    'cache-secs': p.cacheSeconds,
    'demuxer-max-bytes': p.cacheMB * 1024 * 1024,
    'demuxer-max-back-bytes': Math.floor(p.cacheMB / 3) * 1024 * 1024,
  }).map(([name, value]) => '--' + name + '=' + value)
}
