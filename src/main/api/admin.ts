import type {
  AdminOverview,
  AdminStatus,
  AvailableFetcherGroup,
  CreateLibraryInput,
  LibraryCounts,
  LibraryFolder,
  LibraryPathMutation,
  LibraryTarget,
  RefreshItemInput,
  RenameLibraryInput,
  ScheduledTask,
  ServerDirEntry,
  UpdateLibraryOptionsInput,
} from '../../shared/types'
import type { Server } from '../storage'
import { headers } from './emby'
import { normalize, UserError } from '../utils'

const SENSITIVE_KEY = /(password|username|token|apikey|secret|credential|authorization)/i
const PATH_KEY = /^(networkpath|path)$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (isRecord(raw) && Array.isArray(raw.Items)) return raw.Items
  return []
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function strArr(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

function stripUserinfo(value: string): string {
  return value
    .replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/@\s]+@/, '$1')
    .replace(/^(\/\/|\\\\)[^/@\\\s]+@/, '$1')
}

function sanitizeValue(value: unknown, key?: string): unknown {
  if (typeof value === 'string') {
    return key && PATH_KEY.test(key) ? stripUserinfo(value) : value
  }
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeValue(entry))
  }
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(k)) continue
    out[k] = sanitizeValue(v, k)
  }
  return out
}

export function sanitizeOptions(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined
  return sanitizeValue(raw) as Record<string, unknown>
}

function preferredTypeForCollection(collectionType?: string): string | undefined {
  switch (collectionType?.toLowerCase()) {
    case 'movies':
      return 'Movie'
    case 'tvshows':
      return 'Series'
    case 'musicvideos':
      return 'MusicVideo'
    case 'homevideos':
      return 'Video'
    default:
      return undefined
  }
}

function findPrimaryTypeOptionIndex(typeOptions: unknown[], collectionType?: string): number {
  const preferred = preferredTypeForCollection(collectionType)
  if (preferred) {
    const idx = typeOptions.findIndex(
      (entry) => isRecord(entry) && typeof entry.Type === 'string' && entry.Type === preferred,
    )
    if (idx !== -1) return idx
  }
  return typeOptions.findIndex((entry) => isRecord(entry))
}

function parseLibraryFolder(raw: unknown): LibraryFolder | null {
  if (!isRecord(raw)) return null
  const name = str(raw.Name) ?? ''
  const id = str(raw.Id) ?? str(raw.ItemId) ?? name
  if (!id && !name) return null
  const collectionType = str(raw.CollectionType) ?? 'mixed'
  const options = isRecord(raw.LibraryOptions) ? raw.LibraryOptions : undefined
  const locations = strArr(raw.Locations)
  const pathInfos =
    options && Array.isArray(options.PathInfos)
      ? options.PathInfos.map((p) => (isRecord(p) ? str(p.Path) : undefined)).filter(
          (p): p is string => p !== undefined,
        )
      : []
  const typeOptions = options && Array.isArray(options.TypeOptions) ? options.TypeOptions : []
  const primaryIdx = findPrimaryTypeOptionIndex(typeOptions, collectionType)
  const primary = primaryIdx !== -1 && isRecord(typeOptions[primaryIdx]) ? typeOptions[primaryIdx] : undefined

  const metaOrder = primary ? strArr(primary.MetadataFetcherOrder) : []
  const metaFetchers = metaOrder.length ? metaOrder : primary ? strArr(primary.MetadataFetchers) : []
  const imageOrder = primary ? strArr(primary.ImageFetcherOrder) : []
  const imageFetchers = imageOrder.length ? imageOrder : primary ? strArr(primary.ImageFetchers) : []

  return {
    id,
    itemId: str(raw.ItemId),
    name,
    collectionType,
    locations: (locations.length ? locations : pathInfos).map(stripUserinfo),
    refreshStatus: str(raw.RefreshStatus),
    refreshProgress: num(raw.RefreshProgress),
    enableRealtimeMonitor: options?.EnableRealtimeMonitor === true,
    enableChapterImageExtraction: options?.EnableChapterImageExtraction === true,
    metadataFetchers: metaFetchers,
    disabledMetadataFetchers: primary ? strArr(primary.DisabledMetadataFetchers) : [],
    imageFetchers,
    disabledImageFetchers: primary ? strArr(primary.DisabledImageFetchers) : [],
    rawOptions: sanitizeOptions(options),
  }
}

function parseTaskState(value: unknown): ScheduledTask['state'] {
  if (value === 'Running' || value === 'Cancelling') return value
  return 'Idle'
}

