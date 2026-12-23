import { ChildProcess, spawn } from 'node:child_process'
import { createConnection, Socket } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import { Player } from '../src/main/player/mpv'
import { PlayerWindow } from '../src/main/player/window'
import { defaults, holdSpeedOptions, speedOptions } from '../src/shared/preferences'
import { control } from '../src/main/utils'
import type { Playback } from '../src/shared/types'

vi.mock('electron', () => ({ screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) } }))
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: vi.fn(),
}))
vi.mock('node:net', async (original) => ({
  ...(await original<typeof import('node:net')>()),
  createConnection: vi.fn(),
}))

// Exercise the production mpv message reader, arrow timer and HUD broadcaster.
// Substitute only the child process, IPC socket and native window endpoints.
function playing(holdSpeed = 2.5) {
  vi.useFakeTimers()
  const send = vi.fn<(_channel: string, p: Playback) => void>()
  const visible = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false }
  const hud = new PlayerWindow('', {
    onClose: vi.fn(),
    onArrow: vi.fn(),
    onFullscreenChange: vi.fn(),
  })
  Object.assign(hud, { host: visible, hud: { ...visible, webContents: { send } }, hudReady: true })
  const latest = () => send.mock.lastCall?.[1]

  const socket = new Socket()
  const write = vi.spyOn(socket, 'write').mockReturnValue(true)
  vi.mocked(spawn).mockReturnValue(new ChildProcess())
  vi.mocked(createConnection).mockReturnValue(socket)
  const player = new Player(process.execPath, (p) => hud.broadcast(p), undefined, {
    ...defaults,
    holdSpeed,
  })
  player.open({ title: 'fixture', url: 'https://example.invalid/fixture.mp4' })
  socket.emit('connect')
  const event = (e: object) => socket.emit('data', JSON.stringify(e) + '\n')
  for (const name of ['start-file', 'file-loaded', 'playback-restart']) event({ event: name })
  event({ event: 'property-change', name: 'speed', data: 1.75 })
  expect(player.state.status).toBe('playing')
  write.mockClear()
  const commands = () => write.mock.calls.map(([line]) => JSON.parse(String(line)).command)
  return { player, hud, latest, commands }
}

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

it.each(holdSpeedOptions)(
  'uses the applied %s× on the first hold snapshot and restores the prior rate',
  (rate) => {
    const { player, latest, commands } = playing(rate)
    vi.advanceTimersByTime(defaults.hudHideDelayMs)
    expect(latest()?.controlsHidden).toBe(true)
    player.arrow('ArrowRight', 'down')
    vi.advanceTimersByTime(defaults.holdDelayMs)
    expect(commands()).toContainEqual(['set_property', 'speed', rate])
    // The badge must not wait for the asynchronous speed property observation.
    expect(latest()).toMatchObject({ boostSpeed: rate, controlsHidden: true, speed: 1.75 })
    player.arrow('ArrowRight', 'up')
    expect(commands()).toContainEqual(['set_property', 'speed', 1.75])
    expect(commands().some(([cmd]) => cmd === 'seek')).toBe(false)
    expect(latest()?.boostSpeed).toBeUndefined()
    expect(latest()?.controlsHidden).toBe(true)
  },
)

it('keeps a short hold quiet even if controls were visible; still wakes on a tap or mouse input', () => {
  const { player, hud, commands, latest } = playing()
  expect(latest()?.controlsHidden).toBe(false)
  player.arrow('ArrowLeft', 'down')
  vi.advanceTimersByTime(defaults.holdDelayMs)
  player.arrow('ArrowLeft', 'released') // native key-state fallback
  player.arrow('ArrowLeft', 'up') // the delayed Chromium key-up must not seek
  expect(latest()?.controlsHidden).toBe(true)
  expect(commands().some(([cmd]) => cmd === 'seek')).toBe(false)
  hud.wakeHud()
  expect(latest()?.controlsHidden).toBe(false)
  vi.advanceTimersByTime(defaults.hudHideDelayMs)
  player.arrow('ArrowRight', 'down')
  player.arrow('ArrowRight', 'up')
  expect(commands()).toContainEqual(['seek', defaults.seekForwardSeconds, 'absolute+exact'])
  expect(latest()).toMatchObject({ seeking: true, controlsHidden: false })
})

it('does not dismiss explicitly pinned controls, and blur releases a boost', () => {
  const { player, hud, commands, latest } = playing()
  hud.handleCommand({ action: 'pin', pinned: true })
  player.arrow('ArrowRight', 'down')
  vi.advanceTimersByTime(defaults.holdDelayMs)
  player.arrow('', 'cancel')
  expect(commands()).toContainEqual(['set_property', 'speed', 1.75])
  expect(latest()?.boostSpeed).toBeUndefined()
  expect(latest()?.controlsHidden).toBe(false)
})

it('accepts every menu preset in the playback IPC, through 4×', () => {
  expect(speedOptions.filter((speed) => speed > 2)).toEqual([2.5, 3, 3.5, 4])
  for (const value of speedOptions) {
    expect(control.safeParse({ action: 'speed', value }).success).toBe(true)
  }
  expect(control.safeParse({ action: 'speed', value: 4.5 }).success).toBe(false)
})
