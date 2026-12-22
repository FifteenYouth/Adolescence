import { app, BrowserWindow, dialog, ipcMain, nativeTheme, session, powerSaveBlocker } from 'electron'
import { existsSync, mkdirSync, appendFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { z } from 'zod'
import type { ThemeMode } from '../shared/preferences'
import type { Operations, Result } from '../shared/types'
import { Accounts } from './storage'
import {
  bookmarkInput,
  bookmarkKey,
  browse,
  control,
  endpoint,
  episodesInput,
  id,
  login,
  playInput,
  playerWindowCommand,
  setPlayedInput,
  UserError,
} from './utils'
import { EmbyAdmin } from './api/admin'
import { authenticate, Emby, probe } from './api/emby'
import { BookmarkStore } from './player/bookmarks'
import { PlaybackMemoryStore } from './player/memory'
import { Player, type Diagnostic } from './player/mpv'
import type { QueueEntry } from './player/queue'
import { PlayerWindow } from './player/window'
import { PreferenceStore } from './preferences'
import { appId } from '../../package.json'

const root = app.getAppPath()
const runId = process.env.ADOLESCENCE_TEST
const data = join(root, runId ? '.cache/test-' + z.uuid().parse(runId) : 'userdata')
mkdirSync(data, { recursive: true })
app.setPath('userData', data)
app.setPath('sessionData', data)
app.setPath('crashDumps', join(data, 'crashes'))
app.setAppLogsPath(join(data, 'logs'))
app.setName('Adolescence')
// A renamed development host can report isPackaged even when opened with an app path.
const development = process.defaultApp || !app.isPackaged
const appIcon = join(root, 'prototype/assets/adolescence.ico')
if (process.platform === 'win32') {
  app.setAppUserModelId(appId)
  app.on('browser-window-created', (_event, window) => {
    window.setAppDetails({
      appId,
      appIconPath: appIcon,
      appIconIndex: 0,
      relaunchDisplayName: app.getName(),
      relaunchCommand: development
        ? '"' + process.execPath + '" "' + root + '"'
        : '"' + process.execPath + '"',
    })
  })
}

async function start() {
  await app.whenReady()
  await session.defaultSession.setProxy({ mode: 'system' })
  const accounts = await Accounts.open(join(data, 'servers.bin'))
  const preferences = new PreferenceStore(join(data, 'preferences.json'))
  const memory = new PlaybackMemoryStore(join(data, 'playback-memory.json'))
  const bookmarks = new BookmarkStore(join(data, 'bookmarks.json'))
  const cacheRoot = runId ? data : join(root, '.cache')
  const playerDirs = {
    shaderCacheDir: join(cacheRoot, 'mpv-shaders'),
    diskCacheDir: join(cacheRoot, 'mpv-cache'),
    screenshotDir: join(data, 'screenshots'),
  }
  for (const dir of Object.values(playerDirs)) mkdirSync(dir, { recursive: true })
  const log = (event: Diagnostic) => {
    // Only write a timestamp and an allowlisted code. Never persist mpv's raw log lines.
    try {
      const dir = join(data, 'logs')
      mkdirSync(dir, { recursive: true })
      const path = join(dir, 'player.log')
      if (existsSync(path) && statSync(path).size > 256 * 1024) writeFileSync(path, '')
      appendFileSync(path, new Date().toISOString() + ' ' + event + '\n')
    } catch {
      /* A full disk must not interrupt playback. */
    }
  }
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  nativeTheme.themeSource = preferences.value.theme
  const themeBackground = (mode: ThemeMode) =>
    mode === 'dark' || (mode === 'system' && nativeTheme.shouldUseDarkColors) ? '#0f1218' : '#f7f8fa'
  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 920,
    minHeight: 620,
    frame: false,
    show: false,
    backgroundColor: themeBackground(preferences.value.theme),
    title: 'Adolescence',
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const syncTheme = (mode: ThemeMode) => {
    nativeTheme.themeSource = mode
    if (!win.isDestroyed()) win.setBackgroundColor(themeBackground(mode))
  }
  nativeTheme.on('updated', () => {
    if (preferences.value.theme === 'system') syncTheme('system')
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  let closing = false
  let switching = false
  let playRequest = 0
  let playerWin: PlayerWindow | undefined

  const stop = () => {
    playRequest++
    player.control({ action: 'stop' })
    playerWin?.close()
  }

  const packagedMpv = join(root, 'resources/mpv/mpv.exe')
  const sharedMpv = 'D:/Program/Adolescence-Runtime/mpv/mpv.exe'
  const envMpv = process.env.MPV_EXEC_PATH
  const mpvExe = !development
    ? packagedMpv
    : envMpv && envMpv.toLowerCase().endsWith('mpv.exe') && existsSync(envMpv)
      ? envMpv
      : existsSync(sharedMpv)
        ? sharedMpv
        : packagedMpv

  let blocker: number | undefined
  const player = new Player(
    mpvExe,
    (p) => {
      if (p.status === 'playing' && blocker === undefined)
        blocker = powerSaveBlocker.start('prevent-display-sleep')
      if (p.status !== 'playing' && blocker !== undefined) {
        powerSaveBlocker.stop(blocker)
        blocker = undefined
      }
      if (!win.isDestroyed()) win.webContents.send('playback', p)
      playerWin?.broadcast(p)
      if (!switching && (p.status === 'idle' || p.status === 'failed')) {
        playerWin?.close()
      }
    },
    log,
    preferences.value,
    playerDirs,
    memory,
  )

  playerWin = new PlayerWindow(
    root,
    {
      onClose: () => stop(),
      onArrow: (key, phase) => player.arrow(key, phase),
      onFullscreenChange: (fs) => player.setFullscreen(fs),
      onPauseForMinimize: () => {
        if (player.state.status === 'playing') player.control({ action: 'pause' })
      },
      onHudVisibilityChange: (visible) => {
        if (player.state.status !== 'idle' && player.state.status !== 'failed')
          player.control({ action: 'hudLift', active: visible })
      },
    },
    preferences.value,
    join(data, 'window-state.json'),
  )

  const openEmbeddedPlayer = async (
    request: number,
    source: Omit<
      Parameters<Player['open']>[0],
      'wid' | 'fullscreen' | 'onMouseActivity' | 'onClientMessage'
    >,
  ) => {
    if (closing || request !== playRequest) return
    switching = true
    try {
      const wid = await playerWin!.open()
      if (closing || request !== playRequest) return
      player.open({
        ...source,
        wid,
        fullscreen: playerWin!.isFullScreen,
        onMouseActivity: () => playerWin?.wakeHud(),
        onClientMessage: (args) => {
          if (args[0] === 'toggle-fullscreen') playerWin?.handleCommand({ action: 'fullscreen' })
          else if (args[0] === 'exit-fullscreen') playerWin?.setFullScreen(false)
        },
      })
    } finally {
      switching = false
    }
  }

  win.on('close', (e) => {
    e.preventDefault()
    if (closing) return
    closing = true
    win.hide()
    playerWin?.close()
    void player.shutdown().finally(() => win.destroy())
  })

  const api = () => new Emby(accounts.active, accounts.deviceId)
  const adminApi = () => new EmbyAdmin(accounts.active, accounts.deviceId)
  const assertActiveServer = (serverId: string) => {
    if (accounts.active.id !== serverId)
      throw new UserError('当前服务器已切换，请重新打开管理页面。')
  }
  let checking: { id: string; request: Promise<boolean> } | undefined

  const handlers: Operations = {
    preferences: async () => preferences.value,
    savePreferences: async (input) => {
      const saved = preferences.save(input)
      syncTheme(saved.theme)
      player.configure(saved)
      playerWin?.configure(saved)
      return saved
    },
    clearCache: async () => session.defaultSession.clearCache(),
    checkConnection: async () => {
      const { id, url, userAgent, referer } = accounts.active
      if (checking?.id === id) return checking.request
      const request = probe({ url, userAgent, referer }, accounts.deviceId, 3500)
        .then(
          () => true,
          () => false,
        )
        .finally(() => {
          if (checking?.request === request) checking = undefined
        })
      checking = { id, request }
      return request
    },
    session: async () => accounts.session(),
    probe: (input) => probe(endpoint.parse(input), accounts.deviceId),
    login: async (input) => {
      const server = await authenticate(login.parse(input), accounts.deviceId)
      stop()
      return accounts.save(server)
    },
    select: async (value) => {
      const previous = accounts.session().activeServerId
      const next = await accounts.select(id.parse(value), server =>
        new Emby(server, accounts.deviceId).verifySession())
      if (next.activeServerId !== previous) stop()
      return next
    },
    remove: async (value) => {
      const target = id.parse(value)
      if (target === accounts.session().activeServerId) stop()
      return accounts.remove(target)
    },
    browse: (input) => api().browse(browse.parse(input)),
    detail: (value) => api().detail(id.parse(value)),
    episodes: (input) => {
      const data = episodesInput.parse(input)
      return api().episodes(data.seriesId, data.seasonId)
    },
    setPlayed: (input) => {
      const data = setPlayedInput.parse(input)
      return api().setPlayed(data.id, data.played)
    },
    setFavorite: async (input) => {
      const data = z.object({ id, favorite: z.boolean() }).parse(input)
      return api().setFavorite(data.id, data.favorite)
    },
    updateMetadata: async (input) => {
      const data = z
        .object({
          id,
          name: z.string().trim().min(1).max(200),
          originalTitle: z.string().max(300),
          overview: z.string().max(12000),
          productionYear: z.number().int().min(1870).max(2200).optional(),
        })
        .parse(input)
      await api().updateMetadata(data)
    },
    identify: (input) => {
      const data = z
        .object({ id, type: z.enum(['Movie', 'Series']), name: z.string().trim().min(1).max(200), year: z.number().int().min(1870).max(2200).optional() })
        .parse(input)
      return api().identify(data.id, data.type, data.name, data.year)
    },
    applyIdentification: async (input) => {
      const data = z
        .object({
          id,
          result: z.object({
            name: z.string().max(300),
            year: z.number().int().optional(),
            searchProviderName: z.string().optional(),
            providerIds: z.record(z.string(), z.string()).optional(),
          }),
        })
        .parse(input)
      await api().applyIdentification(data.id, data.result)
    },
    removeIdentification: async (input) => api().removeIdentification(id.parse(input)),
    searchImages: async (input) => {
      const data = z.object({ id, type: z.enum(['Primary', 'Backdrop']) }).parse(input)
      return api().searchImages(data.id, data.type)
    },
    applyRemoteImage: async (input) => {
      const data = z.object({
        id,
        type: z.enum(['Primary', 'Backdrop']),
        image: z.object({
          url: z.string().url().max(4096),
          thumbnailUrl: z.string().url().max(4096).optional(),
          providerName: z.string().max(100),
          width: z.number().int().positive().optional(),
          height: z.number().int().positive().optional(),
          language: z.string().max(20).optional(),
          communityRating: z.number().optional(),
          voteCount: z.number().optional(),
        }),
      }).parse(input)
      await api().applyRemoteImage(data.id, data.type, data.image)
    },
    selectImage: async (input) => {
      const data = z.object({ id, type: z.enum(['Primary', 'Backdrop']) }).parse(input)
      const chosen = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
      })
      if (chosen.canceled || !chosen.filePaths[0]) return false
      const path = chosen.filePaths[0]
      const bytes = await import('node:fs/promises').then((fs) => fs.readFile(path))
      if (bytes.length > 16 * 1024 * 1024) throw new UserError('图片不能大于 16 MiB。')
      const mime = path.toLowerCase().endsWith('.png')
        ? 'image/png'
        : path.toLowerCase().endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg'
      await api().uploadImage(data.id, data.type, bytes, mime)
      return true
    },
    image: async (input) => {
      const data = z
        .object({
          id,
          server: id,
          type: z.enum(['Backdrop', 'Primary']),
          size: z.enum(['hero', 'card', 'portrait']).optional(),
        })
        .parse(input)
      if (accounts.active.id !== data.server) return ''
      return api().image(data.id, data.type, data.size)
    },
    bookmarks: async (itemKey) => bookmarks.list(bookmarkKey.parse(itemKey)),
    addBookmark: async (input) => bookmarks.add(bookmarkInput.parse(input)),
    deleteBookmark: async (value) => {
      bookmarks.remove(z.uuid().parse(value))
    },
    selectShader: async () => {
      const chosen = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [{ name: 'GLSL 着色器', extensions: ['glsl', 'hook'] }],
      })
      return chosen.canceled || !chosen.filePaths[0] ? null : chosen.filePaths[0]
    },
    selectSubtitleFile: async () => {
      const chosen = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: '字幕文件', extensions: ['srt', 'ass', 'ssa', 'vtt', 'sup', 'sub'] }],
      })
      return chosen.canceled || !chosen.filePaths[0] ? null : chosen.filePaths[0]
    },
    queue: async () => player.queue(),
    preview: async (input) => {
      const { timelineId, time } = z.object({
        timelineId: z.uuid(),
        time: z.number().finite().nonnegative().nullable(),
      }).parse(input)
      return player.preview(timelineId, time)
    },
    enqueue: async (input) => {
      const request = playRequest
      const entry = await api().queueEntry(id.parse(input))
      if (request !== playRequest || closing) throw new UserError('播放队列已关闭。')
      player.append(entry)
    },
    play: async (input) => {
      const parsed = playInput.parse(input)
      const targetId = typeof parsed === 'string' ? parsed : parsed.id
      const request = ++playRequest
      const cancelled = () => closing || request !== playRequest
      const source = await api()
        .prepare(targetId, {
          ...(typeof parsed === 'string' ? {} : parsed),
          cancelled,
        })
        .catch((error) => {
          if (cancelled()) return
          log('prepare-failed')
          throw error
        })
      if (!source) return
      const contextKey = `${accounts.active.id}:${accounts.active.userId}:${source.itemId || targetId}`
      await openEmbeddedPlayer(request, { ...source, contextKey })
    },
    local: async () => {
      const { filePaths } = await dialog.showOpenDialog(win, {
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: '视频',
            extensions: ['mkv', 'mp4', 'mov', 'avi', 'ts', 'm2ts', 'webm', 'm4v', 'flv', 'wmv'],
          },
        ],
      })
      if (!closing && filePaths[0]) {
        const request = ++playRequest
        const entries: QueueEntry[] = filePaths.map((path) => ({
          key: path,
          label: basename(path),
          load: async () => ({
            url: path,
            title: basename(path),
            contextKey: `local:${basename(path)}`,
          }),
        }))
        await openEmbeddedPlayer(request, {
          url: filePaths[0],
          title: basename(filePaths[0]),
          contextKey: `local:${basename(filePaths[0])}`,
          entry: entries[0],
          lineup: async () => entries,
        })
      }
    },
    control: async (input) => {
      const value = control.parse(input)
      if (value.action === 'stop') stop()
      else if (value.action === 'focus') playerWin?.focus()
      else if (value.action === 'fullscreen') playerWin?.handleCommand({ action: 'fullscreen' })
      else player.control(value)
    },
    playerWindow: async (input) => {
      playerWin?.handleCommand(playerWindowCommand.parse(input))
    },
    window: async (action) => {
      if (action === 'close') win.close()
      if (action === 'minimize') win.minimize()
      if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize()
    },
    adminStatus: () => adminApi().status(),
    adminOverview: () => adminApi().overview(),
    adminTasks: () => adminApi().tasks(),
    adminRefreshLibrary: async (serverId) => {
      assertActiveServer(id.parse(serverId))
      return adminApi().refreshLibrary()
    },
    adminListDirs: async (input) => {
      const d = z.object({ serverId: id, path: z.string().max(1024).optional() }).parse(input)
      assertActiveServer(d.serverId)
      return adminApi().listDirs(d.path)
    },
    adminCreateLibrary: async (input) => {
      const d = z
        .object({
          serverId: id,
          name: z.string().trim().min(1).max(120),
          collectionType: z.enum(['movies', 'tvshows', 'mixed', 'musicvideos', 'homevideos']),
          paths: z.array(z.string().trim().min(1).max(1024)).max(20),
          enableRealtimeMonitor: z.boolean(),
        })
        .parse(input)
      assertActiveServer(d.serverId)
      return adminApi().createLibrary(d)
    },
    adminDeleteLibrary: async (input) => {
      const d = z.object({ serverId: id, id, name: z.string().min(1).max(256) }).parse(input)
      assertActiveServer(d.serverId)
      return adminApi().deleteLibrary(d)
    },
    adminRenameLibrary: async (input) => {
      const d = z
        .object({
          serverId: id,
          name: z.string().trim().min(1).max(120),
          id,
          newName: z.string().trim().min(1).max(120),
        })
        .parse(input)
      assertActiveServer(d.serverId)
      return adminApi().renameLibrary(d)
    },
    adminAddLibraryPath: async (input) => {
      const d = z
        .object({
          serverId: id,
          id,
          name: z.string().trim().min(1).max(120),
          path: z.string().trim().min(1).max(1024),
        })
        .parse(input)
      assertActiveServer(d.serverId)
      return adminApi().addPath(d)
    },
    adminRemoveLibraryPath: async (input) => {
      const d = z
        .object({
          serverId: id,
          id,
          name: z.string().trim().min(1).max(120),
          path: z.string().trim().min(1).max(1024),
        })
        .parse(input)
      assertActiveServer(d.serverId)
      return adminApi().removePath(d)
    },
    adminUpdateLibraryOptions: async (input) => {
      const d = z
        .object({
          serverId: id,
          id: z.string().trim().min(1).max(128),
          enableRealtimeMonitor: z.boolean(),
          enableChapterImageExtraction: z.boolean(),
          metadataFetchers: z.array(z.string().min(1).max(120)).max(50).optional(),
          disabledMetadataFetchers: z.array(z.string().min(1).max(120)).max(50).optional(),
          imageFetchers: z.array(z.string().min(1).max(120)).max(50).optional(),
          disabledImageFetchers: z.array(z.string().min(1).max(120)).max(50).optional(),
        })
        .parse(input)
      assertActiveServer(d.serverId)
      return adminApi().updateLibraryOptions(d)
    },
    refreshItem: async (input) => {
      const d = z
        .object({
          id,
          serverId: id.optional(),
          mode: z.enum(['missing', 'replace']),
          replaceImages: z.boolean(),
        })
        .parse(input)
      if (d.serverId) assertActiveServer(d.serverId)
      return adminApi().refreshItem(d)
    },
  }

  const hudAllowed = new Set<keyof Operations>([
    'preferences',
    'bookmarks',
    'addBookmark',
    'deleteBookmark',
    'selectSubtitleFile',
    'control',
    'playerWindow',
    'queue',
    'checkConnection',
    'preview',
  ])
  for (const key of Object.keys(handlers) as (keyof Operations)[]) {
    ipcMain.handle('app:' + key, async (event, input): Promise<Result<unknown>> => {
      if (closing) return { ok: false, error: '无效窗口。' }
      const fromMain = key !== 'preview' && event.senderFrame === win.webContents.mainFrame
      const fromHud = hudAllowed.has(key) && event.senderFrame === playerWin?.hudFrame
      if (!fromMain && !fromHud) return { ok: false, error: '无效窗口。' }
      try {
        return { ok: true, value: await handlers[key](input as never) }
      } catch (e) {
        const error =
          e instanceof UserError
            ? e.message
            : e instanceof z.ZodError
              ? '输入格式或服务器返回数据无效。'
              : '操作失败，请检查连接和本地存储。'
        return { ok: false, error }
      }
    })
  }
  win.webContents.on('did-finish-load', () => win.webContents.send('playback', player.state))
  win.once('ready-to-show', () => win.show())
  const devURL = process.env.ELECTRON_RENDERER_URL
  if (development && devURL && ['localhost', '127.0.0.1'].includes(new URL(devURL).hostname))
    await win.loadURL(devURL)
  else await win.loadFile(join(__dirname, '../renderer/index.html'))
}
app.on('window-all-closed', () => app.quit())
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.restore()
    win?.focus()
  })
  void start().catch(() => {
    dialog.showErrorBox('Adolescence', '启动失败，请检查本地数据目录、系统凭据加密及前端构建。')
    app.exit(1)
  })
}