function parseScheduledTask(raw: unknown): ScheduledTask | null {
  if (!isRecord(raw)) return null
  const id = str(raw.Id)
  const name = str(raw.Name)
  if (!id || !name) return null
  const last = isRecord(raw.LastExecutionResult) ? raw.LastExecutionResult : undefined
  return {
    id,
    name,
    key: str(raw.Key),
    state: parseTaskState(raw.State),
    progress: num(raw.CurrentProgressPercentage),
    lastStatus: str(last?.Status),
    lastStart: str(last?.StartTimeUtc),
    lastEnd: str(last?.EndTimeUtc),
    lastError: str(last?.ErrorMessage),
  }
}

function parseFetcherNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry) => {
      if (typeof entry === 'string') return entry
      if (isRecord(entry)) return str(entry.Name)
      return undefined
    })
    .filter((name): name is string => name !== undefined)
}

function parseAvailableOptions(raw: unknown): AvailableFetcherGroup[] {
  if (!isRecord(raw) || !Array.isArray(raw.TypeOptions)) return []
  return raw.TypeOptions.filter(isRecord)
    .map((entry) => {
      const type = str(entry.Type)
      if (!type) return null
      return {
        type,
        metadataFetchers: parseFetcherNames(entry.MetadataFetchers),
        imageFetchers: parseFetcherNames(entry.ImageFetchers),
      }
    })
    .filter((group): group is AvailableFetcherGroup => group !== null)
}

function parseCounts(raw: unknown): LibraryCounts | undefined {
  if (!isRecord(raw)) return undefined
  const movies = num(raw.MovieCount) ?? 0
  const series = num(raw.SeriesCount) ?? 0
  const episodes = num(raw.EpisodeCount) ?? 0
  return { movies, series, episodes, total: movies + series + episodes }
}

function isRefreshLibraryTask(task: ScheduledTask): boolean {
  return task.key === 'RefreshLibrary' || /scan|refresh.*library|扫描媒体库/i.test(task.name)
}

export class EmbyAdmin {
  constructor(
    private server: Server,
    private device: string,
  ) {}

