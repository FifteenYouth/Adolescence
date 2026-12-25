import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, safeStorage, session, shell, powerSaveBlocker } from 'electron'
import { existsSync, mkdirSync, appendFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { subtitleExtensions } from '../shared/subtitles'
import type { Preferences, ThemeMode } from '../shared/preferences'
import { LOCAL_SERVER_ID, type Operations, type Result, type Session } from '../shared/types'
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
  playerMenuRequest,
  playerWindowCommand,
  setPlayedInput,
  UserError,
} from './utils'
import { EmbyAdmin } from './api/admin'
import { authenticate, Emby, probe } from './api/emby'
import { allowOrdinarySecondary, expandDroppedPaths, explicitVideoPaths, extractVideoArgsFromArgv, hasShellFileIntent } from './local/folder-queue'
import { LocalLibraryProvider } from './providers/local'
import { EmbyProvider } from './providers/emby'
import type { MediaProvider } from './providers/types'
import { BookmarkStore } from './player/bookmarks'
import { PlaybackMemoryStore } from './player/memory'
import { Player, type Diagnostic } from './player/mpv'
import type { QueueEntry } from './player/queue'
import { PlayerWindow } from './player/window'
import { PreferenceStore, metadataLanguagesSchema } from './preferences'
import { listSystemFonts } from './fonts'
import { defaultMetadataLanguages } from '../shared/metadataLanguages'
import { sanitizePreferencesForExport } from './player/expert-args'
import { spawn } from 'node:child_process'
import { appId, version as pkgVersion } from '../../package.json'
import { AppUpdater, detectInstallMode } from './updater'

const root = app.getAppPath()
const runId = process.env.ADOLESCENCE_TEST
// A renamed development host can report isPackaged even when opened with an app path.
const development = process.defaultApp || !app.isPackaged
app.setName('Adolescence')
const data = runId
  ? join(
      development ? root : app.getPath('temp'),
      (development ? '.cache/test-' : 'adolescence-test-') + z.uuid().parse(runId),
    )
  : development
    ? join(root, 'userdata')
    : join(app.getPath('appData'), 'Adolescence')
mkdirSync(data, { recursive: true })
app.setPath('userData', data)
app.setPath('sessionData', data)
app.setPath('crashDumps', join(data, 'crashes'))
app.setAppLogsPath(join(data, 'logs'))
const packagedIcon = join(process.resourcesPath, 'adolescence.ico')
const appIcon =
  !development && existsSync(packagedIcon) ? packagedIcon : join(root, 'prototype/assets/adolescence.ico')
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

// Register before asynchronous startup: Explorer may deliver a second open
// while the primary instance is still loading the catalog or renderer.
type ShellLaunch = { argv: string[]; cwd: string }
let dispatchShellLaunch: ((launch: ShellLaunch) => void) | undefined
const pendingShellLaunches: ShellLaunch[] = []
app.on('second-instance', (_event, argv, cwd) => {
  const launch = { argv, cwd }
  if (dispatchShellLaunch) dispatchShellLaunch(launch)
  else pendingShellLaunches.push(launch)
})

