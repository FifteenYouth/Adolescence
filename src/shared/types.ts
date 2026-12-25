import type { MetadataLanguages } from './metadataLanguages'
import type { Preferences, Segment } from './preferences'
import type { ResizeEdge } from './miniWindow'
import type { PlayerShortcut } from './playerShortcuts'
export type Endpoint = { url: string; userAgent: string; referer: string }
export type Login = Endpoint & { username: string; password: string }
export type Account = { id: string; name: string; username: string }
export type Session = { servers: (Account & { host: string })[]; activeServerId: string | null }
export const LOCAL_SERVER_ID = 'local'
export type ItemType = 'Movie' | 'Series' | 'Episode' | 'Video'
export type StorageKind = 'fixed' | 'removable' | 'cloud-mount'
export type LocalContentKind = 'Movie' | 'Series' | 'Mixed'
export type LibraryView = {
  id: string
  name: string
  subtitle?: string
  offline?: boolean
  storageKind?: StorageKind
  subPath?: string
  itemCount?: number
  children?: LibraryView[]
}
export type LocalLibrary = { id: string; name: string }
export type LocalFolder = {
  libraryId?: string
  id: string
  displayName: string
  volumeId: string
  volumeLabel: string
  lastMountRoot: string
  relPath: string
  absolutePath: string
  storageKind: StorageKind
  contentKind: LocalContentKind
  isOnline: boolean
  writeNfo: boolean
  readNfo: boolean
  autoScrape: boolean
  itemCount: number
  createdAt: string
  lastScannedAt?: string
}
export type LocalScrapeStatus = {
  queued: number
  running: number
  done: number
  failed: number
  paused: boolean
  active: boolean
  activeTitle?: string
}
export type LocalScrapeConfig = {
  hasKey: boolean
  baseUrl: string
  imageBaseUrl: string
  language: string
  metadataLanguages: MetadataLanguages
  readNfo: boolean
  writeNfo: boolean
  cacheBytes: number
  status: LocalScrapeStatus
}
export type LocalScrapeConfigUpdate = {
  apiKey?: string
  clearKey?: boolean
  baseUrl?: string
  imageBaseUrl?: string
  language?: string
  metadataLanguages?: MetadataLanguages
  readNfo?: boolean
  writeNfo?: boolean
}
export type LocalScanResult = {
  folderId?: string
  added: number
  updated: number
  removed: number
  skippedOffline: number
  errors: number
}
export type LocalFolderAddInput = {
  libraryId?: string
  path: string
  displayName?: string
  contentKind?: LocalContentKind
  storageKind?: StorageKind
}
export type LocalFolderUpdateInput = {
  libraryId?: string | null
  id: string
  displayName?: string
  contentKind?: LocalContentKind
  storageKind?: StorageKind
  readNfo?: boolean
  writeNfo?: boolean
  autoScrape?: boolean
}
export type Movie = {
  id: string
  title: string
  type: ItemType
  seriesId?: string
  seriesName?: string
  seasonNumber?: number
  episodeNumber?: number
  year?: number
  rating?: number
  resume: number
  duration: number
  played: boolean
  favorite: boolean
  originalTitle?: string
  genres: string[]
  unplayedCount?: number
  overview?: string
  image?: string
  posterId?: string
  offline?: boolean
  volumeLabel?: string
  lastDriveLetter?: string
  storageKind?: StorageKind
}
export type Season = {
  id: string
  name: string
  overview?: string
  indexNumber: number
  unplayedCount: number
}
export type Person = {
  id?: string
  imageTag?: string
  name: string
  role?: string
  type?: string
}
export type StreamOption = { index: number; label: string; isDefault: boolean; external: boolean }
export type StreamSelection = { sourceId?: string; audioIndex?: number; subtitleIndex?: number }
export type MediaInfo = {
  sourceId?: string
  path?: string
  videoLabel?: string
  audio: StreamOption[]
  subtitles: StreamOption[]
  defaultAudio?: number
  defaultSubtitle?: number
  container?: string
  videoCodec?: string
  resolution?: string
  audioCodec?: string
  size?: number
  bitrate?: number
}
export type MediaDetail = Movie & {
  people: Person[]
  seasons: Season[]
  nextEpisode?: Movie
  dateCreated?: string
  mediaInfo?: MediaInfo
  otherVersions?: MediaInfo[]
}
export type MetadataUpdate = {
  id: string
  name: string
  originalTitle: string
  overview: string
  productionYear?: number
}
export type Identification = {
  name: string
  year?: number
  searchProviderName?: string
  providerIds?: Record<string, string>
}
export type RemoteImage = {
  url: string
  thumbnailUrl?: string
  providerName: string
  width?: number
  height?: number
  language?: string
  communityRating?: number
  voteCount?: number
}
export type Catalog = {
  views: LibraryView[]
  items: Movie[]
  resume: Movie[]
  total: number
}
export type Browse = {
  library: string
  subPath?: string
  search: string
  offset: number
  mode?: 'home' | 'library' | 'favorites' | 'history' | 'resume' | 'shelf'
  sort?: 'DateCreated' | 'CommunityRating' | 'ProductionYear' | 'SortName' | 'DatePlayed'
  ascending?: boolean
  kind?: 'Movie' | 'Series' | 'Video' | 'Episode'
  watched?: boolean
  year?: number
}
export const pageSize = 36
export type Track = {
  streamIndex?: number
  id: number
  type: 'audio' | 'sub'
  title?: string
  lang?: string
  codec?: string
  external?: boolean
  selected: boolean
}
export type Bookmark = {
  id: string
  itemKey: string
  time: number
  note: string
  createdAt: string
}
export type CacheRange = { start: number; end: number }
export type VideoEq = {
  brightness: number
  contrast: number
  saturation: number
  gamma: number
}
export type AspectMode = 'auto' | '16:9' | '4:3' | '21:9'
export type FitMode = 'contain' | 'cover'
export type RotateAngle = 0 | 90 | 180 | 270
export type SleepTimerState = {
  mode: 'off' | 'end-of-file' | 'minutes'
  endsAt?: number
}
export type PlaybackSourceKind = 'emby' | 'local' | 'stream'
export type PlayerMenuFolder = { id: string; label: string; online: boolean }
export type Playback = {
  sourceKind?: PlaybackSourceKind
  segment?: Segment
  chapters?: { time: number; title: string }[]
  timelineId?: string
  remote?: boolean
  retry?: { id: string; resume?: number }
  controlsHidden?: boolean
  /** Temporary rate sent to mpv for the current arrow hold; absent outside a hold. */
  boostSpeed?: number
  videoReady?: boolean
  buffering?: boolean
  bufferPercent?: number
  seeking?: boolean
  seekTarget?: number
  queueIndex: number
  queueSize: number
  queueRevision: number
  autoplay: boolean
  variants: string[]
  variant: number
  loadingText?: string
  cacheSeconds?: number
  cacheRanges?: CacheRange[]
  droppedFrames?: number
  delayedFrames?: number
  hwdecCopy?: boolean
  videoCodec?: string
  audioCodec?: string
  fps?: number
  networkPressure?: 'good' | 'tight' | 'stalled'
  audioDelay?: number
  subDelay?: number
  secondarySubId?: number
  aspect?: AspectMode
  fit?: FitMode
  rotate?: RotateAngle
  zoom?: number
  hflip?: boolean
  vflip?: boolean
  audioDevice?: string
  audioDevices?: { name: string; description: string }[]
  activeProfiles?: string[]
  eq?: VideoEq
  abLoop?: { a?: number; b?: number }
  sleepTimer?: SleepTimerState
  toast?: { id: number; text: string }
  renderPreset?: string
  volumeMax?: number
  videoBitrate?: number
  sourceBitrate?: number
  networkBitrate?: number
  lastNetworkBitrate?: number
  cacheIdle?: boolean
  mini?: boolean
  syncFailed?: boolean
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'failed'
  title: string
  subTitle?: string
  itemId?: string
  time: number
  duration: number
  volume: number
  mute: boolean
  speed: number
  fullscreen: boolean
  tracks: Track[]
  videoSize?: string
  /** Display aspect from mpv, accounting for non-square pixels and stream rotation. */
  displayAspect?: number
  message?: string
  decoder?: string
  subtitle?: string
}
export const idle: Playback = {
  queueIndex: 0,
  queueSize: 0,
  queueRevision: 0,
  autoplay: true,
  variants: [],
  variant: 0,
  status: 'idle',
  title: '',
  time: 0,
  duration: 0,
  volume: 100,
  mute: false,
  speed: 1,
  fullscreen: false,
  tracks: [],
}
export type Controls =
  | { action: 'shortcut'; key: PlayerShortcut }
  | { action: 'skipSegment' | 'dismissSegment' }
  | { action: 'next' | 'previous' | 'toggleAutoplay' }
  | { action: 'jump' | 'remove' | 'variant'; index: number }
  | { action: 'pause' | 'stop' | 'fullscreen' | 'audio' | 'subtitle' | 'mute' | 'focus' }
  | { action: 'seek'; time: number; scrub?: boolean }
  | { action: 'seekBy'; delta: number }
  | { action: 'volume'; value: number }
  | { action: 'speed'; value: number }
  | { action: 'setAudio'; id: number }
  | { action: 'setSubtitle'; id: number }
  | { action: 'setSecondarySubtitle'; id: number }
  | { action: 'setAudioDelay'; value: number }
  | { action: 'adjustAudioDelay'; delta: number }
  | { action: 'setSubDelay'; value: number }
  | { action: 'adjustSubDelay'; delta: number }
  | { action: 'setAspect'; aspect: AspectMode }
  | { action: 'setFit'; mode: FitMode }
  | { action: 'rotate'; angle: RotateAngle }
  | { action: 'setEq'; eq: Partial<VideoEq> }
  | { action: 'resetEq' }
  | { action: 'abLoop' }
  | { action: 'screenshot'; withSub: boolean }
  | { action: 'setSleepTimer'; mode: 'off' | 'end-of-file' | 'minutes'; minutes?: number }
  | { action: 'loadSubtitle'; path: string }
  | { action: 'hudLift'; active: boolean }
  | { action: 'frameStep' | 'frameBackStep' | 'toggleHflip' | 'toggleVflip' }
  | { action: 'setZoom'; value: number }
  | { action: 'setAudioDevice'; name: string }
