import type { Preferences, Segment } from './preferences'
export type Endpoint = { url: string; userAgent: string; referer: string }
export type Login = Endpoint & { username: string; password: string }
export type Account = { id: string; name: string; username: string }
export type Session = { servers: (Account & { host: string })[]; activeServerId: string | null }
export type ItemType = 'Movie' | 'Series' | 'Episode' | 'Video'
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
}
export type Season = {
  id: string
  name: string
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
  views: { id: string; name: string }[]
  items: Movie[]
  resume: Movie[]
  total: number
}
export type Browse = {
  library: string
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
export type Playback = {
  segment?: Segment
  chapters?: { time: number; title: string }[]
  timelineId?: string
  remote?: boolean
  retry?: { id: string; resume?: number }
  controlsHidden?: boolean
  boosting?: boolean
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
export type PlayerWindowCommand =
  | { action: 'close' | 'minimize' | 'maximize' | 'fullscreen' | 'mini' | 'wake' }
  | { action: 'pin'; pinned: boolean }
  | { action: 'drag'; dx: number; dy: number }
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
  mode: 'missing' | 'replace'
  replaceImages: boolean
}
export interface Desktop {
  preferences(): Promise<Preferences>
  savePreferences(input: Preferences): Promise<Preferences>
  clearCache(): Promise<void>
  checkConnection(): Promise<boolean>
  session(): Promise<Session>
  probe(input: Endpoint): Promise<string>
  login(input: Login): Promise<Session>
  select(id: string): Promise<Session>
  remove(id: string): Promise<Session>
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
  play(input: PlayInput): Promise<void>
  enqueue(id: string): Promise<void>
  queue(): Promise<string[]>
  preview(input: { timelineId: string; time: number | null }): Promise<string>
  local(): Promise<void>
  control(input: Controls): Promise<void>
  playerWindow(input: PlayerWindowCommand): Promise<void>
  window(action: 'minimize' | 'maximize' | 'close'): Promise<void>
  adminStatus(): Promise<AdminStatus>
  adminOverview(): Promise<AdminOverview>
  adminTasks(): Promise<ScheduledTask[]>
  adminRefreshLibrary(serverId: string): Promise<{ accepted: boolean; alreadyRunning: boolean }>
  adminListDirs(input: { serverId: string; path?: string }): Promise<ServerDirEntry[]>
  adminCreateLibrary(input: CreateLibraryInput): Promise<void>
  adminDeleteLibrary(input: LibraryTarget): Promise<void>
  adminRenameLibrary(input: RenameLibraryInput): Promise<void>
  adminAddLibraryPath(input: LibraryPathMutation): Promise<void>
  adminRemoveLibraryPath(input: LibraryPathMutation): Promise<void>
  adminUpdateLibraryOptions(input: UpdateLibraryOptionsInput): Promise<void>
  refreshItem(input: RefreshItemInput): Promise<void>
  subscribe(fn: (p: Playback) => void): () => void
}
export type Operations = Omit<Desktop, 'subscribe'>
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }
declare global {
  interface Window {
    desktop: Desktop
  }
}
