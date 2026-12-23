import { app, BrowserWindow, screen, type WebFrameMain } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defaults, type Preferences } from '../../shared/preferences'
import type { Playback, PlayerWindowCommand } from '../../shared/types'

type WindowState = { bounds?: Electron.Rectangle; maximized?: boolean }

const HOST_HTML =
  'data:text/html;charset=utf-8,' +
  encodeURIComponent(
    '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden}</style></head><body></body></html>',
  )

export class PlayerWindow {
  private host?: BrowserWindow
  private hud?: BrowserWindow
  private hideTimer?: NodeJS.Timeout
  private pointerTimer?: NodeJS.Timeout
  private saveTimer?: NodeJS.Timeout
  private dragSize?: { width: number; height: number }
  private dragTimer?: NodeJS.Timeout
  private savedState?: WindowState
  private controlsHidden = false
  private pinned = false
  private closed = false
  private fullscreen = false
  private restoreBounds?: Electron.Rectangle
  private miniRestore?: { bounds: Electron.Rectangle; maximized: boolean }
  private lastPlayback?: Playback
  private hudReady = false

  constructor(
    private root: string,
    private callbacks: {
      onClose: () => void
      onArrow: (key: string, phase: string) => void
      onFullscreenChange: (fullscreen: boolean) => void
      onPauseForMinimize?: () => void
      onHudVisibilityChange?: (visible: boolean) => void
    },
    private preferences: Preferences = defaults,
    private statePath?: string,
  ) {
    this.savedState = this.loadState()
  }

  configure(next: Preferences) {
    this.preferences = next
    if (!this.isOpen) return
    if (this.shouldStayVisible()) {
      this.wakeHud()
    } else {
      this.scheduleHide()
    }
  }

  private loadState(): WindowState | undefined {
    if (!this.statePath) return undefined
    try {
      const raw = JSON.parse(readFileSync(this.statePath, 'utf8')) as Partial<WindowState>
      if (!raw || typeof raw !== 'object') return undefined
      const out: WindowState = {}
      if (
        raw.bounds &&
        typeof raw.bounds.x === 'number' &&
        typeof raw.bounds.y === 'number' &&
        typeof raw.bounds.width === 'number' &&
        typeof raw.bounds.height === 'number' &&
        Number.isFinite(raw.bounds.x) &&
        Number.isFinite(raw.bounds.y) &&
        Number.isFinite(raw.bounds.width) &&
        Number.isFinite(raw.bounds.height) &&
        raw.bounds.width >= 640 &&
        raw.bounds.height >= 380
      ) {
        out.bounds = {
          x: Math.round(raw.bounds.x),
          y: Math.round(raw.bounds.y),
          width: Math.round(raw.bounds.width),
          height: Math.round(raw.bounds.height),
        }
      }
      if (typeof raw.maximized === 'boolean') out.maximized = raw.maximized
      return out
    } catch {
      return undefined
    }
  }

  private writeState(state: WindowState) {
    if (!this.statePath) return
    try {
      mkdirSync(dirname(this.statePath), { recursive: true })
      const tmp = this.statePath + '.tmp'
      writeFileSync(tmp, JSON.stringify(state), 'utf8')
      renameSync(tmp, this.statePath)
    } catch {
      // Ignore persistence errors so window lifecycle is never blocked.
    }
  }

  private captureState(): WindowState | undefined {
    if (!this.host || this.host.isDestroyed() || this.host.isMinimized()) return undefined
    if (this.fullscreen || this.miniRestore) return undefined
    return {
      bounds: this.host.getNormalBounds(),
      maximized: this.host.isMaximized(),
    }
  }