export type PlayerMenuAction = 'openFile' | 'openFolder' | 'openUrl' | 'settings'
export const videoSettingsSections = ['shaders', 'hdr', 'decoder', 'deinterlace'] as const
export type VideoSettingsSection = (typeof videoSettingsSections)[number]
export type PlayerMenuRequest =
  | { action: Exclude<PlayerMenuAction, 'settings'> }
  | { action: 'settings'; section?: VideoSettingsSection }
  | { action: 'openLibraryFolder'; folderId: string }
export type PlayerAppDialogRequest =
  | { kind: 'openUrl'; id: number }
  | { kind: 'settings'; id: number; section?: VideoSettingsSection }
export type PlayerWindowCommand =
  | { action: 'close' | 'minimize' | 'maximize' | 'fullscreen' | 'mini' | 'wake' | 'sync' }
  | { action: 'arrow'; key: 'ArrowLeft' | 'ArrowRight'; phase: 'down' | 'up' }
  | { action: 'pin'; pinned: boolean }
  | { action: 'drag'; dx: number; dy: number }
  | { action: 'miniResize'; phase: 'start'; edge: ResizeEdge }
  | { action: 'miniResize'; phase: 'move'; dx: number; dy: number }
  | { action: 'miniResize'; phase: 'end' }
export type PlayInput =
  | string
  | ({ id: string; fromStart?: boolean; resume?: number } & StreamSelection)
