import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ChildProcess, spawn } from 'node:child_process'
import { createConnection, Socket } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import { Player } from '../src/main/player/mpv'
import { PlayerWindow } from '../src/main/player/window'
import { defaults, holdSpeedOptions, speedOptions } from '../src/shared/preferences'
import { control, playerMenuRequest } from '../src/main/utils'
import { idle, type Playback } from '../src/shared/types'
import {
  matchPlayerShortcut,
  playerShortcuts,
  shortcutKeys,
  type PlayerShortcut,
} from '../src/shared/playerShortcuts'
import { resumeElapsed } from '../src/shared/playbackTime'

const { cursor } = vi.hoisted(() => ({ cursor: { x: 0, y: 0 } }))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class BrowserWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
    })
    visible = false
    show() {
      this.visible = true
      this.emit('focus')
    }
    showInactive() {
      this.visible = true
    }
    hide() { this.visible = false }
    focus() { this.emit('focus') }
    isVisible() {
      return this.visible
    }
    isDestroyed() {
      return false
    }
    isMinimized() {
      return false
    }
    setBounds() {}
    getContentBounds() {
      return { x: 0, y: 0, width: 800, height: 600 }
    }
    getNativeWindowHandle() {
      return Buffer.alloc(8)
    }
    loadURL() {
      return Promise.resolve()
    }
    loadFile() {
      this.webContents.emit('did-finish-load')
      return Promise.resolve()
    }
    destroy() {
      this.visible = false
    }
  }
  return {
    app: { isPackaged: true },
    BrowserWindow,
    screen: { getCursorScreenPoint: () => ({ ...cursor }) },
  }
})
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
  const visible = {
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
  }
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
  const bindings: unknown[][] = write.mock.calls
    .map(([line]) => JSON.parse(String(line)).command)
    .filter(([name]) => name === 'keybind')
  const event = (e: object) => socket.emit('data', JSON.stringify(e) + '\n')
  for (const name of ['start-file', 'file-loaded', 'playback-restart']) event({ event: name })
  event({ event: 'property-change', name: 'speed', data: 1.75 })
  expect(player.state.status).toBe('playing')
  write.mockClear()
  const commands = () => write.mock.calls.map(([line]) => JSON.parse(String(line)).command)
  const messages = () => write.mock.calls.map(([line]) => JSON.parse(String(line)))
  return { player, hud, latest, commands, messages, event, bindings }
}

it('leaves subtitles at their original position unless lift is enabled, and restores them live', () => {
  const { player, commands } = playing()
  const prefs = { ...defaults, holdSpeed: 2.5, position: 98 }
  player.configure(prefs)
  player.control({ action: 'hudLift', active: true })
  expect(commands().filter(c => c[1] === 'sub-pos')).toEqual([['set_property', 'sub-pos', 98]])
  player.configure({ ...prefs, liftSubtitlesWithHud: true })
  player.configure(prefs)
  expect(commands().filter(c => c[1] === 'sub-pos').map(c => c[2])).toEqual([98, 88, 98])
})