  private scheduleSaveState() {
    if (!this.statePath || !this.preferences.rememberWindow) return
    const next = this.captureState()
    if (!next) return
    this.savedState = next
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      if (this.savedState && this.preferences.rememberWindow) this.writeState(this.savedState)
    }, 300)
  }

  private clearSaveTimer() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = undefined
    }
  }

  private clearDragState() {
    if (this.dragTimer) {
      clearTimeout(this.dragTimer)
      this.dragTimer = undefined
    }
    this.dragSize = undefined
  }

  private resolveInitialBounds(saved?: Electron.Rectangle): Electron.Rectangle | undefined {
    if (!this.preferences.rememberWindow || !saved) return undefined
    const displays = screen.getAllDisplays()
    const visible = displays.some(({ workArea }) => {
      const ix = Math.max(
        0,
        Math.min(saved.x + saved.width, workArea.x + workArea.width) - Math.max(saved.x, workArea.x),
      )
      const iy = Math.max(
        0,
        Math.min(saved.y + saved.height, workArea.y + workArea.height) -
          Math.max(saved.y, workArea.y),
      )
      return ix >= 100 && iy >= 80
    })
    if (visible) return saved
    const primary = screen.getPrimaryDisplay().workArea
    const width = Math.max(640, Math.min(1120, primary.width - 80))
    const height = Math.max(380, Math.min(650, primary.height - 80))
    return {
      x: Math.round(primary.x + (primary.width - width) / 2),
      y: Math.round(primary.y + (primary.height - height) / 2),
      width,
      height,
    }
  }

  private setControlsHidden(hidden: boolean) {
    if (this.controlsHidden === hidden) return
    this.controlsHidden = hidden
    this.callbacks.onHudVisibilityChange?.(!hidden)
  }

  get isOpen() {
    return !!this.host && !this.host.isDestroyed() && !this.closed
  }

  get hudFrame(): WebFrameMain | undefined {
    if (!this.hud || this.hud.isDestroyed()) return undefined
    return this.hud.webContents.mainFrame
  }

  get isFullScreen() {
    return this.fullscreen
  }

  getWid(): string {
    if (!this.host || this.host.isDestroyed()) throw new Error('播放窗口未就绪。')
    const buf = this.host.getNativeWindowHandle()
    return buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : String(buf.readUInt32LE(0))
  }

  async open(): Promise<string> {
    if (this.isOpen) {
      this.focus()
      return this.getWid()
    }
    this.closed = false
    this.lastPlayback = undefined
    this.controlsHidden = false
    this.pinned = false
    this.fullscreen = false
    this.restoreBounds = undefined
    this.miniRestore = undefined
    this.hudReady = false

    const initialBounds = this.resolveInitialBounds(this.savedState?.bounds)
    const windowIcon = this.root.toLowerCase().endsWith('.ico')
      ? this.root
      : join(this.root, 'prototype/assets/adolescence.ico')
    const host = new BrowserWindow({
      width: initialBounds?.width ?? 1120,
      height: initialBounds?.height ?? 650,
      ...(initialBounds ? { x: initialBounds.x, y: initialBounds.y } : {}),
      minWidth: 640,
      minHeight: 380,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      show: false,
      title: 'Adolescence',
      icon: windowIcon,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    host.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    host.webContents.on('will-navigate', (e) => e.preventDefault())

    const hud = new BrowserWindow({
      parent: host,
      icon: windowIcon,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    hud.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    hud.webContents.on('will-navigate', (e) => e.preventDefault())

    this.host = host
    this.hud = hud
    for (const win of [host, hud]) {
      win.webContents.on('before-input-event', (_event, input) => {
        const key = input.code === 'ArrowLeft' || input.code === 'ArrowRight' ? input.code : input.key
        if (key !== 'ArrowLeft' && key !== 'ArrowRight') return
        if (input.type === 'keyDown' && (input.control || input.alt || input.meta || input.shift)) return
        if (input.type !== 'keyDown' && input.type !== 'keyUp') return
        // Cancelling keyDown here also suppresses its matching keyUp in Chromium.
        // Prevent the default slider action in the HUD's DOM handler instead.
        if (input.type === 'keyDown' && input.isAutoRepeat) return
        // A tap wakes the controls through the seek event. Holding must stay unobtrusive.
        this.callbacks.onArrow(key, input.type === 'keyUp' ? 'up' : 'down')
      })
      win.on('blur', () => this.callbacks.onArrow('', 'cancel'))
    }

    const sync = () => this.syncBounds()
    const syncAndSave = () => {
      this.syncBounds()
      this.scheduleSaveState()
    }
    host.on('move', syncAndSave)
    host.on('resize', syncAndSave)
    host.on('maximize', syncAndSave)
    host.on('unmaximize', syncAndSave)
    host.on('focus', () => this.wakeHud())
    host.on('restore', () => {
      sync()
      this.wakeHud()
    })
    host.on('minimize', () => {
      this.callbacks.onArrow('', 'cancel')
      this.clearHideTimer()
      this.stopPointerWatch()
      if (this.hud && !this.hud.isDestroyed()) this.hud.hide()
      if (this.preferences.minimizeBehavior === 'pause') {
        this.callbacks.onPauseForMinimize?.()
      }
    })
    host.on('enter-full-screen', sync)
    host.on('leave-full-screen', sync)
    host.on('close', (e) => {
      if (this.closed) return
      e.preventDefault()
      this.callbacks.onClose()
    })

    hud.webContents.on('did-finish-load', () => {
      this.hudReady = true
      this.sendPlayback()
      if (!this.closed && host.isVisible() && !host.isMinimized()) {
        this.syncBounds()
        this.wakeHud()
      }
    })

    await host.loadURL(HOST_HTML)
    const devURL = process.env.ELECTRON_RENDERER_URL
    if (
      (process.defaultApp || !app.isPackaged) &&
      devURL &&
      ['localhost', '127.0.0.1'].includes(new URL(devURL).hostname)
    ) {
      const target = new URL(devURL)
      target.searchParams.set('mode', 'player')
      await hud.loadURL(target.href)
    } else {
      await hud.loadFile(join(__dirname, '../renderer/index.html'), { query: { mode: 'player' } })
    }

    if (!this.closed && !host.isDestroyed()) {
      host.show()
      if (this.preferences.startWindowMode === 'fullscreen') {
        this.setFullScreen(true)
      } else if (
        this.preferences.rememberWindow &&
        this.savedState?.maximized &&
        this.preferences.startWindowMode === 'last'
      ) {
        host.maximize()
      }
      this.syncBounds()
      this.wakeHud()
    }
    return this.getWid()
  }

  private syncBounds() {
    if (!this.host || !this.hud || this.host.isDestroyed() || this.hud.isDestroyed()) return
    const bounds = this.host.getContentBounds()
    if (bounds.width > 0 && bounds.height > 0) this.hud.setBounds(bounds)
  }

  private clearHideTimer() {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer)
      this.hideTimer = undefined
    }
  }

  private sendPlayback() {
    if (!this.hudReady || !this.hud || this.hud.isDestroyed() || !this.lastPlayback) return
    this.hud.webContents.send('playback', {
      ...this.lastPlayback,
      controlsHidden: this.controlsHidden,
      mini: !!this.miniRestore,
    })
  }

  private canWatchPointer() {
    return (
      this.lastPlayback?.status === 'playing' ||
      (this.lastPlayback?.status === 'paused' && this.preferences.hideControlsOnPause)
    )
  }

  // Fully transparent areas can pass pointer input to the mpv child HWND.
  // Check movement in window coordinates even when mpv sends no mouse-pos events.
  private watchPointer() {
    if (this.pointerTimer || !this.canWatchPointer()) return
    let previous = screen.getCursorScreenPoint()
    this.pointerTimer = setInterval(() => {
      const point = screen.getCursorScreenPoint()
      if (point.x === previous.x && point.y === previous.y) return
      previous = point
      if (!this.host || this.host.isDestroyed() || !this.host.isVisible() || this.host.isMinimized())
        return
      const { x, y, width, height } = this.host.getContentBounds()
      if (point.x >= x && point.x < x + width && point.y >= y && point.y < y + height) {
        this.wakeHud()
      }
    }, 80)
  }

  private stopPointerWatch() {
    clearInterval(this.pointerTimer)
    this.pointerTimer = undefined
  }

  private shouldStayVisible() {
    const p = this.lastPlayback
    if (this.pinned || !p) return true
    return (
      !!p.buffering ||
      !!p.seeking ||
      p.status === 'idle' ||
      p.status === 'loading' ||
      p.status === 'failed' ||
      (p.status === 'paused' && !this.preferences.hideControlsOnPause)
    )
  }

  private scheduleHide() {
    this.clearHideTimer()
    if (this.shouldStayVisible()) return
    this.hideTimer = setTimeout(() => {
      this.hideTimer = undefined
      if (!this.closed && !this.shouldStayVisible()) {
        // Keep the input window alive. Only its controls and scrim should disappear.
        this.setControlsHidden(true)
        this.sendPlayback()
      }
    }, this.preferences.hudHideDelayMs)
  }

  wakeHud() {
    if (!this.host || !this.hud || this.closed || this.host.isDestroyed() || this.hud.isDestroyed())
      return
    if (!this.host.isVisible() || this.host.isMinimized() || !this.hudReady) return
    if (!this.hud.isVisible()) {
      this.syncBounds()
      this.hud.showInactive()
    }
    if (this.controlsHidden) {
      this.setControlsHidden(false)
      this.sendPlayback()
    }
    this.watchPointer()
    this.scheduleHide()
  }

  broadcast(playback: Playback) {
    const prev = this.lastPlayback
    const changed =
      prev?.status !== playback.status ||
      prev?.buffering !== playback.buffering ||
      prev?.seeking !== playback.seeking ||
      prev?.queueIndex !== playback.queueIndex ||
      prev?.segment?.kind !== playback.segment?.kind ||
      prev?.segment?.start !== playback.segment?.start ||
      prev?.videoReady !== playback.videoReady ||
      prev?.toast?.id !== playback.toast?.id ||
      prev?.fullscreen !== playback.fullscreen ||
      prev?.syncFailed !== playback.syncFailed
    this.lastPlayback = playback
    if (changed) {
      if (!this.canWatchPointer()) this.stopPointerWatch()
      this.setControlsHidden(false)
      this.wakeHud()
      this.sendPlayback()
      return
    }
    // A hold has its own small badge. Deliver both edges even to a hidden HUD,
    // without treating key release as input that should bring back the dock.
    const boostChanged = prev?.boostSpeed !== playback.boostSpeed
    if (boostChanged && !this.shouldStayVisible()) {
      this.clearHideTimer()
      this.setControlsHidden(true)
    }
    if (boostChanged || !this.controlsHidden || this.shouldStayVisible()) {
      this.sendPlayback()
    }
  }

  focus() {
    if (!this.host || this.host.isDestroyed()) return
    if (this.host.isMinimized()) this.host.restore()
    this.host.show()
    this.host.focus()
    this.wakeHud()
  }

  private setMini(value: boolean) {
    const host = this.host
    if (!host || host.isDestroyed() || value === !!this.miniRestore) return
    this.clearDragState()
    if (value) {
      if (this.fullscreen) this.setFullScreen(false)
      this.miniRestore = { bounds: host.getNormalBounds(), maximized: host.isMaximized() }
      if (this.miniRestore.maximized) host.unmaximize()
      const work = screen.getDisplayMatching(host.getBounds()).workArea
      host.setBounds({ x: work.x + work.width - 660, y: work.y + work.height - 400, width: 640, height: 380 })
      host.setAlwaysOnTop(true)
    } else if (this.miniRestore) {
      host.setAlwaysOnTop(false)
      host.setBounds(this.miniRestore.bounds)
      if (this.miniRestore.maximized) host.maximize()
      this.miniRestore = undefined
    }
    this.syncBounds()
    this.sendPlayback()
    this.wakeHud()
  }

  setFullScreen(value: boolean) {
    if (!this.host || this.host.isDestroyed() || value === this.fullscreen) return
    this.clearDragState()
    if (value) {
      this.setMini(false)
      this.restoreBounds = this.host.getBounds()
      const display = screen.getDisplayMatching(this.restoreBounds)
      this.fullscreen = true
      this.host.setFullScreen(true)
      this.host.setBounds(display.bounds)
      this.syncBounds()
      this.callbacks.onFullscreenChange(true)
      this.wakeHud()
    } else {
      this.fullscreen = false
      this.host.setFullScreen(false)
      if (this.restoreBounds) this.host.setBounds(this.restoreBounds)
      this.syncBounds()
      this.callbacks.onFullscreenChange(false)
      this.wakeHud()
    }
  }

  handleCommand(cmd: PlayerWindowCommand) {
    if (!this.host || this.host.isDestroyed()) return
    if (cmd.action === 'close') {
      this.callbacks.onClose()
    } else if (cmd.action === 'minimize') {
      if (this.preferences.minimizeBehavior === 'mini') {
        this.setMini(true)
        return
      }
      this.host.minimize()
    } else if (cmd.action === 'mini') {
      this.setMini(!this.miniRestore)
    } else if (cmd.action === 'maximize') {
      this.setMini(false)
      if (this.fullscreen) {
        this.setFullScreen(false)
      } else if (this.host.isMaximized()) {
        this.host.unmaximize()
      } else {
        this.host.maximize()
      }
    } else if (cmd.action === 'fullscreen') {
      this.setFullScreen(!this.fullscreen)
    } else if (cmd.action === 'wake') {
      this.wakeHud()
    } else if (cmd.action === 'pin') {
      this.pinned = cmd.pinned
      if (this.pinned) {
        this.wakeHud()
      } else {
        this.scheduleHide()
      }
    } else if (cmd.action === 'drag') {
      if (!this.fullscreen && !this.host.isMaximized()) {
        const current = this.host.getBounds()
        if (!this.dragSize) {
          this.dragSize = { width: current.width, height: current.height }
        }
        if (this.dragTimer) clearTimeout(this.dragTimer)
        this.dragTimer = setTimeout(() => {
          this.dragTimer = undefined
          this.dragSize = undefined
        }, 250)
        // Lock width/height across drag steps to prevent Windows fractional-DPI size ratcheting.
        this.host.setBounds({
          x: Math.round(current.x + cmd.dx),
          y: Math.round(current.y + cmd.dy),
          width: this.dragSize.width,
          height: this.dragSize.height,
        })
        this.syncBounds()
      }
    }
  }

  close() {
    if (this.closed) return
    this.clearSaveTimer()
    this.clearDragState()
    if (this.statePath && this.preferences.rememberWindow) {
      const current = this.captureState()
      if (current) this.savedState = current
      if (this.savedState) this.writeState(this.savedState)
    }
    this.closed = true
    this.fullscreen = false
    this.restoreBounds = undefined
    this.clearHideTimer()
    this.stopPointerWatch()
    const hud = this.hud
    const host = this.host
    this.hud = undefined
    this.host = undefined
    if (hud && !hud.isDestroyed()) hud.destroy()
    if (host && !host.isDestroyed()) host.destroy()
  }
}