export type AdminStatus = {
  serverId: string
  serverName: string
  username: string
  isAdmin: boolean
  version?: string
  operatingSystem?: string
}
export type LibraryCounts = {
  movies: number
  series: number
  episodes: number
  total: number
}
export type LibraryFolder = {
  itemId?: string
  id: string
  name: string
  collectionType: string
  locations: string[]
  refreshStatus?: string
  refreshProgress?: number
  enableRealtimeMonitor: boolean
  enableChapterImageExtraction: boolean
  metadataFetchers: string[]
  disabledMetadataFetchers: string[]
  imageFetchers: string[]
  disabledImageFetchers: string[]
  rawOptions?: Record<string, unknown>
}
export type ScheduledTask = {
  id: string
  name: string
  key?: string
  state: 'Idle' | 'Running' | 'Cancelling'
  progress?: number
  lastStatus?: string
  lastStart?: string
  lastEnd?: string
  lastError?: string
}
export type AvailableFetcherGroup = {
  type: string
  metadataFetchers: string[]
  imageFetchers: string[]
}
export type AdminOverview = {
  status: AdminStatus
  counts?: LibraryCounts
  folders: LibraryFolder[]
  tasks: ScheduledTask[]
  availableOptions: AvailableFetcherGroup[]
}
export type ServerDirEntry = {
  name: string
  path: string
  type: 'Drive' | 'Directory'
}
export type CreateLibraryInput = {
  serverId: string
  name: string
  collectionType: 'movies' | 'tvshows' | 'mixed' | 'musicvideos' | 'homevideos'
  paths: string[]
  enableRealtimeMonitor: boolean
}
export type LibraryTarget = {
  id: string
  serverId: string
  name: string
}
export type RenameLibraryInput = LibraryTarget & {
  newName: string
}
export type LibraryPathMutation = LibraryTarget & {
  path: string
}
export type UpdateLibraryOptionsInput = {
  serverId: string
  id: string
  enableRealtimeMonitor: boolean
  enableChapterImageExtraction: boolean
  metadataFetchers?: string[]
  disabledMetadataFetchers?: string[]
  imageFetchers?: string[]
  disabledImageFetchers?: string[]
}
export type RefreshItemInput = {
  serverId?: string
  id: string
  mode: 'missing' | 'replace' | 'language'
  replaceImages: boolean
}
export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'installing'
  | 'error'
