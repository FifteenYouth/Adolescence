import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Desktop, Operations, Result } from '../shared/types'

function call<K extends keyof Operations>(key: K) {
  return async (...args: Parameters<Operations[K]>): Promise<Awaited<ReturnType<Operations[K]>>> => {
    const result: Result<Awaited<ReturnType<Operations[K]>>> = await ipcRenderer.invoke(
      'app:' + key,
      ...args,
    )
    if (!result.ok) throw new Error(result.error)
    return result.value
  }
}
const desktop: Desktop = {
  preferences: call('preferences'),
  savePreferences: call('savePreferences'),
  onPreferencesChanged(fn) {
    const listener = (_: unknown, value: Parameters<typeof fn>[0]) => fn(value)
    ipcRenderer.on('preferences-changed', listener)
    return () => { ipcRenderer.removeListener('preferences-changed', listener) }
  },
  clearCache: call('clearCache'),
  checkConnection: call('checkConnection'),
  session: call('session'),
  probe: call('probe'),
  login: call('login'),
  select: call('select'),
  remove: call('remove'),
  enterLocal: call('enterLocal'),
  localLibraries: call('localLibraries'),
  localLibraryCreate: call('localLibraryCreate'),
  localLibraryRename: call('localLibraryRename'),
  localLibraryRemove: call('localLibraryRemove'),
  localLibraryScan: call('localLibraryScan'),
  localFolders: call('localFolders'),
  pickLocalFolder: call('pickLocalFolder'),
  localFolderAdd: call('localFolderAdd'),
  localFolderUpdate: call('localFolderUpdate'),
  localFolderRemove: call('localFolderRemove'),
  localFolderScan: call('localFolderScan'),
  localDetectVolumes: call('localDetectVolumes'),
  localScrapeConfig: call('localScrapeConfig'),
  localSaveScrapeConfig: call('localSaveScrapeConfig'),
  localTestTmdb: call('localTestTmdb'),
  localScrapeStart: call('localScrapeStart'),
  localScrapeRetryFailed: call('localScrapeRetryFailed'),
  localScrapePause: call('localScrapePause'),
  localScrapeCancel: call('localScrapeCancel'),
  localClearImageCache: call('localClearImageCache'),
  localProbeItem: call('localProbeItem'),
  localItemPath: call('localItemPath'),
  localRenameItem: call('localRenameItem'),
  localDeleteItem: call('localDeleteItem'),
  openPaths: call('openPaths'),
  openStreamUrl: call('openStreamUrl'),
  exportPreferences: call('exportPreferences'),
  importPreferences: call('importPreferences'),
  registerFileAssoc: call('registerFileAssoc'),
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  browse: call('browse'),
  detail: call('detail'),
  episodes: call('episodes'),
  setPlayed: call('setPlayed'),
  setFavorite: call('setFavorite'),
  updateMetadata: call('updateMetadata'),
  identify: call('identify'),
  applyIdentification: call('applyIdentification'),
  removeIdentification: call('removeIdentification'),
  searchImages: call('searchImages'),
  applyRemoteImage: call('applyRemoteImage'),
  selectImage: call('selectImage'),
  image: call('image'),
  bookmarks: call('bookmarks'),
  addBookmark: call('addBookmark'),
  deleteBookmark: call('deleteBookmark'),
  selectShader: call('selectShader'),
  selectSubtitleFile: call('selectSubtitleFile'),
  systemFonts: call('systemFonts'),
  play: call('play'),
  queue: call('queue'),
  preview: call('preview'),
  enqueue: call('enqueue'),
  local: call('local'),
  control: call('control'),
  playerWindow: call('playerWindow'),
  playerMenuAction: call('playerMenuAction'),
  playerMenuFolders: call('playerMenuFolders'),
  finishPlayerAppDialog: call('finishPlayerAppDialog'),
  onPlayerContextMenu(fn) {
    const listener = (_: unknown, point: Parameters<typeof fn>[0]) => fn(point)
    ipcRenderer.on('player-context-menu', listener)
    return () => { ipcRenderer.removeListener('player-context-menu', listener) }
  },
  onPlayerAppDialog(fn) {
    const listener = (_: unknown, request: Parameters<typeof fn>[0]) => fn(request)
    ipcRenderer.on('player-app-dialog', listener)
    return () => { ipcRenderer.removeListener('player-app-dialog', listener) }
  },
  window: call('window'),
  adminStatus: call('adminStatus'),
  adminOverview: call('adminOverview'),
  adminTasks: call('adminTasks'),
  adminRefreshLibrary: call('adminRefreshLibrary'),
  adminRefreshSingleLibrary: call('adminRefreshSingleLibrary'),
  adminListDirs: call('adminListDirs'),
  adminCreateLibrary: call('adminCreateLibrary'),
  adminDeleteLibrary: call('adminDeleteLibrary'),
  adminRenameLibrary: call('adminRenameLibrary'),
  adminAddLibraryPath: call('adminAddLibraryPath'),
  adminRemoveLibraryPath: call('adminRemoveLibraryPath'),
  adminUpdateLibraryOptions: call('adminUpdateLibraryOptions'),
  refreshItem: call('refreshItem'),
  updateState: call('updateState'),
  checkForUpdates: call('checkForUpdates'),
  downloadUpdate: call('downloadUpdate'),
  cancelUpdateDownload: call('cancelUpdateDownload'),
  installUpdate: call('installUpdate'),
  openReleasePage: call('openReleasePage'),
  subscribe(fn) {
    const listener = (_: unknown, value: Parameters<typeof fn>[0]) => fn(value)
    ipcRenderer.on('playback', listener)
    return () => {
      ipcRenderer.removeListener('playback', listener)
    }
  },
  subscribeUpdate(fn) {
    const listener = (_: unknown, value: Parameters<typeof fn>[0]) => fn(value)
    ipcRenderer.on('updater', listener)
    return () => {
      ipcRenderer.removeListener('updater', listener)
    }
  },
}
contextBridge.exposeInMainWorld('desktop', desktop)
