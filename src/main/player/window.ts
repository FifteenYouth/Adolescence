import { app, BrowserWindow, screen, type WebFrameMain } from 'electron'
import { join } from 'node:path'
import type { Playback, PlayerWindowCommand } from '../../shared/types'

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
    },
  ) {}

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

    const host = new BrowserWindow({
      width: 1120,
      height: 650,
      minWidth: 640,
      minHeight: 380,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      show: false,
      title: 'Adolescence',
      icon: join(this.root, 'prototype/assets/adolescence.ico'),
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
      icon: join(this.root, 'prototype/assets/adolescence.ico'),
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
    host.on('move', sync)
    host.on('resize', sync)
    host.on('maximize', sync)
    host.on('unmaximize', sync)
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

  // Fully transparent areas can pass pointer input to the mpv child HWND.
  // Check movement in window coordinates even when mpv sends no mouse-pos events.
  private watchPointer() {
    if (this.pointerTimer || this.lastPlayback?.status !== 'playing') return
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
    return (
      this.pinned ||
      this.lastPlayback?.status !== 'playing' ||
      this.lastPlayback.buffering ||
      this.lastPlayback.seeking
    )
  }

  private scheduleHide() {
    this.clearHideTimer()
    if (this.shouldStayVisible()) return
    this.hideTimer = setTimeout(() => {
      this.hideTimer = undefined
      if (!this.closed && !this.shouldStayVisible()) {
        // Keep the input window alive. Only its controls and scrim should disappear.
        this.controlsHidden = true
        this.sendPlayback()
      }
    }, 2600)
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
      this.controlsHidden = false
      this.sendPlayback()
    }
    this.watchPointer()
    this.scheduleHide()
  }

  broadcast(playback: Playback) {
    const changed =
      this.lastPlayback?.status !== playback.status ||
      this.lastPlayback?.buffering !== playback.buffering ||
      this.lastPlayback?.seeking !== playback.seeking ||
      this.lastPlayback?.queueIndex !== playback.queueIndex
    this.lastPlayback = playback
    if (changed) {
      if (playback.status !== 'playing') this.stopPointerWatch()
      this.controlsHidden = false
      this.wakeHud()
    }
    this.sendPlayback()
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
        const [x, y] = this.host.getPosition()
        this.host.setPosition(Math.round(x + cmd.dx), Math.round(y + cmd.dy))
        this.syncBounds()
      }
    }
  }

  close() {
    if (this.closed) return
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