export type UpdateInstallMode = 'nsis' | 'portable' | 'dev'
export type ReleaseAssetInfo = {
  name: string
  downloadUrl: string
  size: number
  sha256?: string
  sha512?: string
}
export type UpdateState = {
  phase: UpdatePhase
  currentVersion: string
  latestVersion?: string
  releaseName?: string
  releaseNotes?: string
  publishedAt?: string
  releaseUrl?: string
  asset?: ReleaseAssetInfo
  downloadedBytes?: number
  totalBytes?: number
  percent?: number
  bytesPerSecond?: number
  installerPath?: string
  canAutoInstall: boolean
  installMode: UpdateInstallMode
  checkedAt?: string
  error?: string
}
export interface Desktop {
  preferences(): Promise<Preferences>
  savePreferences(patch: Partial<Preferences>): Promise<Preferences>
  onPreferencesChanged(fn: (value: Preferences) => void): () => void
  clearCache(): Promise<void>
  checkConnection(): Promise<boolean>
  session(): Promise<Session>
  probe(input: Endpoint): Promise<string>
  login(input: Login): Promise<Session>
  select(id: string): Promise<Session>
  remove(id: string): Promise<Session>
  enterLocal(): Promise<Session>
  localLibraries(): Promise<LocalLibrary[]>
  localLibraryCreate(input: { name: string }): Promise<LocalLibrary>
  localLibraryRename(input: { id: string; name: string }): Promise<LocalLibrary>
  localLibraryRemove(id: string): Promise<void>
  localLibraryScan(id: string): Promise<LocalScanResult>
  localFolders(): Promise<LocalFolder[]>
  pickLocalFolder(): Promise<string | null>
  localFolderAdd(input: LocalFolderAddInput): Promise<{ folder: LocalFolder; scan: LocalScanResult }>
  localFolderUpdate(input: LocalFolderUpdateInput): Promise<LocalFolder>
  localFolderRemove(id: string): Promise<void>
  localFolderScan(id?: string): Promise<LocalScanResult>
  localDetectVolumes(): Promise<{ onlineFolders: number; offlineFolders: number; remapped: string[] }>
  localScrapeConfig(): Promise<LocalScrapeConfig>
  localSaveScrapeConfig(input: LocalScrapeConfigUpdate): Promise<LocalScrapeConfig>
  localTestTmdb(): Promise<boolean>
  localScrapeStart(folderId?: string): Promise<LocalScrapeStatus>
  localScrapeRetryFailed(): Promise<LocalScrapeStatus>
  localScrapePause(paused: boolean): Promise<LocalScrapeStatus>
  localScrapeCancel(): Promise<LocalScrapeStatus>
  localClearImageCache(): Promise<{ freedBytes: number }>
  localProbeItem(id: string): Promise<MediaInfo | null>
  localItemPath(id: string): Promise<{ path: string; name: string; ext: string; isDirectory: boolean; offline: boolean }>
  localRenameItem(input: { id: string; name: string }): Promise<{ name: string; path: string }>
  localDeleteItem(id: string): Promise<void>
  openPaths(paths: string[]): Promise<void>
  openStreamUrl(input: { url: string; userAgent?: string; referer?: string }): Promise<void>
  exportPreferences(): Promise<string | null>
  importPreferences(): Promise<Preferences | null>
  registerFileAssoc(action: 'register' | 'unregister'): Promise<string>
  pathForFile?(file: File): string
  browse(input: Browse): Promise<Catalog>
  detail(id: string): Promise<MediaDetail>
  episodes(input: { seriesId: string; seasonId: string }): Promise<Movie[]>
  setPlayed(input: { id: string; played: boolean }): Promise<{ played: boolean }>
  setFavorite(input: { id: string; favorite: boolean }): Promise<void>
  updateMetadata(input: MetadataUpdate): Promise<void>
  identify(input: {
    id: string
    type: 'Movie' | 'Series'
    name: string
    year?: number
  }): Promise<Identification[]>
  applyIdentification(input: { id: string; result: Identification }): Promise<void>
  removeIdentification(id: string): Promise<void>
  searchImages(input: { id: string; type: 'Primary' | 'Backdrop' }): Promise<RemoteImage[]>
  applyRemoteImage(input: {
    id: string
    type: 'Primary' | 'Backdrop'
    image: RemoteImage
  }): Promise<void>
  selectImage(input: { id: string; type: 'Primary' | 'Backdrop' }): Promise<boolean>
  image(input: {
    server: string
    id: string
    type: string
    size?: 'card' | 'hero' | 'portrait'
  }): Promise<string>
  bookmarks(itemKey: string): Promise<Bookmark[]>
  addBookmark(input: { itemKey: string; time: number; note: string }): Promise<Bookmark>
  deleteBookmark(id: string): Promise<void>
  selectShader(): Promise<string | null>
  selectSubtitleFile(): Promise<string | null>
  systemFonts(refresh?: boolean): Promise<SystemFont[]>
  play(input: PlayInput): Promise<void>
  enqueue(id: string): Promise<void>
  queue(): Promise<string[]>
  preview(input: { timelineId: string; time: number | null }): Promise<string>
  local(): Promise<void>
  control(input: Controls): Promise<void>
  playerWindow(input: PlayerWindowCommand): Promise<void>
  playerMenuAction(input: PlayerMenuRequest): Promise<void>
  playerMenuFolders(): Promise<PlayerMenuFolder[]>
  onPlayerContextMenu(fn: (point: { x: number; y: number }) => void): () => void
  onPlayerAppDialog(fn: (request: PlayerAppDialogRequest) => void): () => void
  finishPlayerAppDialog(id: number): Promise<void>
  window(action: 'minimize' | 'maximize' | 'close'): Promise<void>
  adminStatus(): Promise<AdminStatus>
  adminOverview(): Promise<AdminOverview>
  adminTasks(): Promise<ScheduledTask[]>
  adminRefreshLibrary(serverId: string): Promise<{ accepted: boolean; alreadyRunning: boolean }>
  adminRefreshSingleLibrary(input: LibraryTarget): Promise<{ accepted: boolean; alreadyRunning: boolean }>
  adminListDirs(input: { serverId: string; path?: string }): Promise<ServerDirEntry[]>
  adminCreateLibrary(input: CreateLibraryInput): Promise<void>
  adminDeleteLibrary(input: LibraryTarget): Promise<void>
  adminRenameLibrary(input: RenameLibraryInput): Promise<void>
  adminAddLibraryPath(input: LibraryPathMutation): Promise<void>
  adminRemoveLibraryPath(input: LibraryPathMutation): Promise<void>
  adminUpdateLibraryOptions(input: UpdateLibraryOptionsInput): Promise<void>
  refreshItem(input: RefreshItemInput): Promise<void>
  updateState(): Promise<UpdateState>
  checkForUpdates(): Promise<UpdateState>
  downloadUpdate(input?: { autoInstall?: boolean }): Promise<UpdateState>
  cancelUpdateDownload(): Promise<UpdateState>
  installUpdate(): Promise<void>
  openReleasePage(): Promise<void>
  subscribe(fn: (p: Playback) => void): () => void
  subscribeUpdate(fn: (state: UpdateState) => void): () => void
}
export type SystemFont = { family: string; label: string; cjk?: boolean }
export type Operations = Omit<Desktop, 'subscribe' | 'subscribeUpdate' | 'onPreferencesChanged' | 'onPlayerContextMenu' | 'onPlayerAppDialog' | 'pathForFile'>
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }
declare global {
  interface Window {
    desktop: Desktop
  }
}
