import { speedOptions } from './preferences'
import type { Controls, Playback, VideoEq } from './types'

export function stepPlaybackSpeed(speed: number, direction: number) {
  if (direction > 0)
    return speedOptions.find((n) => n > speed + 0.001) ?? speedOptions[speedOptions.length - 1]
  return [...speedOptions].reverse().find((n) => n < speed - 0.001) ?? speedOptions[0]
}

// Both the transparent Electron HUD and the native mpv video can own the keyboard.
// Resolve relative operations against the player's current state, not a renderer snapshot.
type DirectControl = Exclude<Controls, { action: 'shortcut' }>
function binding(label: string, command: (state: Playback) => DirectControl, repeat = false) {
  return { label, command, repeat }
}
function eqStep(key: keyof VideoEq, name: string, step: number) {
  return binding(
    name,
    (p) => ({
      action: 'setEq',
      eq: { [key]: Math.max(-50, Math.min(50, (p.eq?.[key] ?? 0) + step)) },
    }),
    true,
  )
}
export const playerShortcuts = {
  x: binding('降低倍速', (p) => ({ action: 'speed', value: stepPlaybackSpeed(p.speed, -1) }), true),
  c: binding('提高倍速', (p) => ({ action: 'speed', value: stepPlaybackSpeed(p.speed, 1) }), true),
  z: binding('恢复 1×', () => ({ action: 'speed', value: 1 })),
  'Ctrl+e': binding('保存原画截图（无字幕）', () => ({ action: 'screenshot', withSub: false })),
  'Ctrl+Alt+e': binding('保存含字幕截图', () => ({ action: 'screenshot', withSub: true })),
  w: eqStep('brightness', '亮度', -1),
  e: eqStep('brightness', '亮度', 1),
  r: eqStep('contrast', '对比度', -1),
  t: eqStep('contrast', '对比度', 1),
  y: eqStep('saturation', '饱和度', -1),
  u: eqStep('saturation', '饱和度', 1),
  'Alt+w': eqStep('gamma', 'Gamma', -1),
  'Alt+e': eqStep('gamma', 'Gamma', 1),
  q: binding('还原画面调色', () => ({ action: 'resetEq' })),
  'Alt+k': binding('旋转 90°', (p) => ({
    action: 'rotate',
    angle: (((p.rotate ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
  })),
  'Ctrl+z': binding('水平镜像', () => ({ action: 'toggleHflip' })),
  'Ctrl+p': binding('垂直翻转', () => ({ action: 'toggleVflip' })),
  UP: binding(
    '增大音量',
    (p) => ({ action: 'volume', value: Math.min(p.volumeMax ?? 100, p.volume + 5) }),
    true,
  ),
  DOWN: binding('减小音量', (p) => ({ action: 'volume', value: Math.max(0, p.volume - 5) }), true),
  m: binding('静音 / 取消静音', () => ({ action: 'mute' })),
  '.': binding('下一帧', () => ({ action: 'frameStep' }), true),
  ',': binding('上一帧', () => ({ action: 'frameBackStep' }), true),
} as const
export type PlayerShortcut = keyof typeof playerShortcuts
export const shortcutKeys = Object.keys(playerShortcuts) as PlayerShortcut[]
export function isPlayerShortcut(key: string): key is PlayerShortcut {
  return Object.hasOwn(playerShortcuts, key)
}
export function matchPlayerShortcut(
  key: string,
  ctrl: boolean,
  alt: boolean,
  shift: boolean,
  meta: boolean,
) {
  if (shift || meta) return
  const base = key === 'ArrowUp' ? 'UP' : key === 'ArrowDown' ? 'DOWN' : key.toLowerCase()
  const chord = (ctrl ? 'Ctrl+' : '') + (alt ? 'Alt+' : '') + base
  return isPlayerShortcut(chord) ? chord : undefined
}
