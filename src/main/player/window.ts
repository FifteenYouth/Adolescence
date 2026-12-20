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
  private pinned = false
  private closed = false
  private fullscreen = false
  private restoreBounds?: Electron.Rectangle
  private lastPlayback?: Playback
  private hudReady = false

  constructor(
    private root: string,
    private callbacks: {
      onClose: () => void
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
    this.pinned = false
    this.fullscreen = false
    this.restoreBounds = undefined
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

    const sync = () => this.syncBounds()
    host.on('move', sync)
    host.on('resize', sync)
    host.on('maximize', sync)
    host.on('unmaximize', sync)
    host.on('restore', () => {
      sync()
      this.wakeHud()
    })
    host.on('minimize', () => {
      this.clearHideTimer()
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
      if (this.lastPlayback && !hud.isDestroyed()) hud.webContents.send('playback', this.lastPlayback)
      if (!this.closed && host.isVisible() && !host.isMinimized()) {
        this.syncBounds()
        this.wakeHud()
      }
    })

    await host.loadURL(HOST_HTML)
    const devURL = process.env.ELECTRON_RENDERER_URL
    if (!app.isPackaged && devURL && ['localhost', '127.0.0.1'].includes(new URL(devURL).hostname)) {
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

  private shouldStayVisible() {
    if (this.pinned) return true
    const s = this.lastPlayback?.status
    return s === 'loading' || s === 'paused' || s === 'failed'
  }

  private scheduleHide() {
    this.clearHideTimer()
    if (this.shouldStayVisible()) return
    this.hideTimer = setTimeout(() => {
      if (this.hud && !this.hud.isDestroyed() && !this.shouldStayVisible()) {
        this.hud.hide()
      }
    }, 2600)
  }

  wakeHud() {
    if (!this.host || !this.hud || this.closed || this.host.isDestroyed() || this.hud.isDestroyed())
      return
    if (this.host.isMinimized() || !this.hudReady) return
    this.syncBounds()
    if (!this.hud.isVisible()) this.hud.showInactive()
    this.scheduleHide()
  }

  broadcast(playback: Playback) {
    this.lastPlayback = playback
    if (this.hud && !this.hud.isDestroyed() && this.hudReady) {
      this.hud.webContents.send('playback', playback)
    }
    if (this.shouldStayVisible()) {
      this.clearHideTimer()
      this.wakeHud()
    } else if (this.hud && !this.hud.isDestroyed() && this.hud.isVisible()) {
      this.scheduleHide()
    }
  }

  focus() {
    if (!this.host || this.host.isDestroyed()) return
    if (this.host.isMinimized()) this.host.restore()
    this.host.show()
    this.host.focus()
    this.wakeHud()
  }

  setFullScreen(value: boolean) {
    if (!this.host || this.host.isDestroyed() || value === this.fullscreen) return
    if (value) {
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
    } else if (cmd.action === 'maximize') {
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
        this.clearHideTimer()
        if (this.hud && !this.hud.isDestroyed() && this.hudReady && !this.hud.isVisible()) {
          this.syncBounds()
          this.hud.showInactive()
        }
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
    const hud = this.hud
    const host = this.host
    this.hud = undefined
    this.host = undefined
    if (hud && !hud.isDestroyed()) hud.destroy()
    if (host && !host.isDestroyed()) host.destroy()
  }
}