  private async req(
    path: string,
    opts?: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; timeout?: number },
  ): Promise<Response> {
    const h = headers(this.server, this.device)
    const hasBody = opts?.body !== undefined
    if (hasBody) h['Content-Type'] = 'application/json'
    const res = await fetch(normalize(this.server.url) + path, {
      method: opts?.method ?? 'GET',
      headers: h,
      body: hasBody ? JSON.stringify(opts.body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(opts?.timeout ?? 12000),
    }).catch(() => {
      throw new UserError('无法连接服务器，请检查地址、网络和证书。')
    })
    if (!res.ok) {
      await res.body?.cancel()
      if (res.status === 401) throw new UserError('登录已失效，请重新添加此账号。')
      if (res.status === 403) throw new UserError('当前账号无管理员权限（HTTP 403）。')
      if (res.status === 404) throw new UserError('服务器不支持此管理接口（HTTP 404）。')
      throw new UserError('服务器管理请求失败（HTTP ' + res.status + '）。')
    }
    return res
  }

  private async json(path: string, timeout?: number): Promise<unknown> {
    const res = await this.req(path, { timeout })
    const text = await res.text()
    if (!text) return undefined
    return JSON.parse(text)
  }

  async status(): Promise<AdminStatus> {
    const user = await this.json('/Users/' + this.server.userId)
    const isAdmin = isRecord(user) && isRecord(user.Policy) && user.Policy.IsAdministrator === true
    let info: Record<string, unknown> = {}
    try {
      const raw = await this.json('/System/Info')
      if (isRecord(raw)) info = raw
    } catch {
      try {
        const pub = await this.json('/System/Info/Public')
        if (isRecord(pub)) info = pub
      } catch {
        /* Best-effort system metadata. */
      }
    }
    return {
      serverId: this.server.id,
      serverName: str(info.ServerName) || this.server.name,
      username: this.server.username,
      isAdmin,
      version: str(info.Version),
      operatingSystem: str(info.OperatingSystem),
    }
  }

  async requireAdmin(): Promise<AdminStatus> {
    const current = await this.status()
    if (!current.isAdmin) throw new UserError('当前账号无管理员权限。')
    return current
  }

  private async fetchTasks(): Promise<ScheduledTask[]> {
    const raw = await this.json('/ScheduledTasks')
    return asArray(raw)
      .map(parseScheduledTask)
      .filter((task): task is ScheduledTask => task !== null)
  }

  async overview(): Promise<AdminOverview> {
    const status = await this.requireAdmin()
    const [foldersRaw, tasks, countsRaw, optionsRaw] = await Promise.all([
      this.json('/Library/VirtualFolders/Query'),
      this.fetchTasks(),
      this.json('/Items/Counts').catch(() => undefined),
      this.json('/Libraries/AvailableOptions').catch(() => undefined),
    ])
    const folders = asArray(foldersRaw)
      .map(parseLibraryFolder)
      .filter((folder): folder is LibraryFolder => folder !== null)
    return {
      status,
      counts: parseCounts(countsRaw),
      folders,
      tasks,
      availableOptions: parseAvailableOptions(optionsRaw),
    }
  }

  async tasks(): Promise<ScheduledTask[]> {
    await this.requireAdmin()
    return this.fetchTasks()
  }

  async refreshLibrary(): Promise<{ accepted: boolean; alreadyRunning: boolean }> {
    await this.requireAdmin()
    const tasks = await this.fetchTasks()
    const running = tasks.some(
      (task) => isRefreshLibraryTask(task) && (task.state === 'Running' || task.state === 'Cancelling'),
    )
    if (running) return { accepted: false, alreadyRunning: true }
    const res = await this.req('/Library/Refresh', { method: 'POST' })
    await res.body?.cancel()
    return { accepted: true, alreadyRunning: false }
  }

  async refreshSingleLibrary(input: LibraryTarget): Promise<{ accepted: boolean; alreadyRunning: boolean }> {
    if (input.serverId !== this.server.id) throw new UserError('当前服务器已切换，请重新打开管理页面。')
    await this.requireAdmin()
    // VirtualFolder.Id is the configuration ID, not necessarily the media item ID.
    // Resolve it on the current server; never accept an arbitrary item from the renderer.
    const folders = asArray(await this.json('/Library/VirtualFolders/Query'))
    const matches = folders.filter((entry) => isRecord(entry) && (str(entry.Id) ?? str(entry.ItemId)) === input.id)
    const target = matches.length === 1 ? parseLibraryFolder(matches[0]) : null
    if (!target || target.name !== input.name)
      throw new UserError('媒体库已变更，请刷新后重新确认。')
    if (!target.itemId || !/^[a-zA-Z0-9_-]{1,160}$/.test(target.itemId))
      throw new UserError('服务器未提供可用的媒体库项目 ID，无法单库扫描。')
    if (/^(running|refreshing|scanning|queued|cancelling)$/i.test(target.refreshStatus ?? '') ||
        (target.refreshProgress !== undefined && target.refreshProgress > 0 && target.refreshProgress < 100))
      return { accepted: false, alreadyRunning: true }
    // Emby's individual-library scan is a recursive default refresh on the
    // parent item, not POST /Library/Refresh (which scans every library).
    await this.refreshItem({ id: target.itemId, mode: 'missing', replaceImages: false })
    return { accepted: true, alreadyRunning: false }
  }

  async listDirs(path?: string): Promise<ServerDirEntry[]> {
    await this.requireAdmin()
    const isRoot = !path
    const raw = isRoot
      ? await this.json('/Environment/Drives')
      : await this.json(
          `/Environment/DirectoryContents?path=${encodeURIComponent(path)}&includeDirectories=true&includeFiles=false`,
        )
    const type: ServerDirEntry['type'] = isRoot ? 'Drive' : 'Directory'
    return asArray(raw)
      .filter(isRecord)
      .map((entry) => {
        const entryPath = str(entry.Path)
        if (!entryPath) return null
        const cleanPath = stripUserinfo(entryPath)
        return {
          name: str(entry.Name) ?? cleanPath,
          path: cleanPath,
          type,
        }
      })
      .filter((entry): entry is ServerDirEntry => entry !== null)
  }

  async createLibrary(input: CreateLibraryInput): Promise<void> {
    await this.requireAdmin()
    const query = new URLSearchParams({
      name: input.name,
      collectionType: input.collectionType,
      refreshLibrary: 'false',
    })
    const res = await this.req(`/Library/VirtualFolders?${query}`, {
      method: 'POST',
      body: {
        LibraryOptions: {
          EnableRealtimeMonitor: input.enableRealtimeMonitor,
          PathInfos: input.paths.map((p) => ({ Path: p })),
        },
      },
    })
    await res.body?.cancel()
  }

  async deleteLibrary(input: LibraryTarget): Promise<void> {
    await this.requireAdmin()
    const folders = asArray(await this.json('/Library/VirtualFolders/Query'))
    const matches = folders.filter((f) => isRecord(f) && (str(f.Id) ?? str(f.ItemId)) === input.id)
    if (matches.length !== 1 || !isRecord(matches[0]) || matches[0].Name !== input.name)
      throw new UserError('媒体库已变更，请刷新后重新确认。')
    const query = new URLSearchParams({ id: input.id, name: input.name })
    const res = await this.req('/Library/VirtualFolders/Delete?' + query, { method: 'POST' })
    await res.body?.cancel()
  }

  async renameLibrary(input: RenameLibraryInput): Promise<void> {
    await this.requireAdmin()
    const query = new URLSearchParams({
      name: input.name,
      Id: input.id,
      newName: input.newName,
      refreshLibrary: 'false',
    })
    const res = await this.req(`/Library/VirtualFolders/Name?${query}`, { method: 'POST' })
    await res.body?.cancel()
  }

  async addPath(input: LibraryPathMutation): Promise<void> {
    await this.requireAdmin()
    const res = await this.req('/Library/VirtualFolders/Paths?refreshLibrary=false', {
      method: 'POST',
      body: { Id: input.id, Name: input.name, PathInfo: { Path: input.path } },
    })
    await res.body?.cancel()
  }

  async removePath(input: LibraryPathMutation): Promise<void> {
    await this.requireAdmin()
    const query = new URLSearchParams({
      Id: input.id,
      name: input.name,
      path: input.path,
      refreshLibrary: 'false',
    })
    const res = await this.req(`/Library/VirtualFolders/Paths/Delete?${query}`, { method: 'POST' })
    await res.body?.cancel()
  }

  async updateLibraryOptions(input: UpdateLibraryOptionsInput): Promise<void> {
    await this.requireAdmin()
    const raw = await this.json('/Library/VirtualFolders/Query')
    const found = asArray(raw).find(
      (entry) =>
        isRecord(entry) &&
        (str(entry.Id) ?? str(entry.ItemId)) === input.id,
    )
    if (!found || !isRecord(found)) throw new UserError('未找到目标媒体库，请刷新后重试。')

    const merged: Record<string, unknown> = isRecord(found.LibraryOptions)
      ? structuredClone(found.LibraryOptions)
      : {}
    merged.EnableRealtimeMonitor = input.enableRealtimeMonitor
    merged.EnableChapterImageExtraction = input.enableChapterImageExtraction

    const hasFetcherUpdate =
      input.metadataFetchers !== undefined ||
      input.disabledMetadataFetchers !== undefined ||
      input.imageFetchers !== undefined ||
      input.disabledImageFetchers !== undefined

    if (hasFetcherUpdate) {
      const typeOptions: unknown[] = Array.isArray(merged.TypeOptions) ? merged.TypeOptions : []
      const collectionType = str(found.CollectionType)
      const targetIdx = findPrimaryTypeOptionIndex(typeOptions, collectionType)
      let target: Record<string, unknown>
      if (targetIdx !== -1 && isRecord(typeOptions[targetIdx])) {
        target = typeOptions[targetIdx]
      } else {
        target = { Type: preferredTypeForCollection(collectionType) ?? 'Movie' }
        typeOptions.push(target)
        merged.TypeOptions = typeOptions
      }
      if (input.metadataFetchers !== undefined) {
        target.MetadataFetchers = [...input.metadataFetchers]
        target.MetadataFetcherOrder = [...input.metadataFetchers]
      }
      if (input.disabledMetadataFetchers !== undefined) {
        target.DisabledMetadataFetchers = [...input.disabledMetadataFetchers]
      }
      if (input.imageFetchers !== undefined) {
        target.ImageFetchers = [...input.imageFetchers]
        target.ImageFetcherOrder = [...input.imageFetchers]
      }
      if (input.disabledImageFetchers !== undefined) {
        target.DisabledImageFetchers = [...input.disabledImageFetchers]
      }
    }

    const res = await this.req('/Library/VirtualFolders/LibraryOptions', {
      method: 'POST',
      body: { Id: str(found.ItemId) ?? input.id, LibraryOptions: merged },
    })
    await res.body?.cancel()
  }

  async refreshItem(input: RefreshItemInput): Promise<void> {
    const metaMode = input.mode === 'replace' ? 'FullRefresh' : 'Default'
    const replaceMeta = input.mode === 'replace' ? 'true' : 'false'
    const imageMode = input.replaceImages ? 'FullRefresh' : 'Default'
    const replaceImages = input.replaceImages ? 'true' : 'false'
    const res = await this.req(
      `/Items/${encodeURIComponent(input.id)}/Refresh?Recursive=true&MetadataRefreshMode=${metaMode}&ImageRefreshMode=${imageMode}&ReplaceAllMetadata=${replaceMeta}&ReplaceAllImages=${replaceImages}`,
      { method: 'POST' },
    )
    await res.body?.cancel()
  }
}