async function start() {
  await app.whenReady()
  await session.defaultSession.setProxy({ mode: 'system' })
  const accounts = await Accounts.open(join(data, 'servers.bin'))
  const preferences = new PreferenceStore(join(data, 'preferences.json'))
  const memory = new PlaybackMemoryStore(join(data, 'playback-memory.json'))
  const bookmarks = new BookmarkStore(join(data, 'bookmarks.json'))
  const extraMpv = join(process.resourcesPath, 'mpv/mpv.exe')
  const packagedMpv = existsSync(extraMpv) ? extraMpv : join(root, 'resources/mpv/mpv.exe')
  const sharedMpv = 'D:/Program/Adolescence-Runtime/mpv/mpv.exe'
  const envMpv = process.env.MPV_EXEC_PATH
  const mpvExe = !development
    ? packagedMpv
    : envMpv && envMpv.toLowerCase().endsWith('mpv.exe') && existsSync(envMpv)
      ? envMpv
      : existsSync(sharedMpv)
        ? sharedMpv
        : packagedMpv
  const localProvider = new LocalLibraryProvider(
    join(data, 'local-library'),
    () => preferences.value.autoFolderPlaylist,
    {
      getPreferences: () => preferences.value,
      savePreferences: (patch) => applyPreferences(preferences.patch(patch)),
      secretPath: join(data, 'tmdb.bin'),
      cipher: {
        isAvailable: () => safeStorage.isEncryptionAvailable(),
        encrypt: (plain) => safeStorage.encryptString(plain),
        decrypt: (buf) => safeStorage.decryptString(buf),
      },
      fetchFn: (url, init) => net.fetch(url, init),
      mpvExe: () => mpvExe,
      trashItem: (p) => shell.trashItem(p),
    },
  )
  let localActive = false
  let lastVolumeSync = 0
  const buildSession = (): Session => {
    const base = accounts.session()
    const servers = [
      ...base.servers,
      { id: LOCAL_SERVER_ID, name: '本地媒体库', username: '本机', host: 'Local' },
    ]
    return {
      servers,
      activeServerId: localActive ? LOCAL_SERVER_ID : base.activeServerId,
    }
  }
  const refreshVolumesSoon = (force = false) => {
    if (!force && Date.now() - lastVolumeSync < 4000) return
    lastVolumeSync = Date.now()
    void localProvider.syncVolumes(force).catch(() => {})
  }
  refreshVolumesSoon(true)
  const cacheRoot = runId ? data : development ? join(root, '.cache') : join(data, 'cache')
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

  const initialVideos = await explicitVideoPaths(extractVideoArgsFromArgv(process.argv))
  let playerOnly = initialVideos.length > 0
  let shellPlaybackStarted = false
  let shellRetryEntries: QueueEntry[] | undefined
  let closing = false
  let switching = false
  let playRequest = 0
  let nextDialogId = 0, activeDialogId = 0
  let playerWin: PlayerWindow | undefined

  const stop = () => {
    playRequest++
    player.control({ action: 'stop' })
    playerWin?.close()
    if (playerOnly && !closing) win.close()
  }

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
        if (playerOnly && shellPlaybackStarted && !closing) {
          shellPlaybackStarted = false
          if (p.status === 'failed') {
            playerOnly = false
            win.show()
            dialog.showErrorBox('Adolescence', p.message || '无法播放所选视频。')
          } else {
            win.close()
          }
        }
      }
    },
    log,
    preferences.value,
    playerDirs,
    memory,
  )

  playerWin = new PlayerWindow(
    appIcon,
    {
      onClose: () => stop(),
      onArrow: (key, phase) => player.arrow(key, phase),
      onShortcut: (key) => player.control({ action: 'shortcut', key }),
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
      'wid' | 'fullscreen' | 'onClientMessage'
    >,
    shellEntries?: QueueEntry[],
  ) => {
    if (closing || request !== playRequest) return
    shellRetryEntries = shellEntries
    switching = true
    try {
      const wid = await playerWin!.open()
      if (closing || request !== playRequest) return
      player.open({
        ...source,
        wid,
        fullscreen: playerWin!.isFullScreen,
        onClientMessage: (args) => {
          if (args[0] === 'toggle-fullscreen') playerWin?.handleCommand({ action: 'fullscreen' })
          else if (args[0] === 'exit-fullscreen') playerWin?.setFullScreen(false)
          else if (args[0] === 'player-context-menu') playerWin?.showNativeContextMenu()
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
    void player.shutdown().finally(() => {
      try { localProvider.close() } catch {}
      win.destroy()
    })
  })
  win.on('focus', () => {
    if (localActive) refreshVolumesSoon(false)
  })

  const currentVersion = development ? pkgVersion : app.getVersion()
  const updater = new AppUpdater({
    currentVersion,
    updatesDir: join(data, 'updates'),
    installMode: detectInstallMode({ development, execPath: process.execPath }),
    fetchFn: (url, init) => net.fetch(url, init),
    onChange: (state) => {
      if (!win.isDestroyed()) win.webContents.send('updater', state)
      playerWin?.sendUpdater(state)
    },
    canInstallNow: () => player.state.status !== 'playing',
    onBeforeInstall: async () => {
      closing = true
      if (!win.isDestroyed()) win.hide()
      playerWin?.close()
      await player.shutdown()
      try { localProvider.close() } catch {}
    },
    onQuit: () => {
      app.exit(0)
    },
    openExternalFn: (url) => shell.openExternal(url),
    showItemInFolderFn: (filePath) => shell.showItemInFolder(filePath),
  })
  updater.cleanupOldUpdates()

  const provider = (): MediaProvider =>
    localActive ? localProvider : new EmbyProvider(accounts.active, accounts.deviceId)
  const adminApi = () => new EmbyAdmin(accounts.active, accounts.deviceId)
  const assertActiveServer = (serverId: string) => {
    if (localActive || accounts.active.id !== serverId)
      throw new UserError('当前服务器已切换，请重新打开管理页面。')
  }
  let checking: { id: string; request: Promise<boolean> } | undefined
  const openLocalPaths = async (rawPaths: string[]) => {
    const expanded = await expandDroppedPaths(rawPaths, preferences.value.autoFolderPlaylist)
    if (closing || !expanded[0]) return
    const request = ++playRequest
    const entries: QueueEntry[] = expanded.map((path) => ({
      key: path,
      label: basename(path),
      load: async () => ({
        sourceKind: 'local',
        url: path,
        title: basename(path),
        contextKey: `local:${basename(path)}`,
      }),
    }))
    await openEmbeddedPlayer(request, {
      sourceKind: 'local',
      url: expanded[0],
      title: basename(expanded[0]),
      contextKey: `local:${basename(expanded[0])}`,
      entry: entries[0],
      lineup: async () => entries,
    })
  }

  async function openShellVideos(paths: string[]) {
    if (!paths.length || closing) return
    const request = ++playRequest
    try {
      const source = await localProvider.openExplicitFiles(paths)
      if (request !== playRequest || closing) return
      if (!source) throw new UserError('无法读取所选视频。')
      const entries = await source.lineup!()
      await openEmbeddedPlayer(request, {
        ...source,
        sourceKind: 'local',
        contextKey: `local:${source.itemId}`,
      }, entries)
      if (request === playRequest && !closing) {
        if (player.state.status === 'failed') throw new UserError('无法播放所选视频。')
        shellPlaybackStarted = true
      }
    } catch {
      if (request !== playRequest || closing) return
      if (player.state.status === 'idle' || player.state.status === 'failed') playerWin?.close()
      if (playerOnly) {
        playerOnly = false
        win.show()
      }
      dialog.showErrorBox('Adolescence', '无法打开所选视频，请检查文件是否仍存在。')
    }
  }

  function applyPreferences(saved: Preferences) {
    if (nativeTheme.themeSource !== saved.theme) syncTheme(saved.theme)
    player.configure(saved)
    playerWin?.configure(saved)
    if (!win.isDestroyed()) win.webContents.send('preferences-changed', saved)
    return saved
  }

  async function chooseLocalSource(parent: BrowserWindow, folder = false, onlyCurrentLocal = false) {
    const request = playRequest
    const { canceled, filePaths } = await dialog.showOpenDialog(parent, folder
      ? { properties: ['openDirectory'] }
      : { properties: ['openFile', 'multiSelections'], filters: [{
        name: '视频',
        extensions: ['mkv', 'mp4', 'mov', 'avi', 'ts', 'm2ts', 'webm', 'm4v', 'flv', 'wmv', 'mpg', 'mpeg', 'rmvb', 'ogv'],
      }] })
    if (onlyCurrentLocal && (request !== playRequest || player.state.sourceKind !== 'local')) return
    if (!closing && !canceled && filePaths.length) await openLocalPaths(filePaths)
  }

  let activeDialogParent: BrowserWindow = win
  const dialogParent = () =>
    activeDialogParent && !activeDialogParent.isDestroyed() ? activeDialogParent : win

  const handlers: Operations = {
    preferences: async () => preferences.value,
    savePreferences: async (input) => applyPreferences(preferences.patch(input)),
    clearCache: async () => session.defaultSession.clearCache(),
    checkConnection: async () => {
      if (localActive) return true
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
    session: async () => buildSession(),
    probe: (input) => probe(endpoint.parse(input), accounts.deviceId),
    login: async (input) => {
      const server = await authenticate(login.parse(input), accounts.deviceId)
      stop()
      localActive = false
      await accounts.save(server)
      return buildSession()
    },
    select: async (value) => {
      const target = id.parse(value)
      const previous = buildSession().activeServerId
      if (target === LOCAL_SERVER_ID) {
        if (previous !== LOCAL_SERVER_ID) stop()
        localActive = true
        await localProvider.syncVolumes(false).catch(() => {})
        return buildSession()
      }
      await accounts.select(target, (server) =>
        new Emby(server, accounts.deviceId).verifySession(),
      )
      localActive = false
      if (previous !== target) stop()
      return buildSession()
    },
    remove: async (value) => {
      const target = id.parse(value)
      if (target === LOCAL_SERVER_ID) throw new UserError('本地媒体库为内置来源，不可移除。')
      if (!localActive && target === accounts.session().activeServerId) stop()
      await accounts.remove(target)
      return buildSession()
    },
    enterLocal: async () => {
      if (!localActive) stop()
      localActive = true
      await localProvider.syncVolumes(false).catch(() => {})
      return buildSession()
    },
    localLibraries: async () => localProvider.listLibraries(),
    localLibraryCreate: async (input) => {
      const { name } = z.strictObject({ name: z.string().trim().min(1).max(120) }).parse(input)
      return localProvider.createLibrary(name)
    },
    localLibraryRename: async (input) => {
      const d = z.strictObject({ id, name: z.string().trim().min(1).max(120) }).parse(input)
      return localProvider.renameLibrary(d.id, d.name)
    },
    localLibraryRemove: async (value) => localProvider.removeLibrary(id.parse(value)),
    localLibraryScan: async (value) => localProvider.scanLibrary(id.parse(value)),
    localFolders: async () => localProvider.listFolders(),
    pickLocalFolder: async () => {
      const chosen = await dialog.showOpenDialog(win, {
        properties: ['openDirectory'],
      })
      return chosen.canceled || !chosen.filePaths[0] ? null : chosen.filePaths[0]
    },
    localFolderAdd: async (input) => {
      const d = z
        .object({
          libraryId: id.optional(),
          path: z.string().trim().min(1).max(1024).refine((v) => !/[\r\n\0]/.test(v)),
          displayName: z.string().trim().min(1).max(120).optional(),
          contentKind: z.enum(['Movie', 'Series', 'Mixed']).optional(),
          storageKind: z.enum(['fixed', 'removable', 'cloud-mount']).optional(),
        })
        .parse(input)
      return localProvider.addFolder(d)
    },
    localFolderUpdate: async (input) => {
      const d = z
        .object({
          id,
          libraryId: id.nullable().optional(),
          displayName: z.string().trim().min(1).max(120).optional(),
          contentKind: z.enum(['Movie', 'Series', 'Mixed']).optional(),
          storageKind: z.enum(['fixed', 'removable', 'cloud-mount']).optional(),
          readNfo: z.boolean().optional(),
          writeNfo: z.boolean().optional(),
          autoScrape: z.boolean().optional(),
        })
        .parse(input)
      return localProvider.updateFolder(d)
    },
    localFolderRemove: async (value) => {
      localProvider.removeFolder(id.parse(value))
    },
    localFolderScan: async (value) => {
      const target = value === undefined ? undefined : id.parse(value)
      return localProvider.scan(target)
    },
    localDetectVolumes: async () => {
      const res = await localProvider.syncVolumes(true)
      return {
        onlineFolders: res.onlineFolders,
        offlineFolders: res.offlineFolders,
        remapped: res.remapped.map((r) => `${r.label} (${r.from} → ${r.to})`),
      }
    },
    localScrapeConfig: async () => localProvider.scrapeConfig(),
    localSaveScrapeConfig: async (input) => {
      if (!localActive) throw new UserError('请先切换到本地媒体库。')
      const d = z
        .object({
          apiKey: z.string().max(256).optional(),
          clearKey: z.boolean().optional(),
          baseUrl: z.string().trim().max(512).optional(),
          imageBaseUrl: z.string().trim().max(512).optional(),
          language: z.string().trim().min(2).max(16).optional(),
          metadataLanguages: metadataLanguagesSchema.optional(),
          readNfo: z.boolean().optional(),
          writeNfo: z.boolean().optional(),
        })
        .parse(input)
      return localProvider.saveScrapeConfig(d)
    },
    localTestTmdb: async () => localProvider.testTmdb(),
    localScrapeStart: async (folderId) => localProvider.startScrape(folderId === undefined ? undefined : id.parse(folderId)),
    localScrapeRetryFailed: async () => localProvider.retryFailedScrape(),
    localScrapePause: async (paused) => localProvider.pauseScrape(z.boolean().parse(paused)),
    localScrapeCancel: async () => localProvider.cancelScrape(),
    localClearImageCache: async () => localProvider.clearImageCache(),
    localProbeItem: async (itemId) => localProvider.probeItem(id.parse(itemId)),
    localItemPath: async (value) => {
      if (!localActive) throw new UserError("仅本地媒体库支持查看文件路径。")
      return localProvider.itemFileInfo(id.parse(value))
    },
    localRenameItem: async (input) => {
      if (!localActive) throw new UserError("仅本地媒体库支持重命名本地文件。")
      const d = z.object({ id, name: z.string().trim().min(1).max(180) }).parse(input)
      return localProvider.renameItemFile(d.id, d.name)
    },
    localDeleteItem: async (value) => {
      if (!localActive) throw new UserError("仅本地媒体库支持删除本地文件。")
      await localProvider.deleteItemFile(id.parse(value))
    },
    openPaths: async (paths) => {
      const list = z
        .array(z.string().trim().min(1).max(1024).refine((v) => !/[\r\n\0]/.test(v)))
        .min(1)
        .max(500)
        .parse(paths)
      await openLocalPaths(list)
    },
    openStreamUrl: async (input) => {
      const d = z
        .object({
          url: z.string().trim().url().max(4096).refine((u) => /^https?:\/\//i.test(u), '仅支持 HTTP / HTTPS / HLS 直链'),
          userAgent: z.string().trim().max(512).optional(),
          referer: z.string().trim().max(2048).optional(),
        })
        .parse(input)
      if (closing) return
      const request = ++playRequest
      const title = (() => { try { return decodeURIComponent(new URL(d.url).pathname.split('/').pop() || d.url) } catch { return d.url } })()
      const headers: string[] = []
      if (d.userAgent) headers.push(`User-Agent: ${d.userAgent}`)
      if (d.referer) headers.push(`Referer: ${d.referer}`)
      await openEmbeddedPlayer(request, {
        sourceKind: 'stream',
        url: d.url,
        title,
        contextKey: `stream:${title}`,
        isCloudMount: true,
        ...(headers.length > 0 ? { headers } : {}),
      })
    },
    exportPreferences: async () => {
      const chosen = await dialog.showSaveDialog(dialogParent(), {
        defaultPath: 'adolescence-preferences.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (chosen.canceled || !chosen.filePath) return null
      const safe = sanitizePreferencesForExport(preferences.value as unknown as Record<string, unknown>)
      writeFileSync(chosen.filePath, JSON.stringify(safe, null, 2), 'utf8')
      return chosen.filePath
    },
    importPreferences: async () => {
      const chosen = await dialog.showOpenDialog(dialogParent(), {
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (chosen.canceled || !chosen.filePaths[0]) return null
      const fs = await import('node:fs')
      const raw = JSON.parse(fs.readFileSync(chosen.filePaths[0], 'utf8')) as Record<string, unknown>
      const cleaned = sanitizePreferencesForExport(raw)
      if (typeof cleaned.tmdbLanguage === 'string' && !('tmdbMetadataLanguages' in cleaned)) {
        cleaned.tmdbMetadataLanguages = defaultMetadataLanguages(cleaned.tmdbLanguage)
      }
      return applyPreferences(preferences.patch(cleaned))
    },
    registerFileAssoc: async (action) => {
      const act = z.enum(['register', 'unregister']).parse(action)
      if (process.platform !== 'win32') throw new UserError('仅支持 Windows 文件关联。')
      const packagedScript = join(process.resourcesPath, 'file-assoc.ps1')
      const script = !development && existsSync(packagedScript) ? packagedScript : join(root, 'scripts/file-assoc.ps1')
      if (!existsSync(script)) throw new UserError('缺少 scripts/file-assoc.ps1 脚本。')
      return new Promise<string>((resolve, reject) => {
        const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', act, '-ExePath', process.execPath], { windowsHide: true })
        let out = ''
        let err = ''
        child.stdout?.on('data', (c) => { out += String(c) })
        child.stderr?.on('data', (c) => { err += String(c) })
        child.once('close', (code) => {
          if (code === 0) resolve(out.trim() || (act === 'register' ? '已完成 HKCU 文件关联注册。' : '已清理 HKCU 文件关联。'))
          else reject(new UserError(err.trim() || '文件关联操作失败。'))
        })
      })
    },
    browse: (input) => provider().browse(browse.parse(input)),
    detail: (value) => provider().detail(id.parse(value)),
    episodes: (input) => {
      const data = episodesInput.parse(input)
      return provider().episodes(data.seriesId, data.seasonId)
    },
    setPlayed: (input) => {
      const data = setPlayedInput.parse(input)
      return provider().setPlayed(data.id, data.played)
    },
    setFavorite: async (input) => {
      const data = z.object({ id, favorite: z.boolean() }).parse(input)
      return provider().setFavorite(data.id, data.favorite)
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
      await provider().updateMetadata(data)
    },
    identify: (input) => {
      const data = z
        .object({ id, type: z.enum(['Movie', 'Series']), name: z.string().trim().min(1).max(200), year: z.number().int().min(1870).max(2200).optional() })
        .parse(input)
      return provider().searchIdentify({ itemId: data.id, type: data.type, name: data.name, year: data.year })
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
      await provider().applyIdentify(data.id, data.result)
    },
    removeIdentification: async (input) => provider().removeIdentify(id.parse(input)),
    searchImages: async (input) => {
      const data = z.object({ id, type: z.enum(['Primary', 'Backdrop']) }).parse(input)
      return provider().remoteImages(data.id, data.type)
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
      await provider().applyRemoteImage(data.id, data.type, data.image)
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
      await provider().uploadLocalImage(data.id, data.type, bytes, mime)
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
      const activeId = localActive ? LOCAL_SERVER_ID : accounts.active.id
      if (activeId !== data.server) return ''
      return provider().image(data.id, data.type, data.size)
    },
    bookmarks: async (itemKey) => bookmarks.list(bookmarkKey.parse(itemKey)),
    addBookmark: async (input) => bookmarks.add(bookmarkInput.parse(input)),
    deleteBookmark: async (value) => {
      bookmarks.remove(z.uuid().parse(value))
    },
    selectShader: async () => {
      const chosen = await dialog.showOpenDialog(dialogParent(), {
        properties: ['openFile'],
        filters: [{ name: 'GLSL 着色器', extensions: ['glsl', 'hook'] }],
      })
      return chosen.canceled || !chosen.filePaths[0] ? null : chosen.filePaths[0]
    },
    selectSubtitleFile: async () => {
      const chosen = await dialog.showOpenDialog(playerWin?.dialogParent ?? win, {
        properties: ['openFile'],
        filters: [{ name: '字幕文件', extensions: [...subtitleExtensions] }],
      })
      return chosen.canceled || !chosen.filePaths[0] ? null : chosen.filePaths[0]
    },
    systemFonts: async (refresh) => listSystemFonts(refresh === true),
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
      const entry = await provider().queueEntry(id.parse(input))
      if (request !== playRequest || closing) throw new UserError('播放队列已关闭。')
      player.append(entry)
    },
    play: async (input) => {
      const parsed = playInput.parse(input)
      const targetId = typeof parsed === 'string' ? parsed : parsed.id
      const request = ++playRequest
      const cancelled = () => closing || request !== playRequest
      // An Explorer-launched video can fail while the user still has Emby
      // selected. Retry that exact local entry and original explicit queue;
      // never send a local ID to the active Emby server or walk its directory.
      if (player.state.status === 'failed' && player.state.retry?.id === targetId && shellRetryEntries) {
        const entries = shellRetryEntries
        const entry = entries.find((e) => e.itemId === targetId)
        if (!entry) throw new UserError('原视频已不在打开列表中，请重新选择文件。')
        const source = await entry.load(typeof parsed === 'string' ? undefined : parsed)
        if (cancelled()) return
        await openEmbeddedPlayer(request, {
          ...source, entry, lineup: async () => entries, sourceKind: 'local',
          contextKey: `local:${targetId}`,
        }, entries)
        return
      }
      const source = await provider()
        .play(targetId, {
          ...(typeof parsed === 'string' ? {} : parsed),
          cancelled,
        })
        .catch((error) => {
          if (cancelled()) return
          log('prepare-failed')
          throw error
        })
      if (!source) return
      const contextKey = localActive
        ? `local:${source.itemId || targetId}`
        : `${accounts.active.id}:${accounts.active.userId}:${source.itemId || targetId}`
      await openEmbeddedPlayer(request, { ...source, contextKey })
    },
    local: () => chooseLocalSource(win),
    playerMenuFolders: async () => {
      if (player.state.sourceKind !== 'local') return []
      return localProvider.listFolders().map(folder => ({
        id: folder.id,
        label: folder.displayName,
        online: folder.isOnline,
      }))
    },
    playerMenuAction: async (input) => {
      const request = playerMenuRequest.parse(input)
      const { action } = request
      const parent = playerWin?.dialogParent
      if (!parent || closing || win.isDestroyed()) throw new UserError('播放器已关闭。')
      if (action === 'openFile' || action === 'openFolder' || action === 'openLibraryFolder') {
        if (player.state.sourceKind !== 'local') throw new UserError('当前播放来源不支持打开本地影片。')
        if (request.action === 'openLibraryFolder') {
          const folder = localProvider.listFolders().find(f => f.id === request.folderId)
          if (!folder?.isOnline) throw new UserError('文件夹已移除或不可用。')
          const epoch = playRequest
          const source = await localProvider.playFolder(folder.id)
          if (closing || epoch !== playRequest || player.state.sourceKind !== 'local') return
          await openEmbeddedPlayer(++playRequest, source)
          return
        }
        // Never let HUD renderers supply an arbitrary path or URL through this port.
        await chooseLocalSource(parent, action === 'openFolder', true)
        return
      }
      activeDialogId = ++nextDialogId
      playerWin?.yieldForAppDialog()
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      win.webContents.send('player-app-dialog', {
        kind: action,
        id: activeDialogId,
        ...(request.action === 'settings' && request.section ? { section: request.section } : {}),
      })
    },
    finishPlayerAppDialog: async (value) => {
      const id = z.int().positive().parse(value)
      if (id !== activeDialogId) return
      activeDialogId = 0
      if (playerOnly) win.hide()
      playerWin?.returnFromAppDialog()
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
    adminStatus: async () =>
      localActive
        ? { serverId: LOCAL_SERVER_ID, serverName: '本地媒体库', username: '本机', isAdmin: false }
        : adminApi().status(),
    adminOverview: () => adminApi().overview(),
    adminTasks: () => adminApi().tasks(),
    adminRefreshLibrary: async (serverId) => {
      assertActiveServer(id.parse(serverId))
      return adminApi().refreshLibrary()
    },
    adminRefreshSingleLibrary: async (input) => {
      const d = z.strictObject({ serverId: id, id, name: z.string().min(1).max(256) }).parse(input)
      assertActiveServer(d.serverId)
      return adminApi().refreshSingleLibrary(d)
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
          mode: z.enum(['missing', 'replace', 'language']),
          replaceImages: z.boolean(),
        })
        .parse(input)
      if (d.serverId) assertActiveServer(d.serverId)
      if (localActive) return localProvider.refreshItem(d)
      if (d.mode === 'language') throw new UserError('按语言刷新仅适用于本地媒体库。')
      return adminApi().refreshItem(d)
    },
    updateState: async () => updater.getState(),
    checkForUpdates: () => updater.check(),
    downloadUpdate: (input) => {
      const d = z.object({ autoInstall: z.boolean().optional() }).optional().parse(input)
      return updater.download(Boolean(d?.autoInstall))
    },
    cancelUpdateDownload: async () => updater.cancel(),
    installUpdate: () => updater.install(),
    openReleasePage: () => updater.openReleasePage(),
  }

  const hudAllowed = new Set<keyof Operations>([
    'preferences',
    'savePreferences',
    'clearCache',
    'exportPreferences',
    'importPreferences',
    'registerFileAssoc',
    'updateState',
    'checkForUpdates',
    'downloadUpdate',
    'cancelUpdateDownload',
    'installUpdate',
    'openReleasePage',
    'bookmarks',
    'addBookmark',
    'deleteBookmark',
    'selectShader',
    'selectSubtitleFile',
    'systemFonts',
    'control',
    'playerWindow',
    'playerMenuAction',
    'playerMenuFolders',
    'queue',
    'checkConnection',
    'preview',
  ])
  for (const key of Object.keys(handlers) as (keyof Operations)[]) {
    ipcMain.handle('app:' + key, async (event, input): Promise<Result<unknown>> => {
      if (closing) return { ok: false, error: '无效窗口。' }
      const fromMain = key !== 'preview' && key !== 'playerMenuAction' && key !== 'playerMenuFolders' && event.senderFrame === win.webContents.mainFrame
      const fromHud = hudAllowed.has(key) && event.senderFrame === playerWin?.hudFrame
      if (!fromMain && !fromHud) return { ok: false, error: '无效窗口。' }
      activeDialogParent = fromHud ? (playerWin?.dialogParent ?? win) : win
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
  // If the library renderer reloads before dismissing its dialog, do not leave
  // the native player hidden. Finishing a stale dialog cannot focus a new video.
  const releaseAppDialog = () => {
    if (!activeDialogId) return
    activeDialogId = 0
    if (playerOnly) win.hide()
    playerWin?.returnFromAppDialog()
  }
  win.webContents.on('did-start-loading', releaseAppDialog)
  win.webContents.on('render-process-gone', releaseAppDialog)
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('playback', player.state)
    win.webContents.send('updater', updater.getState())
  })
  win.once('ready-to-show', () => { if (!playerOnly && !closing) win.show() })
  const devURL = process.env.ELECTRON_RENDERER_URL
  if (development && devURL && ['localhost', '127.0.0.1'].includes(new URL(devURL).hostname))
    await win.loadURL(devURL)
  else await win.loadFile(join(__dirname, '../renderer/index.html'))
  dispatchShellLaunch = ({ argv, cwd }) => {
    void (async () => {
      const incoming = await explicitVideoPaths(extractVideoArgsFromArgv(argv), cwd)
      if (closing) return
      if (incoming.length) await openShellVideos(incoming)
      else if (hasShellFileIntent(argv, cwd, root)) return // stale/unsupported file association
      else if (allowOrdinarySecondary(development, preferences.value.instanceMode, false)) return
      else if (playerOnly && shellPlaybackStarted) playerWin?.focus()
      else if (!win.isDestroyed()) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    })().catch(() => {})
  }
  if (initialVideos.length) void openShellVideos(initialVideos)
  for (const launch of pendingShellLaunches.splice(0)) dispatchShellLaunch(launch)
}
app.on('window-all-closed', () => app.quit())
const hasSingleLock = app.requestSingleInstanceLock()
const allowSecondary = !hasSingleLock && development &&
  allowOrdinarySecondary(development, new PreferenceStore(join(data, 'preferences.json')).value.instanceMode,
    hasShellFileIntent(process.argv, process.cwd(), root))
if (!hasSingleLock && !allowSecondary) {
  // The primary handles all association launches (regardless of preference).
  // Ordinary development multi-launch remains available only when explicitly set.
  app.quit()
}
else {
  void start().catch(() => {
    dialog.showErrorBox('Adolescence', '启动失败，请检查本地数据目录、系统凭据加密及前端构建。')
    app.exit(1)
  })
}
