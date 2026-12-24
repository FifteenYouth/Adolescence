import { z } from 'zod'
import { resizeEdges } from '../shared/miniWindow'
import { shortcutKeys } from '../shared/playerShortcuts'
import { videoSettingsSections } from '../shared/types'
import { isAbsolute, win32 } from 'node:path'
import { isSubtitleFile } from '../shared/subtitles'

export class UserError extends Error {}
export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/)
export const endpoint = z.object({
  url: z.string().trim().max(2048),
  userAgent: z
    .string()
    .trim()
    .regex(/^[ -~]{0,512}$/),
  referer: z.union([
    z.literal(''),
    z
      .url({ protocol: /^https?$/ })
      .regex(/^[!-~]+$/)
      .max(2048),
  ]),
})
export const login = endpoint.extend({
  username: z.string().trim().min(1).max(256),
  password: z.string().max(4096),
})
export const browse = z.object({
  library: z.union([z.literal(''), id]),
  subPath: z.string().max(512).optional(),
  search: z.string().trim().max(128),
  offset: z.int().min(0),
  mode: z.enum(['home', 'library', 'favorites', 'history', 'resume', 'shelf']).optional(),
  sort: z
    .enum(['DateCreated', 'CommunityRating', 'ProductionYear', 'SortName', 'DatePlayed'])
    .optional(),
  ascending: z.boolean().optional(),
  kind: z.enum(['Movie', 'Series', 'Video', 'Episode']).optional(),
  watched: z.boolean().optional(),
  year: z.int().min(1880).max(2100).optional(),
})
export const playInput = z.union([
  id,
  z.object({
    id,
    fromStart: z.boolean().optional(),
    sourceId: id.optional(),
    audioIndex: z.int().nonnegative().optional(),
    subtitleIndex: z.int().min(-1).optional(),
    resume: z.number().finite().min(0).max(1e8).optional(),
  }),
])
export const episodesInput = z.object({
  seriesId: id,
  seasonId: id,
})
export const setPlayedInput = z.object({
  id,
  played: z.boolean(),
})
export const subtitlePath = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .refine((v) => !/[\r\n\0]/.test(v) && isSubtitleFile(v) &&
    (isAbsolute(v) || (/^[a-z]:[\\/]/i.test(v) && win32.isAbsolute(v))) &&
    !/^[\\/]{2}[?.][\\/]/.test(v) && !/^\/\//.test(v), '请选择受支持的本地字幕文件。')
export const shaderPath = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .refine((v) => !/[\r\n\0]/.test(v) && /\.(glsl|hook)$/i.test(v), '不支持的着色器文件格式。')
export const bookmarkKey = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine((v) => !/[\r\n\0]/.test(v), '无效的书签标识。')
export const bookmarkInput = z.object({
  itemKey: bookmarkKey,
  time: z.number().finite().min(0).max(1e7),
  note: z.string().trim().max(240),
})
// This HUD-to-library port accepts semantic actions, never arbitrary settings,
// paths, URLs or DOM selectors.
export const playerMenuRequest = z.union([
  z.strictObject({ action: z.enum(['openFile', 'openFolder', 'openUrl']) }),
  z.strictObject({ action: z.literal('settings'), section: z.enum(videoSettingsSections).optional() }),
  z.strictObject({ action: z.literal('openLibraryFolder'), folderId: id }),
])
export const control = z.union([
  z.object({ action: z.literal('shortcut'), key: z.enum(shortcutKeys) }),
  z.object({ action: z.enum(['skipSegment', 'dismissSegment']) }),
  z.object({ action: z.enum(['next', 'previous', 'toggleAutoplay']) }),
  z.object({ action: z.enum(['jump', 'remove', 'variant']), index: z.int().nonnegative() }),
  z.object({ action: z.enum(['pause', 'stop', 'fullscreen', 'audio', 'subtitle', 'mute', 'focus']) }),
  z.object({
    action: z.literal('seek'),
    time: z.number().finite().min(0),
    scrub: z.boolean().optional(),
  }),
  z.object({ action: z.literal('seekBy'), delta: z.number().finite().min(-3600).max(3600) }),
  z.object({ action: z.literal('volume'), value: z.number().finite().min(0).max(150) }),
  z.object({ action: z.literal('speed'), value: z.number().finite().min(0.25).max(4) }),
  z.object({ action: z.literal('setAudio'), id: z.int().min(1) }),
  z.object({ action: z.literal('setSubtitle'), id: z.int().min(0) }),
  z.object({ action: z.literal('setSecondarySubtitle'), id: z.int().min(0) }),
  z.object({ action: z.literal('setAudioDelay'), value: z.number().finite().min(-30).max(30) }),
  z.object({ action: z.literal('adjustAudioDelay'), delta: z.number().finite().min(-10).max(10) }),
  z.object({ action: z.literal('setSubDelay'), value: z.number().finite().min(-60).max(60) }),
  z.object({ action: z.literal('adjustSubDelay'), delta: z.number().finite().min(-10).max(10) }),
  z.object({ action: z.literal('setAspect'), aspect: z.enum(['auto', '16:9', '4:3', '21:9']) }),
  z.object({ action: z.literal('setFit'), mode: z.enum(['contain', 'cover']) }),
  z.object({ action: z.literal('rotate'), angle: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]) }),
  z.object({
    action: z.literal('setEq'),
    eq: z.object({
      brightness: z.number().finite().min(-50).max(50).optional(),
      contrast: z.number().finite().min(-50).max(50).optional(),
      saturation: z.number().finite().min(-50).max(50).optional(),
      gamma: z.number().finite().min(-50).max(50).optional(),
    }),
  }),
  z.object({ action: z.literal('resetEq') }),
  z.object({ action: z.literal('abLoop') }),
  z.object({ action: z.literal('screenshot'), withSub: z.boolean() }),
  z.object({
    action: z.literal('setSleepTimer'),
    mode: z.enum(['off', 'end-of-file', 'minutes']),
    minutes: z.int().min(1).max(360).optional(),
  }),
  z.object({ action: z.literal('loadSubtitle'), path: subtitlePath }),
  z.object({ action: z.literal('hudLift'), active: z.boolean() }),
  z.object({ action: z.enum(['frameStep', 'frameBackStep', 'toggleHflip', 'toggleVflip']) }),
  z.object({ action: z.literal('setZoom'), value: z.number().finite().min(-1).max(2) }),
  z.object({ action: z.literal('setAudioDevice'), name: z.string().trim().min(1).max(256) }),
])
export const playerWindowCommand = z.union([
  z.strictObject({ action: z.literal('miniResize'), phase: z.literal('start'), edge: z.enum(resizeEdges) }),
  z.strictObject({ action: z.literal('miniResize'), phase: z.literal('move'), dx: z.number().finite().min(-65536).max(65536), dy: z.number().finite().min(-65536).max(65536) }),
  z.strictObject({ action: z.literal('miniResize'), phase: z.literal('end') }),
  z.object({ action: z.literal('arrow'), key: z.enum(['ArrowLeft', 'ArrowRight']), phase: z.enum(['down', 'up']) }),
  z.object({ action: z.enum(['close', 'minimize', 'maximize', 'fullscreen', 'mini', 'wake', 'sync']) }),
  z.object({ action: z.literal('pin'), pinned: z.boolean() }),
  z.object({
    action: z.literal('drag'),
    dx: z.number().finite().min(-4000).max(4000),
    dy: z.number().finite().min(-4000).max(4000),
  }),
])
export const ticks = (time: number) => Math.round(time * 10_000_000)
export const seconds = (n = 0) => n / 10_000_000

export function normalize(value: string) {
  const url = URL.parse(value.trim())
  if (
    !url ||
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new UserError('请填写完整的 HTTP 或 HTTPS 服务器地址，可包含 /emby 等子路径。')
  return url.href.replace(/\/+$/, '')
}

export function mediaURL(base: string, path: string, token: string) {
  const prefix = new URL(base)
  const route = path.replace(/^\/+/, '')
  const full =
    /^https?:\/\//i.test(path) || path.startsWith('//')
      ? new URL(path, base)
      : new URL(
          route.startsWith(prefix.pathname.slice(1) + '/')
            ? prefix.origin + '/' + route
            : base + '/' + route,
        )
  if (
    full.origin !== prefix.origin ||
    full.username ||
    full.password ||
    (prefix.pathname !== '/' && !full.pathname.startsWith(prefix.pathname + '/'))
  )
    throw new UserError('媒体地址超出服务器路径。')
  full.searchParams.set('api_key', token)
  return full.href
}