it('applies changed playback defaults without spamming mpv on unrelated settings or breaking a held key', () => {
  const { player, commands } = playing()
  const prefs = { ...defaults, holdSpeed: 2.5, theme: 'dark' as const }
  player.configure(prefs)
  expect(commands()).toEqual([])
  player.configure({ ...prefs, speed: 2 })
  expect(commands()).toEqual([['set_property', 'speed', 2]])
  expect(player.state.speed).toBe(2)
  player.arrow('ArrowRight', 'down')
  vi.advanceTimersByTime(prefs.holdDelayMs + 1)
  player.configure({ ...prefs, speed: 3 })
  expect(commands().filter(c => c[1] === 'speed').at(-1)).toEqual(['set_property', 'speed', 2.5])
  player.arrow('ArrowRight', 'up')
  expect(commands().filter(c => c[1] === 'speed').at(-1)).toEqual(['set_property', 'speed', 3])
  expect(player.state.speed).toBe(3)
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  cursor.x = cursor.y = 0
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

it('keeps holds and tap seeks quiet even if controls were previously visible', () => {
  const { player, hud, commands, latest } = playing()
  expect(latest()?.controlsHidden).toBe(true)
  hud.wakeHud()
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
  expect(latest()).toMatchObject({ seeking: true, controlsHidden: true })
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

it('allows only named video preference destinations from the player settings menu', () => {
  for (const section of ['shaders', 'hdr', 'decoder', 'deinterlace']) {
    const input = { action: 'settings', section }
    expect(playerMenuRequest.parse(input)).toEqual(input)
  }
  expect(playerMenuRequest.parse({ action: 'settings' })).toEqual({ action: 'settings' })
  expect(playerMenuRequest.safeParse({ action: 'openUrl', section: 'shaders' }).success).toBe(false)
  expect(playerMenuRequest.safeParse({ action: 'settings', section: 'arbitrary' }).success).toBe(false)
  expect(playerMenuRequest.safeParse({ action: 'settings', path: 'anything' }).success).toBe(false)
  expect(playerMenuRequest.parse({ action: 'openLibraryFolder', folderId: 'root-a' })).toEqual({ action: 'openLibraryFolder', folderId: 'root-a' })
  expect(playerMenuRequest.safeParse({ action: 'openLibraryFolder', folderId: 'C:/folder' }).success).toBe(false)
  expect(playerMenuRequest.safeParse({ action: 'openLibraryFolder', folderId: 'root-a', path: 'C:/folder' }).success).toBe(false)
})

it('routes an embedded right-click to the HUD in monitor-relative DIPs and returns from the library modal without stopping the video', async () => {
  vi.useFakeTimers()
  const close = vi.fn(), pause = vi.fn()
  const player = new PlayerWindow('', { onClose: close, onArrow: vi.fn(), onFullscreenChange: vi.fn(), onPauseForMinimize: pause })
  await player.open()
  const host = player.dialogParent!
  const overlay = (player as unknown as { hud: import('electron').BrowserWindow }).hud
  vi.spyOn(host, 'getContentBounds').mockReturnValue({ x: -1200, y: 90, width: 800, height: 600 })
  cursor.x = -850; cursor.y = 305
  player.showNativeContextMenu()
  expect(overlay.webContents.send).toHaveBeenCalledWith('player-context-menu', { x: 350, y: 215 })
  vi.mocked(overlay.webContents.send).mockClear()
  cursor.x = -300
  player.showNativeContextMenu()
  expect(overlay.webContents.send).not.toHaveBeenCalledWith('player-context-menu', expect.anything())
  player.yieldForAppDialog()
  expect(host.isVisible()).toBe(false)
  expect(overlay.isVisible()).toBe(false)
  player.broadcast({ ...idle, status: 'playing', videoReady: true })
  expect(overlay.isVisible()).toBe(false)
  player.returnFromAppDialog()
  expect(host.isVisible()).toBe(true)
  expect(overlay.isVisible()).toBe(true)
  expect(close).not.toHaveBeenCalled()
  expect(pause).not.toHaveBeenCalled()
  player.close()
  player.returnFromAppDialog()
  expect(player.isOpen).toBe(false)
  const { bindings } = playing()
  expect(bindings).toContainEqual(['keybind', 'MBTN_RIGHT', 'nonrepeatable script-message player-context-menu'])
})

it('opens the real window lifecycle with hidden controls and routes native host keys only once', async () => {
  vi.useFakeTimers()
  const onShortcut = vi.fn(),
    onArrow = vi.fn()
  const hud = new PlayerWindow('', {
    onClose: vi.fn(),
    onFullscreenChange: vi.fn(),
    onShortcut,
    onArrow,
  })
  await hud.open()
  const { host, hud: overlay } = hud as unknown as {
    host: import('electron').BrowserWindow
    hud: import('electron').BrowserWindow
  }
  const send = vi.mocked(overlay.webContents.send)
  hud.broadcast({ ...idle, status: 'loading', time: 283 })
  hud.broadcast({ ...idle, status: 'playing', time: 283, videoReady: true })
  host.emit('focus')
  send.mockClear()
  hud.handleCommand({ action: 'sync' })
  expect(send.mock.calls).toHaveLength(1)
  expect(send.mock.calls.every(([, p]) => p.controlsHidden)).toBe(true)
  const input = { key: 'e', control: true, alt: true, type: 'keyDown' }
  const event = { preventDefault: vi.fn() }
  host.webContents.emit('before-input-event', event, input)
  host.webContents.emit('before-input-event', event, { ...input, isAutoRepeat: true })
  overlay.webContents.emit('before-input-event', event, input)
  expect(onShortcut.mock.calls).toEqual([['Ctrl+Alt+e']])
  hud.handleCommand({ action: 'arrow', key: 'ArrowRight', phase: 'down' })
  hud.handleCommand({ action: 'arrow', key: 'ArrowRight', phase: 'up' })
  expect(onArrow.mock.calls).toEqual([
    ['ArrowRight', 'down'],
    ['ArrowRight', 'up'],
  ])
  hud.close()
})

it('only genuine pointer movement wakes transport; status changes still reach their own overlays', () => {
  const { player, hud, latest } = playing()
  const p = player.state
  hud.broadcast({ ...p, videoReady: true, time: 123, toast: { id: 7, text: '提示' } })
  expect(latest()).toMatchObject({ controlsHidden: true, toast: { id: 7 } })
  hud.broadcast({ ...p, buffering: true, bufferPercent: 67 })
  expect(latest()).toMatchObject({ controlsHidden: true, buffering: true, bufferPercent: 67 })
  vi.advanceTimersByTime(160)
  expect(latest()?.controlsHidden).toBe(true)
  cursor.x = 220
  vi.advanceTimersByTime(80)
  expect(latest()?.controlsHidden).toBe(false)
  vi.advanceTimersByTime(defaults.hudHideDelayMs)
  expect(latest()?.controlsHidden).toBe(true)
  hud.broadcast({ ...p, status: 'paused' })
  expect(latest()?.controlsHidden).toBe(false)
  hud.broadcast({ ...p, status: 'playing' })
  expect(latest()?.controlsHidden).toBe(true)
  hud.broadcast({ ...p, timelineId: 'episode-2', status: 'loading' })
  hud.broadcast({ ...p, timelineId: 'episode-2', time: 0 })
  expect(latest()?.controlsHidden).toBe(true)
  hud.handleCommand({ action: 'pin', pinned: true })
  hud.broadcast({ ...p, toast: { id: 8, text: '打开菜单' } })
  expect(latest()?.controlsHidden).toBe(false)
  hud.handleCommand({ action: 'pin', pinned: false })
  hud.configure({ ...defaults, hideControlsOnPause: true })
  hud.broadcast({ ...p, status: 'paused' })
  expect(latest()?.controlsHidden).toBe(true)
  hud.broadcast({ ...p, status: 'failed' })
  expect(latest()?.controlsHidden).toBe(false)
})

it('allowlists the same shortcuts for DOM, native mpv and renderer IPC', () => {
  const { bindings, event, commands, player, latest } = playing()
  for (const key of shortcutKeys) {
    expect(control.safeParse({ action: 'shortcut', key }).success).toBe(true)
    expect(bindings).toContainEqual([
      'keybind',
      key,
      `${playerShortcuts[key].repeat ? 'repeatable' : 'nonrepeatable'} script-message player-shortcut ${key}`,
    ])
  }
  const press = (key: string) => event({ event: 'client-message', args: ['player-shortcut', key] })
  expect(matchPlayerShortcut('E', true, false, false, false)).toBe('Ctrl+e')
  expect(matchPlayerShortcut('e', true, true, false, false)).toBe('Ctrl+Alt+e')
  expect(matchPlayerShortcut('e', true, true, true, false)).toBeUndefined()
  expect(matchPlayerShortcut('e', true, false, false, true)).toBeUndefined()
  for (const key of ['__proto__', 'quit', 'Ctrl+c']) {
    expect(control.safeParse({ action: 'shortcut', key }).success).toBe(false)
    press(key)
  }
  expect(commands()).toHaveLength(0)
  press('c')
  press('c')
  expect(player.state.speed).toBe(2.5)
  press('x')
  expect(player.state.speed).toBe(2)
  press('z')
  expect(player.state.speed).toBe(1)
  for (let i = 0; i < 10; i++) press('c')
  expect(player.state.speed).toBe(4)
  for (const key of ['e', 't', 'u', 'Alt+e']) press(key)
  expect(player.state.eq).toEqual({ brightness: 1, contrast: 1, saturation: 1, gamma: 1 })
  press('w')
  press('r')
  press('y')
  press('Alt+w')
  expect(player.state.eq).toEqual({ brightness: 0, contrast: 0, saturation: 0, gamma: 0 })
  for (let i = 0; i < 53; i++) press('w')
  expect(player.state.eq?.brightness).toBe(-50)
  press('q')
  expect(player.state.eq).toEqual({ brightness: 0, contrast: 0, saturation: 0, gamma: 0 })
  press('Alt+k')
  press('Ctrl+z')
  press('Ctrl+p')
  press('m')
  press('DOWN')
  expect(commands()).toContainEqual(['set_property', 'video-rotate', 90])
  expect(player.state).toMatchObject({ hflip: true, vflip: true, volume: 95 })
  expect(commands()).toContainEqual(['cycle', 'mute'])
  expect(latest()?.controlsHidden).toBe(true)
})

it('saves screenshots through the existing mpv pipe and only confirms successful output', () => {
  const { player, event, messages, latest } = playing()
  const shot = (key: PlayerShortcut) => {
    player.control({ action: 'shortcut', key })
    return messages().at(-1)
  }
  const raw = shot('Ctrl+e'),
    withSub = shot('Ctrl+Alt+e')
  expect(raw.command).toEqual(['screenshot', 'video'])
  expect(withSub.command).toEqual(['screenshot', 'subtitles'])
  expect(player.state.toast).toBeUndefined()
  event({ request_id: withSub.request_id, error: 'success' })
  expect(latest()).toMatchObject({ controlsHidden: true, toast: { text: '已保存含字幕截图' } })
  event({ request_id: raw.request_id, error: 'command error' })
  expect(player.state.toast?.text).toBe('截图失败，未保存')
})

it('shows saved elapsed seconds, including unknown total and hour-long titles, never a bogus zero or endpoint', () => {
  expect(resumeElapsed(83.9, 700)).toBe('01:23')
  expect(resumeElapsed(5025, 0)).toBe('01:23:45')
  for (const position of [0, 0.5, -5, NaN, Infinity, 100, 101])
    expect(resumeElapsed(position, 100)).toBeUndefined()
})


it('waits for mpv to confirm an external subtitle and reports invalid TXT without changing tracks', () => {
  const { player, event, messages, latest } = playing()
  const dir = mkdtempSync(join(tmpdir(), 'ado-sub-ipc-'))
  try {
    const timed = join(dir, 'timed.txt')
    writeFileSync(timed, '1\n00:00:00,000 --> 00:00:02,000\n字幕\n')
    player.control({ action: 'loadSubtitle', path: timed })
    const request = messages().at(-1)
    expect(request.command).toEqual(['sub-add', timed, 'cached'])
    expect(player.state.toast).toBeUndefined()
    event({ request_id: request.request_id, error: 'success' })
    expect(latest()?.toast?.text).toBe('已加载外挂字幕')
    player.control({ action: 'loadSubtitle', path: timed })
    event({ request_id: messages().at(-1).request_id, error: 'command error' })
    expect(latest()?.toast?.text).toContain('加载失败')
    const note = join(dir, 'plain.txt')
    writeFileSync(note, 'A plain text note')
    const count = messages().length
    player.control({ action: 'loadSubtitle', path: note })
    expect(messages()).toHaveLength(count)
    expect(latest()?.toast?.text).toContain('时间轴')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
