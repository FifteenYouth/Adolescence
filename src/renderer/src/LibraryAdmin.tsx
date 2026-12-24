import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Database,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Layers,
  LoaderCircle,
  Plus,
  RefreshCw,
  RotateCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Tv,
  X,
} from 'lucide-react'
import type {
  AdminOverview,
  CreateLibraryInput,
  LibraryFolder,
  Movie,
  ScheduledTask,
  ServerDirEntry,
} from '../../shared/types'
import { ChoiceMenu } from './ChoiceMenu'
import { RemovalDialog } from './RemovalDialog'
import './admin.css'

function AdminChoice<T extends string>({ label, value, options, change, disabled }: {
  label: string
  value: T
  options: { value: T; content: string }[]
  change: (value: T) => void
  disabled?: boolean
}) {
  return <div className="admin-field">
    <span className="admin-field-label">{label}</span>
    <ChoiceMenu name="admin-choice" label={label} value={value} options={options} change={change} disabled={disabled}>
      <span className="truncate">{options.find(o => o.value === value)?.content}</span><ChevronDown />
    </ChoiceMenu>
  </div>
}

const desktop = window.desktop

type AdminTab = 'overview' | 'config' | 'batch'
type CollectionType = CreateLibraryInput['collectionType']
type ScanPhase = 'idle' | 'accepted' | 'running' | 'completed' | 'failed'
type BatchStatus = 'pending' | 'running' | 'ok' | 'error'

type OptionsDraft = {
  enableRealtimeMonitor: boolean
  enableChapterImageExtraction: boolean
  metadataOrder: string[]
  metadataDisabled: string[]
  imageOrder: string[]
  imageDisabled: string[]
}

const COLLECTION_TYPES: { value: CollectionType; label: string }[] = [
  { value: 'movies', label: '电影' },
  { value: 'tvshows', label: '剧集' },
  { value: 'mixed', label: '混合' },
  { value: 'homevideos', label: '家庭视频' },
  { value: 'musicvideos', label: '音乐视频' },
]

function collectionLabel(type: string): string {
  const found = COLLECTION_TYPES.find((item) => item.value === type.toLowerCase())
  if (found) return found.label
  if (/movie/i.test(type)) return '电影'
  if (/tv|show|series/i.test(type)) return '剧集'
  if (/home/i.test(type)) return '家庭视频'
  if (/music/i.test(type)) return '音乐视频'
  return '混合'
}

function isPermissionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '')
  return /\b403\b|\b401\b|无管理员权限|管理员权限|权限不足|权限已被|无权限|登录已失效|forbidden|unauthorized/i.test(
    msg,
  )
}

function errMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作未完成，请稍后重试。'
}

function findScanTask(tasks: ScheduledTask[]): ScheduledTask | undefined {
  return (
    tasks.find((task) => task.key === 'RefreshLibrary') ??
    tasks.find((task) => /scan|refresh|扫描/i.test(task.name))
  )
}

function dedupe(items: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (!item || seen.has(item)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}

function buildOptionsDraft(folder: LibraryFolder, overview: AdminOverview | null): OptionsDraft {
  let metadataOrder = dedupe([...folder.metadataFetchers, ...folder.disabledMetadataFetchers])
  let imageOrder = dedupe([...folder.imageFetchers, ...folder.disabledImageFetchers])

  if (overview && (!metadataOrder.length || !imageOrder.length)) {
    const matchType =
      folder.collectionType === 'tvshows'
        ? /series|tv|show/i
        : folder.collectionType === 'movies'
          ? /movie/i
          : folder.collectionType === 'musicvideos'
            ? /musicvideo/i
            : null
    const groups = matchType
      ? overview.availableOptions.filter((group) => matchType.test(group.type))
      : overview.availableOptions
    if (!metadataOrder.length) {
      metadataOrder = dedupe(groups.flatMap((g) => g.metadataFetchers))
    }
    if (!imageOrder.length) {
      imageOrder = dedupe(groups.flatMap((g) => g.imageFetchers))
    }
  }

  return {
    enableRealtimeMonitor: folder.enableRealtimeMonitor,
    enableChapterImageExtraction: folder.enableChapterImageExtraction,
    metadataOrder,
    metadataDisabled: dedupe(folder.disabledMetadataFetchers),
    imageOrder,
    imageDisabled: dedupe(folder.disabledImageFetchers),
  }
}

function arrayEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  return a.every((v, i) => v === b[i])
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const sa = new Set(a)
  return b.every((v) => sa.has(v))
}

function moveItem(list: string[], index: number, delta: -1 | 1): string[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

function toggleString(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

function parentServerPath(current: string): string | undefined {
  const trimmed = current.replace(/[\\/]+$/, '')
  if (!trimmed || /^[A-Za-z]:$/.test(trimmed)) return undefined
  const idx = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'))
  if (idx < 0) return undefined
  const parent = trimmed.slice(0, idx)
  if (!parent) return trimmed.startsWith('/') ? '/' : undefined
  if (/^[A-Za-z]:$/.test(parent)) return parent + '\\'
  return parent
}

function formatTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function LibraryAdmin({
  serverId,
  serverName,
  username,
  onCatalogChanged,
  onOpenItem,
}: {
  serverId: string
  serverName: string
  username: string
  onCatalogChanged: () => void
  onOpenItem: (id: string) => void
}) {
  const mountedRef = useRef(true)
  const serverIdRef = useRef(serverId)
  const pollTimerRef = useRef<number | null>(null)
  const scanRunningRef = useRef(false)
  const acceptedTicksRef = useRef(0)
  const stopBatchRef = useRef(false)
  const pickerDialogRef = useRef<HTMLDialogElement>(null)

  const shell = useRef<HTMLDivElement>(null)
  const latestOverview = useRef(0)
  const [tab, setTab] = useState<AdminTab>('overview')
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [permissionDenied, setPermissionDenied] = useState('')
  const [banner, setBanner] = useState<{ kind: 'error' | 'warn' | 'ok'; text: string } | null>(null)

  // Scan state (6.2)
  useEffect(() => {
    if (banner?.kind !== 'ok') return
    const timeout = window.setTimeout(() => setBanner(null), 4000)
    return () => window.clearTimeout(timeout)
  }, [banner])

  const [scanTask, setScanTask] = useState<ScheduledTask | undefined>(undefined)
  const [scanPhase, setScanPhase] = useState<ScanPhase>('idle')
  const [scanNotice, setScanNotice] = useState('')
  const [scanStarting, setScanStarting] = useState(false)
  const [singleScanStarting, setSingleScanStarting] = useState('')
  const singleScanRequest = useRef(0)

  // Config state (6.3)
  const [configMode, setConfigMode] = useState<'edit' | 'create'>('edit')
  const [selectedFolderId, setSelectedFolderId] = useState('')
  const [createName, setCreateName] = useState('')
  const [createType, setCreateType] = useState<CollectionType>('movies')
  const [createRealtime, setCreateRealtime] = useState(true)
  const [createPaths, setCreatePaths] = useState<string[]>([])
  const [createPathInput, setCreatePathInput] = useState('')
  const [deleting, setDeleting] = useState<LibraryFolder | null>(null)
  const [creating, setCreating] = useState(false)

  const [renameDraft, setRenameDraft] = useState('')
  const [confirmRename, setConfirmRename] = useState(false)
  const [renaming, setRenaming] = useState(false)

  const [pathInput, setPathInput] = useState('')
  const [addingPath, setAddingPath] = useState(false)
  const [pendingRemovePath, setPendingRemovePath] = useState<string | null>(null)
  const [removingPath, setRemovingPath] = useState(false)

  const [optionsDraft, setOptionsDraft] = useState<OptionsDraft | null>(null)
  const [savingOptions, setSavingOptions] = useState(false)

  // Directory picker dialog state
  const [pickerTarget, setPickerTarget] = useState<'create' | 'edit' | null>(null)
  const [pickerPath, setPickerPath] = useState<string | undefined>(undefined)
  const [pickerEntries, setPickerEntries] = useState<ServerDirEntry[]>([])
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerError, setPickerError] = useState('')

  // Batch metadata state (6.4)
  const [batchLibrary, setBatchLibrary] = useState('')
  const [batchKind, setBatchKind] = useState<'ALL' | 'Movie' | 'Series'>('ALL')
  const [batchItems, setBatchItems] = useState<Movie[]>([])
  const [batchLoading, setBatchLoading] = useState(false)
  const [batchSelected, setBatchSelected] = useState<Set<string>>(() => new Set())
  const [batchStatuses, setBatchStatuses] = useState<Record<string, BatchStatus>>({})
  const [batchErrors, setBatchErrors] = useState<Record<string, string>>({})
  const [batchMode, setBatchMode] = useState<'missing' | 'replace'>('missing')
  const [batchReplaceImages, setBatchReplaceImages] = useState(false)
  const [batchConfirming, setBatchConfirming] = useState(false)
  const [batchRunning, setBatchRunning] = useState(false)
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0 })
  const [batchSummary, setBatchSummary] = useState('')

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }, [])

  const clearSensitiveState = useCallback(() => {
    ++singleScanRequest.current
    setSingleScanStarting('')
    setOverview(null)
    setScanTask(undefined)
    setScanPhase('idle')
    setScanNotice('')
    setCreateName('')
    setCreatePaths([])
    setCreatePathInput('')
    setSelectedFolderId('')
    setRenameDraft('')
    setConfirmRename(false)
    setPathInput('')
    setPendingRemovePath(null)
    setDeleting(null)
    setOptionsDraft(null)
    setPickerTarget(null)
    setPickerPath(undefined)
    setPickerEntries([])
    setPickerError('')
    setBatchItems([])
    setBatchSelected(new Set())
    setBatchStatuses({})
    setBatchErrors({})
    setBatchConfirming(false)
    setBatchRunning(false)
    setBatchSummary('')
  }, [])

  const handlePermissionDenied = useCallback(
    (error: unknown) => {
      stopPolling()
      stopBatchRef.current = true
      clearSensitiveState()
      const detail = errMessage(error)
      setPermissionDenied(
        detail && /管理员|权限|登录已失效|403|401/i.test(detail)
          ? `权限已变更或不足：${detail}。已停止轮询并清空未保存表单。`
          : '当前账号缺少管理员权限或权限已被收回（HTTP 403）。已停止轮询并清空未保存表单。',
      )
      setBanner(null)
    },
    [clearSensitiveState, stopPolling],
  )

  const syncScanTaskFromList = useCallback((tasks: ScheduledTask[]) => {
    const found = findScanTask(tasks)
    setScanTask(found)
    if (!found) return undefined
    if (found.state === 'Running' || found.state === 'Cancelling') {
      scanRunningRef.current = true
      acceptedTicksRef.current = 0
      setScanPhase('running')
    } else if (found.lastStatus === 'Failed' || found.lastStatus === 'Aborted') {
      setScanPhase('failed')
    } else if (found.lastStatus === 'Completed') {
      setScanPhase('completed')
    } else {
      setScanPhase('idle')
    }
    return found
  }, [])

  const loadOverview = useCallback(
    async (silent = false, createdName?: string) => {
      const targetServer = serverIdRef.current
      const request = ++latestOverview.current
      if (!silent) setLoading(true)
      try {
        const data = await desktop.adminOverview()
        if (request !== latestOverview.current || data.status.serverId !== targetServer) return
        if (!mountedRef.current || serverIdRef.current !== targetServer) return
        setOverview(data)
        setPermissionDenied('')
        const found = findScanTask(data.tasks)
        setScanTask(found)
        if (found) {
          if (found.state === 'Running' || found.state === 'Cancelling') {
            scanRunningRef.current = true
            setScanPhase('running')
          } else if (!scanRunningRef.current && found.lastStatus === 'Failed') {
            setScanPhase('failed')
          } else if (!scanRunningRef.current && found.lastStatus === 'Completed') {
            setScanPhase('completed')
          } else if (!scanRunningRef.current) {
            setScanPhase('idle')
          }
        }
        setSelectedFolderId((prev) => {
          const created = data.folders.find(f => f.name === createdName)
          if (created) return created.id
          if (prev && data.folders.some((f) => f.id === prev)) return prev
          return data.folders[0]?.id ?? ''
        })
      } catch (error) {
        if (!mountedRef.current || serverIdRef.current !== targetServer) return
        if (isPermissionError(error)) {
          handlePermissionDenied(error)
        } else {
          if (request !== latestOverview.current) return
          setBanner({ kind: 'error', text: `加载媒体库概览失败：${errMessage(error)}` })
        }
      } finally {
        if (request === latestOverview.current && mountedRef.current && serverIdRef.current === targetServer) setLoading(false)
      }
    },
    [handlePermissionDenied],
  )

  const schedulePoll = useCallback(() => {
    stopPolling()
    const targetServer = serverIdRef.current
    pollTimerRef.current = window.setTimeout(async () => {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      try {
        const tasks = await desktop.adminTasks()
        if (!mountedRef.current || serverIdRef.current !== targetServer) return
        const found = findScanTask(tasks)
        setScanTask(found)

        if (found && (found.state === 'Running' || found.state === 'Cancelling')) {
          scanRunningRef.current = true
          acceptedTicksRef.current = 0
          setScanPhase('running')
          setScanNotice('')
          schedulePoll()
          return
        }

        if (scanRunningRef.current) {
          scanRunningRef.current = false
          acceptedTicksRef.current = 0
          stopPolling()
          const failed = found?.lastStatus === 'Failed' || found?.lastStatus === 'Aborted'
          setScanPhase(failed ? 'failed' : 'completed')
          setScanNotice(
            failed
              ? `全库扫描未完成${found?.lastError ? `：${found.lastError}` : '。'}`
              : '全库扫描已完成。',
          )
          await loadOverview(true)
          onCatalogChanged()
          return
        }

        // Handle accepted -> waiting for server task to enter Running
        acceptedTicksRef.current += 1
        if (acceptedTicksRef.current < 5) {
          schedulePoll()
        } else {
          acceptedTicksRef.current = 0
          stopPolling()
          syncScanTaskFromList(tasks)
          setScanNotice('已刷新任务状态。若服务器未启动扫描，请稍后再试。')
          await loadOverview(true)
        }
      } catch (error) {
        if (!mountedRef.current || serverIdRef.current !== targetServer) return
        if (isPermissionError(error)) {
          handlePermissionDenied(error)
          return
        }
        stopPolling()
        setBanner({ kind: 'warn', text: `轮询任务状态失败：${errMessage(error)}` })
      }
    }, 1800)
  }, [handlePermissionDenied, loadOverview, onCatalogChanged, stopPolling, syncScanTaskFromList])

  // Reset all state on serverId change and unmount cleanup
  useEffect(() => {
    mountedRef.current = true
    serverIdRef.current = serverId
    stopPolling()
    stopBatchRef.current = true
    scanRunningRef.current = false
    acceptedTicksRef.current = 0
    clearSensitiveState()
    setPermissionDenied('')
    setBanner(null)
    setTab('overview')
    setConfigMode('edit')
    setBatchLibrary('')
    setBatchKind('ALL')
    setLoading(true)

    void loadOverview(false)

    return () => {
      mountedRef.current = false
      stopPolling()
      stopBatchRef.current = true
    }
  }, [serverId, clearSensitiveState, loadOverview, stopPolling])

  useEffect(() => {
    shell.current?.scrollTo({ top: 0 })
  }, [tab, selectedFolderId, configMode])

  // Start polling if loaded overview already has a Running/Cancelling scan task
  useEffect(() => {
    if (permissionDenied) {
      stopPolling()
      return
    }
    if (
      scanTask &&
      (scanTask.state === 'Running' || scanTask.state === 'Cancelling') &&
      pollTimerRef.current === null
    ) {
      scanRunningRef.current = true
      schedulePoll()
    }
  }, [permissionDenied, scanTask, schedulePoll, stopPolling])

  // Dialog open/close sync for server directory picker
  useEffect(() => {
    const node = pickerDialogRef.current
    if (pickerTarget && node && !node.open) node.showModal()
    if (!pickerTarget && node?.open) node.close()
    return () => {
      if (node?.open) node.close()
    }
  }, [pickerTarget])

  const selectedFolder = useMemo(
    () => overview?.folders.find((folder) => folder.id === selectedFolderId) ?? null,
    [overview, selectedFolderId],
  )

  const baselineOptions = useMemo(
    () => (selectedFolder ? buildOptionsDraft(selectedFolder, overview) : null),
    [selectedFolder, overview],
  )

  const selectedOptionsKey = useMemo(() => {
    if (!selectedFolder) return ''
    return JSON.stringify({
      id: selectedFolder.id,
      name: selectedFolder.name,
      rt: selectedFolder.enableRealtimeMonitor,
      ch: selectedFolder.enableChapterImageExtraction,
      mf: selectedFolder.metadataFetchers,
      md: selectedFolder.disabledMetadataFetchers,
      imf: selectedFolder.imageFetchers,
      imd: selectedFolder.disabledImageFetchers,
    })
  }, [selectedFolder])

  // Keep rename/path/options draft aligned when selected library or its saved options change
  useEffect(() => {
    if (!selectedFolder) {
      setRenameDraft('')
      setConfirmRename(false)
      setPendingRemovePath(null)
      setOptionsDraft(null)
      return
    }
    setPathInput('')
    setRenameDraft(selectedFolder.name)
    setConfirmRename(false)
    setPendingRemovePath(null)
    setOptionsDraft(buildOptionsDraft(selectedFolder, overview))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOptionsKey])

  const optionDiffs = useMemo(() => {
    if (!optionsDraft || !baselineOptions) return []
    const diffs: string[] = []
    if (optionsDraft.enableRealtimeMonitor !== baselineOptions.enableRealtimeMonitor) {
      diffs.push(
        `实时监控文件变化：${baselineOptions.enableRealtimeMonitor ? '开启' : '关闭'} → ${
          optionsDraft.enableRealtimeMonitor ? '开启' : '关闭'
        }`,
      )
    }
    if (optionsDraft.enableChapterImageExtraction !== baselineOptions.enableChapterImageExtraction) {
      diffs.push(
        `生成章节缩略图：${baselineOptions.enableChapterImageExtraction ? '开启' : '关闭'} → ${
          optionsDraft.enableChapterImageExtraction ? '开启' : '关闭'
        }`,
      )
    }
    if (!arrayEqual(optionsDraft.metadataOrder, baselineOptions.metadataOrder)) {
      diffs.push('元数据刮削器顺序已调整')
    }
    if (!sameSet(optionsDraft.metadataDisabled, baselineOptions.metadataDisabled)) {
      const added = optionsDraft.metadataDisabled.filter(
        (x) => !baselineOptions.metadataDisabled.includes(x),
      )
      const removed = baselineOptions.metadataDisabled.filter(
        (x) => !optionsDraft.metadataDisabled.includes(x),
      )
      if (added.length) diffs.push(`禁用元数据刮削器：${added.join('、')}`)
      if (removed.length) diffs.push(`启用元数据刮削器：${removed.join('、')}`)
    }
    if (!arrayEqual(optionsDraft.imageOrder, baselineOptions.imageOrder)) {
      diffs.push('图片刮削器顺序已调整')
    }
    if (!sameSet(optionsDraft.imageDisabled, baselineOptions.imageDisabled)) {
      const added = optionsDraft.imageDisabled.filter(
        (x) => !baselineOptions.imageDisabled.includes(x),
      )
      const removed = baselineOptions.imageDisabled.filter(
        (x) => !optionsDraft.imageDisabled.includes(x),
      )
      if (added.length) diffs.push(`禁用图片刮削器：${added.join('、')}`)
      if (removed.length) diffs.push(`启用图片刮削器：${removed.join('、')}`)
    }
    return diffs
  }, [optionsDraft, baselineOptions])

  async function handleStartScan() {
    if (scanStarting || permissionDenied) return
    setScanStarting(true)
    setBanner(null)
    setScanNotice('')
    const targetServer = serverIdRef.current
    try {
      const res = await desktop.adminRefreshLibrary(serverId)
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (res.alreadyRunning) {
        setScanPhase('running')
        setScanNotice('扫描任务已在运行中，已自动接管进度跟踪。')
        schedulePoll()
      } else if (res.accepted) {
        acceptedTicksRef.current = 0
        setScanPhase('accepted')
        setScanNotice('全库扫描请求已受理，正在等待服务器开始执行…')
        schedulePoll()
      } else {
        setScanNotice('服务器未启动扫描任务，请稍后重试。')
      }
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `启动全库扫描失败：${errMessage(error)}` })
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setScanStarting(false)
    }
  }

  async function handleSingleScan(folder: LibraryFolder) {
    if (singleScanStarting || scanStarting || permissionDenied) return
    const targetServer = serverIdRef.current
    const request = ++singleScanRequest.current
    const active = () => mountedRef.current && serverIdRef.current === targetServer && singleScanRequest.current === request
    setSingleScanStarting(folder.id)
    setBanner(null)
    try {
      const result = await desktop.adminRefreshSingleLibrary({ serverId, id: folder.id, name: folder.name })
      if (!active()) return
      if (result.alreadyRunning) {
        setBanner({ kind: 'warn', text: `「${folder.name}」已有扫描任务，请等待服务器处理。` })
      } else if (result.accepted) {
        setBanner({ kind: 'ok', text: `「${folder.name}」单库扫描请求已受理，仅刷新此媒体库；扫描由服务器执行。` })
        onCatalogChanged()
      } else {
        setBanner({ kind: 'warn', text: `「${folder.name}」单库扫描未启动，请稍后重试。` })
      }
      await loadOverview(true)
    } catch (error) {
      if (!active()) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `「${folder.name}」单库扫描失败：${errMessage(error)}` })
    } finally {
      if (active()) setSingleScanStarting('')
    }
  }

  function singleScanButton(folder: LibraryFolder) {
    const pending = singleScanStarting === folder.id
    return (
      <button className="admin-btn sm" aria-label={`扫描媒体库 ${folder.name}`}
        title={folder.itemId ? '仅扫描此媒体库，不强制覆盖现有元数据或图片' : '服务器尚未提供此媒体库的项目 ID'}
        disabled={!!singleScanStarting || scanStarting || isScanBusy || !folder.itemId || !!permissionDenied}
        onClick={() => void handleSingleScan(folder)}>
        {pending ? <LoaderCircle className="admin-spin" /> : <RotateCw />}
        {pending ? '正在请求…' : '扫描此库'}
      </button>
    )
  }

  async function browseServerDir(path?: string) {
    const targetServer = serverIdRef.current
    setPickerLoading(true)
    setPickerError('')
    try {
      const entries = await desktop.adminListDirs({ serverId, path })
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      setPickerPath(path)
      setPickerEntries(entries)
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) {
        setPickerTarget(null)
        handlePermissionDenied(error)
      } else {
        setPickerError(errMessage(error))
      }
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setPickerLoading(false)
    }
  }

  function openPicker(target: 'create' | 'edit') {
    setPickerTarget(target)
    setPickerPath(undefined)
    setPickerEntries([])
    setPickerError('')
    void browseServerDir(undefined)
  }

  async function handlePickCurrentDir() {
    if (!pickerPath || !pickerTarget) return
    const chosen = pickerPath
    const target = pickerTarget
    setPickerTarget(null)
    if (target === 'create') {
      setCreatePaths((prev) => (prev.includes(chosen) ? prev : [...prev, chosen]))
      return
    }
    await handleAddPath(chosen)
  }

  async function handleAddPath(pathToAdd: string) {
    const clean = pathToAdd.trim()
    if (!clean || !selectedFolder || addingPath) return
    if (selectedFolder.locations.includes(clean)) {
      setBanner({ kind: 'warn', text: '此目录已添加到当前媒体库。' })
      return
    }
    const targetServer = serverIdRef.current
    setAddingPath(true)
    setBanner(null)
    try {
      await desktop.adminAddLibraryPath({
        serverId,
        id: selectedFolder.id,
        name: selectedFolder.name,
        path: clean,
      })
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      setPathInput('')
      setBanner({ kind: 'ok', text: `已添加服务器目录「${clean}」到「${selectedFolder.name}」。` })
      await loadOverview(true)
      onCatalogChanged()
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `添加目录失败：${errMessage(error)}` })
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setAddingPath(false)
    }
  }

  async function handleRemovePath(pathToRemove: string) {
    if (!selectedFolder || removingPath) return
    const targetServer = serverIdRef.current
    setRemovingPath(true)
    setBanner(null)
    try {
      await desktop.adminRemoveLibraryPath({
        serverId,
        id: selectedFolder.id,
        name: selectedFolder.name,
        path: pathToRemove,
      })
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      setPendingRemovePath(null)
      setBanner({
        kind: 'ok',
        text: `已从「${selectedFolder.name}」移除路径「${pathToRemove}」（未删除服务器物理文件）。`,
      })
      await loadOverview(true)
      onCatalogChanged()
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `移除路径失败：${errMessage(error)}` })
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setRemovingPath(false)
    }
  }

  async function handleRename() {
    if (!selectedFolder || renaming) return
    const next = renameDraft.trim()
    if (!next || next === selectedFolder.name) return
    if (overview?.folders.some(f => f.id !== selectedFolder.id && f.name === next)) {
      setBanner({ kind: 'warn', text: '此服务器已存在同名媒体库，请更换名称。' })
      return
    }
    const oldName = selectedFolder.name
    const targetServer = serverIdRef.current
    setRenaming(true)
    setBanner(null)
    try {
      await desktop.adminRenameLibrary({ serverId, id: selectedFolder.id, name: oldName, newName: next })
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      setConfirmRename(false)
      setBanner({ kind: 'ok', text: `已将媒体库「${oldName}」重命名为「${next}」。` })
      await loadOverview(true)
      onCatalogChanged()
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `重命名失败：${errMessage(error)}` })
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setRenaming(false)
    }
  }

  async function deleteFolder(folder: LibraryFolder) {
    try {
      await desktop.adminDeleteLibrary({ serverId, id: folder.id, name: folder.name })
    } catch (error) {
      if (isPermissionError(error)) handlePermissionDenied(error)
      throw error
    }
    if (!mountedRef.current) return
    setDeleting(null)
    setOverview(old => old && { ...old, folders: old.folders.filter(f => f.id !== folder.id) })
    setBatchLibrary('')
    clearBatch()
    setBanner({ kind: 'ok', text: `已删除「${folder.name}」的媒体库配置，原始文件已保留。` })
    await loadOverview(true)
    onCatalogChanged()
  }

  function clearBatch() {
    setBatchItems([])
    setBatchSelected(new Set())
    setBatchErrors({})
    setBatchStatuses({})
    setBatchSummary('')
    setBatchConfirming(false)
  }

  async function handleCreateLibrary() {
    const cleanName = createName.trim()
    if (!cleanName || creating) return
    if (overview?.folders.some(f => f.name === cleanName)) {
      setBanner({ kind: 'warn', text: '此服务器已存在同名媒体库，请更换名称。' })
      return
    }
    const targetServer = serverIdRef.current
    setCreating(true)
    setBanner(null)
    try {
      await desktop.adminCreateLibrary({
        serverId,
        name: cleanName,
        collectionType: createType,
        paths: dedupe([...createPaths, createPathInput.trim()]),
        enableRealtimeMonitor: createRealtime,
      })
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      setCreateName('')
      setCreatePaths([])
      setCreatePathInput('')
      setCreateRealtime(true)
      setConfigMode('edit')
      setBanner({ kind: 'ok', text: `已创建媒体库「${cleanName}」。` })
      await loadOverview(true, cleanName)
      onCatalogChanged()
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `新建媒体库失败：${errMessage(error)}` })
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setCreating(false)
    }
  }

  async function handleSaveOptions() {
    if (!selectedFolder || !optionsDraft || !optionDiffs.length || savingOptions) return
    const targetServer = serverIdRef.current
    setSavingOptions(true)
    setBanner(null)
    try {
      await desktop.adminUpdateLibraryOptions({
        serverId,
        id: selectedFolder.id,
        enableRealtimeMonitor: optionsDraft.enableRealtimeMonitor,
        enableChapterImageExtraction: optionsDraft.enableChapterImageExtraction,
        metadataFetchers: optionsDraft.metadataOrder.length
          ? optionsDraft.metadataOrder
          : undefined,
        disabledMetadataFetchers: optionsDraft.metadataOrder.length
          ? optionsDraft.metadataDisabled
          : undefined,
        imageFetchers: optionsDraft.imageOrder.length ? optionsDraft.imageOrder : undefined,
        disabledImageFetchers: optionsDraft.imageOrder.length
          ? optionsDraft.imageDisabled
          : undefined,
      })
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      setBanner({ kind: 'ok', text: `已保存「${selectedFolder.name}」的媒体库配置。` })
      await loadOverview(true)
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `保存配置失败：${errMessage(error)}` })
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setSavingOptions(false)
    }
  }

  async function loadBatchItems() {
    if (batchLoading || batchRunning) return
    const targetServer = serverIdRef.current
    clearBatch()
    setBatchLoading(true)
    setBatchConfirming(false)
    setBatchSummary('')
    setBanner(null)
    try {
      const catalog = await desktop.browse({
        library: batchLibrary,
        search: '',
        offset: 0,
        mode: 'library',
        kind: batchKind === 'ALL' ? undefined : batchKind,
      })
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      setBatchItems(catalog.items)
      setBatchSelected(new Set())
      const nextStatus: Record<string, BatchStatus> = {}
      for (const item of catalog.items) nextStatus[item.id] = 'pending'
      setBatchStatuses(nextStatus)
      setBatchErrors({})
    } catch (error) {
      if (!mountedRef.current || serverIdRef.current !== targetServer) return
      if (isPermissionError(error)) handlePermissionDenied(error)
      else setBanner({ kind: 'error', text: `加载条目失败：${errMessage(error)}` })
    } finally {
      if (mountedRef.current && serverIdRef.current === targetServer) setBatchLoading(false)
    }
  }

  async function executeBatch(ids: string[]) {
    if (!ids.length || batchRunning) return
    const targetServer = serverIdRef.current
    stopBatchRef.current = false
    setBatchConfirming(false)
    setBatchRunning(true)
    setBatchSummary('')
    setBatchProgress({ done: 0, total: ids.length })

    let okCount = 0
    let failCount = 0
    let stopped = false

    setBatchStatuses((prev) => {
      const next = { ...prev }
      for (const id of ids) next[id] = 'pending'
      return next
    })
    setBatchErrors((prev) => {
      const next = { ...prev }
      for (const id of ids) delete next[id]
      return next
    })

    for (let i = 0; i < ids.length; i += 1) {
      if (!mountedRef.current || serverIdRef.current !== targetServer || stopBatchRef.current) {
        stopped = true
        break
      }
      const id = ids[i]
      setBatchStatuses((prev) => ({ ...prev, [id]: 'running' }))
      try {
        await desktop.refreshItem({
          serverId,
          id,
          mode: batchMode,
          replaceImages: batchReplaceImages,
        })
        if (!mountedRef.current || serverIdRef.current !== targetServer) return
        okCount += 1
        setBatchStatuses((prev) => ({ ...prev, [id]: 'ok' }))
      } catch (error) {
        if (!mountedRef.current || serverIdRef.current !== targetServer) return
        if (isPermissionError(error)) {
          handlePermissionDenied(error)
          return
        }
        failCount += 1
        setBatchStatuses((prev) => ({ ...prev, [id]: 'error' }))
        setBatchErrors((prev) => ({ ...prev, [id]: errMessage(error) }))
      }
      setBatchProgress({ done: i + 1, total: ids.length })
    }

    if (!mountedRef.current || serverIdRef.current !== targetServer) return
    setBatchRunning(false)
    setBatchSummary(
      `${stopped ? '已停止后续请求：' : '批量刷新完成：'}成功 ${okCount} 项，失败 ${failCount} 项${
        stopped ? `（剩余 ${ids.length - okCount - failCount} 项未执行）` : ''
      }。`,
    )
    if (okCount > 0) onCatalogChanged()
  }

  const displayServerName = overview?.status.serverName || serverName
  const displayUsername = overview?.status.username || username
  const displayVersion = overview?.status.version
  const isScanBusy =
    scanPhase === 'accepted' ||
    scanPhase === 'running' ||
    scanTask?.state === 'Running' ||
    scanTask?.state === 'Cancelling'
  const scanPct =
    typeof scanTask?.progress === 'number'
      ? Math.max(0, Math.min(100, Math.round(scanTask.progress)))
      : undefined
  const failedBatchIds = useMemo(
    () => batchItems.filter((item) => batchStatuses[item.id] === 'error').map((item) => item.id),
    [batchItems, batchStatuses],
  )
  const batchModeLabel = batchMode === 'missing' ? '补全缺失' : '替换全部元数据'

  return (
    <div className="admin-shell" ref={shell}>
      <div className="admin-inner">
        <div className="admin-header">
          <div className="admin-identity">
            <div className="admin-identity-icon">
              <ShieldCheck />
            </div>
            <div className="admin-identity-text">
              <div className="admin-identity-title">
                {displayServerName}
              </div>
              <div className="admin-identity-sub">
                <span>{displayUsername} · 管理员</span>
                {displayVersion && <span>Emby {displayVersion}</span>}
                {overview?.status.operatingSystem && <span>{overview.status.operatingSystem}</span>}
              </div>
            </div>
          </div>
          <div className="admin-header-actions">
            <button
              className="admin-btn"
              disabled={loading}
              onClick={() => void loadOverview(false)}
            >
              <RefreshCw className={loading ? 'admin-spin' : ''} />
              刷新状态
            </button>
          </div>
        </div>

        {permissionDenied ? (
          <div className="admin-banner error" role="alert">
            <div className="admin-banner-body">
              <ShieldAlert />
              <div>
                <strong>无管理员权限</strong>
                <div>{permissionDenied}</div>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="admin-tabs" role="tablist" aria-label="媒体库管理分区">
              <button
                role="tab"
                aria-selected={tab === 'overview'}
                onClick={() => setTab('overview')}
              >
                <Database />
                概览与扫描
              </button>
              <button
                role="tab"
                aria-selected={tab === 'config'}
                onClick={() => setTab('config')}
              >
                <SlidersHorizontal />
                媒体库配置
              </button>
              <button
                role="tab"
                aria-selected={tab === 'batch'}
                onClick={() => setTab('batch')}
              >
                <Sparkles />
                批量元数据
              </button>
            </div>

            {banner && (
              <div className={'admin-banner ' + banner.kind} role="status">
                <div className="admin-banner-body">
                  {banner.kind === 'error' ? (
                    <AlertTriangle />
                  ) : banner.kind === 'warn' ? (
                    <AlertTriangle />
                  ) : (
                    <CheckCircle2 />
                  )}
                  <span>{banner.text}</span>
                </div>
                <button
                  className="admin-btn ghost icon"
                  aria-label="关闭提示"
                  onClick={() => setBanner(null)}
                >
                  <X />
                </button>
              </div>
            )}

            {deleting && (
              <RemovalDialog title={`删除媒体库「${deleting.name}」？`} action="确认删除媒体库"
                close={() => setDeleting(null)} remove={() => deleteFolder(deleting)}>
                <p>将从 {displayServerName} 删除这个库的配置。所有用户都将失去此库的入口，磁盘上的媒体文件会保留。</p>
                {deleting.locations.map(path => <code key={path}>{path}</code>)}
              </RemovalDialog>
            )}
            {tab === 'overview' && (
              <>
                {loading && !overview ? (
                  <div className="admin-card">
                    <div className="admin-empty">
                      <LoaderCircle className="admin-spin" />
                      <span>正在加载服务器媒体库信息…</span>
                    </div>
                  </div>
                ) : !overview ? (
                  <div className="admin-card">
                    <div className="admin-empty">
                      <AlertTriangle />
                      <span>未能获取媒体库概览信息。</span>
                      <button className="admin-btn" onClick={() => void loadOverview(false)}>
                        重试
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="admin-kpis">
                      <div className="admin-kpi">
                        <div className="admin-kpi-head">
                          <span>电影</span>
                          <Film />
                        </div>
                        <strong>{overview.counts ? overview.counts.movies : '—'}</strong>
                      </div>
                      <div className="admin-kpi">
                        <div className="admin-kpi-head">
                          <span>剧集</span>
                          <Tv />
                        </div>
                        <strong>{overview.counts ? overview.counts.series : '—'}</strong>
                      </div>
                      <div className="admin-kpi">
                        <div className="admin-kpi-head">
                          <span>分集</span>
                          <Clapperboard />
                        </div>
                        <strong>{overview.counts ? overview.counts.episodes : '—'}</strong>
                      </div>
                      <div className="admin-kpi">
                        <div className="admin-kpi-head">
                          <span>媒体库</span>
                          <Layers />
                        </div>
                        <strong>{overview.folders.length}</strong>
                      </div>
                    </div>

                    <div className="admin-card">
                      <div className="admin-card-head">
                        <div>
                          <h2>媒体扫描</h2>
                          <p>
                            {!scanTask?.lastEnd && '检查新文件和已更改的媒体'}
                            {scanTask?.lastEnd ? `上次扫描结束于 ${formatTime(scanTask.lastEnd)}` : ''}
                          </p>
                        </div>
                        <button
                          className="admin-btn primary"
                          disabled={scanStarting || isScanBusy || !!singleScanStarting}
                          onClick={() => void handleStartScan()}
                        >
                          {scanStarting || isScanBusy ? (
                            <LoaderCircle className="admin-spin" />
                          ) : (
                            <RotateCw />
                          )}
                          {isScanBusy ? '扫描进行中…' : '全库扫描'}
                        </button>
                      </div>

                      <div className="admin-task">
                        <div className="admin-task-top">
                          <div className="admin-task-status">
                            {scanPhase === 'accepted' ? (
                              <span className="admin-badge warn">已受理</span>
                            ) : scanPhase === 'running' ||
                              scanTask?.state === 'Running' ||
                              scanTask?.state === 'Cancelling' ? (
                              <span className="admin-badge running">
                                运行中 {scanPct !== undefined ? `${scanPct}%` : ''}
                              </span>
                            ) : scanPhase === 'failed' ? (
                              <span className="admin-badge error">失败</span>
                            ) : scanPhase === 'completed' ? (
                              <span className="admin-badge ok">已完成</span>
                            ) : (
                              <span className="admin-badge muted">空闲</span>
                            )}
                            <span>
                              {scanNotice ||
                                (scanPhase === 'running'
                                  ? '服务器正在扫描媒体文件并更新索引…'
                                  : scanPhase === 'failed' && scanTask?.lastError
                                    ? scanTask.lastError
                                    : scanPhase === 'completed'
                                      ? '最近一次扫描任务已完成。'
                                      : '当前没有正在执行的扫描任务。')}
                            </span>
                          </div>
                        </div>
                        {isScanBusy && (
                          <div
                            className={
                              'admin-progress' + (scanPct === undefined ? ' indeterminate' : '')
                            }
                          >
                            <div
                              style={scanPct !== undefined ? { width: `${scanPct}%` } : undefined}
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="admin-card">
                      <div className="admin-card-head">
                        <div>
                          <h2>服务器媒体库</h2>
                        </div>
                        <button
                          className="admin-btn"
                          onClick={() => {
                            setConfigMode('create')
                            setTab('config')
                          }}
                        >
                          <Plus />
                          新建媒体库
                        </button>
                      </div>

                      {overview.folders.length === 0 ? (
                        <div className="admin-empty">
                          <FolderOpen />
                          <span>暂无媒体库</span>
                        </div>
                      ) : (
                        <div className="admin-folder-grid">
                          {overview.folders.map((folder) => (
                            <article className="admin-folder" key={folder.id}>
                              <div className="admin-folder-head">
                                <span className="admin-folder-symbol">
                                  {folder.collectionType === 'movies' ? <Film /> : folder.collectionType === 'tvshows' ? <Tv /> : <Folder />}
                                </span>
                                <div className="admin-folder-title">
                                  <strong title={folder.name}>{folder.name}</strong>
                                  <div className="admin-folder-meta">
                                    <span className="admin-badge muted">
                                      {collectionLabel(folder.collectionType)}
                                    </span>
                                    <span
                                      className={
                                        'admin-badge ' +
                                        (folder.enableRealtimeMonitor ? 'ok' : 'muted')
                                      }
                                    >
                                      {folder.enableRealtimeMonitor
                                        ? '实时监控'
                                        : '未开启实时监控'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {folder.locations.length > 0 ? (
                                <ul className="admin-folder-paths">
                                  {folder.locations.map((loc) => (
                                    <li key={loc} title={loc}>
                                      {loc}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="admin-muted">尚未绑定服务器目录</p>
                              )}

                              <div className="admin-folder-foot">
                                <small className="admin-muted">
                                  {folder.locations.length} 个目录
                                </small>
                                {singleScanButton(folder)}
                                <button
                                  className="admin-btn sm"
                                  onClick={() => {
                                    setSelectedFolderId(folder.id)
                                    setConfigMode('edit')
                                    setTab('config')
                                  }}
                                >
                                  <SlidersHorizontal />
                                  配置
                                </button>
                                <button className="admin-btn ghost icon danger-text" aria-label={'删除媒体库 ' + folder.name}
                                  title="删除媒体库" disabled={batchRunning || batchLoading} onClick={() => setDeleting(folder)}><Trash2 /></button>
                              </div>
                            </article>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {tab === 'config' && (
              <div className="admin-config-grid">
                <div className="admin-card">
                  <div className="admin-card-head">
                    <h3>媒体库列表</h3>
                  </div>
                  <div className="admin-sidebar-list">
                    <button
                      className="admin-btn primary"
                      onClick={() => setConfigMode('create')}
                    >
                      <FolderPlus />
                      新建媒体库
                    </button>
                    <hr className="admin-divider" />
                    {(overview?.folders ?? []).length === 0 ? (
                      <p className="admin-muted">暂无媒体库</p>
                    ) : (
                      (overview?.folders ?? []).map((folder) => (
                        <button
                          key={folder.id}
                          className="admin-sidebar-item"
                          aria-current={configMode === 'edit' && selectedFolderId === folder.id}
                          onClick={() => {
                            setSelectedFolderId(folder.id)
                            setConfigMode('edit')
                          }}
                        >
                          <span className="truncate">{folder.name}</span>
                          <small>{collectionLabel(folder.collectionType)}</small>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                {configMode === 'create' ? (
                  <div className="admin-card">
                    <div className="admin-card-head">
                      <div>
                        <h2>新建媒体库</h2>
                        <p>将在服务器「{displayServerName}」上创建虚拟媒体库。</p>
                      </div>
                    </div>

                    <div className="admin-two-col">
                      <div className="admin-field">
                        <label htmlFor="admin-create-name">媒体库名称</label>
                        <input
                          id="admin-create-name"
                          className="admin-input"
                          placeholder="例如：华语电影"
                          maxLength={120}
                          value={createName}
                          onChange={(e) => setCreateName(e.target.value)}
                        />
                      </div>
                      <AdminChoice<CollectionType> label="内容类型" value={createType} change={setCreateType}
                        options={COLLECTION_TYPES.map(t => ({ value: t.value, content: t.label }))} />
                    </div>

                    <div className="admin-toggle-row">
                      <div>
                        <strong>实时监控文件变化</strong>
                        <small>服务器目录新增或修改媒体文件时自动触发更新。</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={createRealtime}
                        className="admin-switch"
                        onClick={() => setCreateRealtime((v) => !v)}
                      >
                        <i />
                      </button>
                    </div>

                    <hr className="admin-divider" />

                    <div className="admin-field">
                      <div className="admin-field-label">
                        服务器目录
                      </div>
                      <div className="admin-inline-row">
                        <input
                          className="admin-input admin-input-mono"
                          placeholder="输入服务器端路径，例如 /media/movies"
                          value={createPathInput}
                          onChange={(e) => setCreatePathInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={!createPathInput.trim()}
                          onClick={() => {
                            const val = createPathInput.trim()
                            if (!val) return
                            setCreatePaths((prev) => (prev.includes(val) ? prev : [...prev, val]))
                            setCreatePathInput('')
                          }}
                        >
                          <Plus />
                          添加
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          onClick={() => openPicker('create')}
                        >
                          <Server />
                          浏览服务器目录
                        </button>
                      </div>
                    </div>

                    {createPaths.length > 0 && (
                      <div className="admin-list">
                        {createPaths.map((p) => (
                          <div className="admin-list-row" key={p}>
                            <div className="admin-list-row-main">
                              <Folder />
                              <code title={p}>{p}</code>
                            </div>
                            <button
                              type="button"
                              className="admin-btn sm danger-text"
                              onClick={() => setCreatePaths((prev) => prev.filter((x) => x !== p))}
                            >
                              移除
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="admin-actions">
                      <button
                        type="button"
                        className="admin-btn primary"
                        disabled={!createName.trim() || creating}
                        onClick={() => void handleCreateLibrary()}
                      >
                        {creating ? <LoaderCircle className="admin-spin" /> : <Plus />}
                        创建媒体库
                      </button>
                      {overview?.folders.length ? (
                        <button
                          type="button"
                          className="admin-btn"
                          onClick={() => setConfigMode('edit')}
                        >
                          取消
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : !selectedFolder ? (
                  <div className="admin-card">
                    <div className="admin-empty">
                      <FolderOpen />
                      <span>请从左侧选择一个媒体库进行配置，或点击“新建媒体库”。</span>
                    </div>
                  </div>
                ) : (
                  <div className="admin-grid" key={selectedFolder.id} style={{ display: 'grid', gap: 16 }}>
                    {/* Rename */}
                    <div className="admin-card">
                      <div className="admin-card-head">
                        <div>
                          <h2>{selectedFolder.name}</h2>
                          <p>
                            类型：{collectionLabel(selectedFolder.collectionType)} · ID：
                            {selectedFolder.id}
                          </p>
                        </div>
                        {singleScanButton(selectedFolder)}
                        <button className="admin-btn danger-text" onClick={() => setDeleting(selectedFolder)}
                          disabled={renaming || addingPath || removingPath || savingOptions || batchRunning || batchLoading}>
                          <Trash2 />删除媒体库
                        </button>
                      </div>

                      <div className="admin-field">
                        <label htmlFor="admin-rename-input">重命名媒体库</label>
                        <div className="admin-inline-row">
                          <input
                            id="admin-rename-input"
                            className="admin-input"
                            maxLength={120}
                            value={renameDraft}
                            onChange={(e) => {
                              setRenameDraft(e.target.value)
                              setConfirmRename(false)
                            }}
                          />
                          <button
                            type="button"
                            className="admin-btn"
                            disabled={
                              !renameDraft.trim() ||
                              renameDraft.trim() === selectedFolder.name ||
                              renaming
                            }
                            onClick={() => setConfirmRename(true)}
                          >
                            重命名
                          </button>
                        </div>
                      </div>

                      {confirmRename && (
                        <div className="admin-confirm-box" role="alertdialog">
                          <span>
                            确认将「<strong>{selectedFolder.name}</strong>」重命名为「
                            <strong>{renameDraft.trim()}</strong>」？
                          </span>
                          <div className="admin-actions">
                            <button
                              type="button"
                              className="admin-btn sm"
                              disabled={renaming}
                              onClick={() => setConfirmRename(false)}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              className="admin-btn sm primary"
                              disabled={renaming}
                              onClick={() => void handleRename()}
                            >
                              {renaming ? <LoaderCircle className="admin-spin" /> : null}
                              确认重命名
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Server paths */}
                    <div className="admin-card">
                      <div className="admin-card-head">
                        <div>
                          <h3>服务器目录</h3>
                          <p>使用服务器上的路径。移除目录会保留原始文件。</p>
                        </div>
                        <button
                          type="button"
                          className="admin-btn sm"
                          onClick={() => openPicker('edit')}
                        >
                          <Server />
                          浏览服务器目录
                        </button>
                      </div>

                      <div className="admin-inline-row">
                        <input
                          className="admin-input admin-input-mono"
                          placeholder="手动输入服务器端目录路径"
                          value={pathInput}
                          onChange={(e) => setPathInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="admin-btn"
                          disabled={!pathInput.trim() || addingPath}
                          onClick={() => void handleAddPath(pathInput)}
                        >
                          {addingPath ? <LoaderCircle className="admin-spin" /> : <Plus />}
                          添加路径
                        </button>
                      </div>

                      {selectedFolder.locations.length === 0 ? (
                        <p className="admin-muted">当前媒体库尚未绑定任何服务器目录。</p>
                      ) : (
                        <div className="admin-list">
                          {selectedFolder.locations.map((loc) => (
                            <div key={loc} style={{ display: 'grid', gap: 8 }}>
                              <div className="admin-list-row">
                                <div className="admin-list-row-main">
                                  <Folder />
                                  <code title={loc}>{loc}</code>
                                </div>
                                <button
                                  type="button"
                                  className="admin-btn sm danger-text"
                                  disabled={removingPath}
                                  onClick={() =>
                                    setPendingRemovePath((prev) => (prev === loc ? null : loc))
                                  }
                                >
                                  <Trash2 />
                                  移除
                                </button>
                              </div>

                              {pendingRemovePath === loc && (
                                <div className="admin-danger-box" role="alertdialog">
                                  <div>
                                    <strong>确认移除此媒体库路径？</strong>
                                    <div>
                                      服务器：{displayServerName} · 媒体库：{selectedFolder.name}
                                    </div>
                                    <div>仅从媒体库移除路径，不会删除服务器物理文件。</div>
                                  </div>
                                  <code>{loc}</code>
                                  <div className="admin-actions">
                                    <button
                                      type="button"
                                      className="admin-btn sm"
                                      disabled={removingPath}
                                      onClick={() => setPendingRemovePath(null)}
                                    >
                                      取消
                                    </button>
                                    <button
                                      type="button"
                                      className="admin-btn sm danger"
                                      disabled={removingPath}
                                      onClick={() => void handleRemovePath(loc)}
                                    >
                                      {removingPath ? (
                                        <LoaderCircle className="admin-spin" />
                                      ) : null}
                                      确认仅移除路径
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Options */}
                    {optionsDraft && (
                      <div className="admin-card">
                        <div className="admin-card-head">
                          <div>
                            <h3>媒体库选项与刮削器</h3>
                            <p>修改后将在下方显示变更摘要，确认后保存。</p>
                          </div>
                        </div>

                        <div>
                          <div className="admin-toggle-row">
                            <div>
                              <strong>实时监控文件变化</strong>
                              <small>监控服务器目录变动并自动增量更新。</small>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={optionsDraft.enableRealtimeMonitor}
                              className="admin-switch"
                              onClick={() =>
                                setOptionsDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        enableRealtimeMonitor: !prev.enableRealtimeMonitor,
                                      }
                                    : prev,
                                )
                              }
                            >
                              <i />
                            </button>
                          </div>

                          <div className="admin-toggle-row">
                            <div>
                              <strong>生成章节缩略图</strong>
                              <small>在扫描或计划任务时提取章节预览图。</small>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={optionsDraft.enableChapterImageExtraction}
                              className="admin-switch"
                              onClick={() =>
                                setOptionsDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        enableChapterImageExtraction:
                                          !prev.enableChapterImageExtraction,
                                      }
                                    : prev,
                                )
                              }
                            >
                              <i />
                            </button>
                          </div>
                        </div>

                        {(optionsDraft.metadataOrder.length > 0 ||
                          optionsDraft.imageOrder.length > 0) && (
                          <>
                            <hr className="admin-divider" />
                            <div className="admin-fetchers-grid">
                              {optionsDraft.metadataOrder.length > 0 && (
                                <div className="admin-fetcher-group">
                                  <h3>元数据刮削器</h3>
                                  <div className="admin-list">
                                    {optionsDraft.metadataOrder.map((name, idx) => {
                                      const enabled = !optionsDraft.metadataDisabled.includes(name)
                                      return (
                                        <div className="admin-list-row" key={name}>
                                          <label className="admin-list-row-main admin-check">
                                            <input
                                              type="checkbox"
                                              checked={enabled}
                                              onChange={() =>
                                                setOptionsDraft((prev) =>
                                                  prev
                                                    ? {
                                                        ...prev,
                                                        metadataDisabled: toggleString(
                                                          prev.metadataDisabled,
                                                          name,
                                                        ),
                                                      }
                                                    : prev,
                                                )
                                              }
                                            />
                                            <span title={name}>{name}</span>
                                          </label>
                                          <div className="admin-list-row-actions">
                                            <button
                                              type="button"
                                              className="admin-btn ghost icon"
                                              aria-label={`上移 ${name}`}
                                              disabled={idx === 0}
                                              onClick={() =>
                                                setOptionsDraft((prev) =>
                                                  prev
                                                    ? {
                                                        ...prev,
                                                        metadataOrder: moveItem(
                                                          prev.metadataOrder,
                                                          idx,
                                                          -1,
                                                        ),
                                                      }
                                                    : prev,
                                                )
                                              }
                                            >
                                              <ArrowUp />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-btn ghost icon"
                                              aria-label={`下移 ${name}`}
                                              disabled={idx === optionsDraft.metadataOrder.length - 1}
                                              onClick={() =>
                                                setOptionsDraft((prev) =>
                                                  prev
                                                    ? {
                                                        ...prev,
                                                        metadataOrder: moveItem(
                                                          prev.metadataOrder,
                                                          idx,
                                                          1,
                                                        ),
                                                      }
                                                    : prev,
                                                )
                                              }
                                            >
                                              <ArrowDown />
                                            </button>
                                          </div>
                                        </div>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}

                              {optionsDraft.imageOrder.length > 0 && (
                                <div className="admin-fetcher-group">
                                  <h3>图片刮削器</h3>
                                  <div className="admin-list">
                                    {optionsDraft.imageOrder.map((name, idx) => {
                                      const enabled = !optionsDraft.imageDisabled.includes(name)
                                      return (
                                        <div className="admin-list-row" key={name}>
                                          <label className="admin-list-row-main admin-check">
                                            <input
                                              type="checkbox"
                                              checked={enabled}
                                              onChange={() =>
                                                setOptionsDraft((prev) =>
                                                  prev
                                                    ? {
                                                        ...prev,
                                                        imageDisabled: toggleString(
                                                          prev.imageDisabled,
                                                          name,
                                                        ),
                                                      }
                                                    : prev,
                                                )
                                              }
                                            />
                                            <span title={name}>{name}</span>
                                          </label>
                                          <div className="admin-list-row-actions">
                                            <button
                                              type="button"
                                              className="admin-btn ghost icon"
                                              aria-label={`上移 ${name}`}
                                              disabled={idx === 0}
                                              onClick={() =>
                                                setOptionsDraft((prev) =>
                                                  prev
                                                    ? {
                                                        ...prev,
                                                        imageOrder: moveItem(
                                                          prev.imageOrder,
                                                          idx,
                                                          -1,
                                                        ),
                                                      }
                                                    : prev,
                                                )
                                              }
                                            >
                                              <ArrowUp />
                                            </button>
                                            <button
                                              type="button"
                                              className="admin-btn ghost icon"
                                              aria-label={`下移 ${name}`}
                                              disabled={idx === optionsDraft.imageOrder.length - 1}
                                              onClick={() =>
                                                setOptionsDraft((prev) =>
                                                  prev
                                                    ? {
                                                        ...prev,
                                                        imageOrder: moveItem(
                                                          prev.imageOrder,
                                                          idx,
                                                          1,
                                                        ),
                                                      }
                                                    : prev,
                                                )
                                              }
                                            >
                                              <ArrowDown />
                                            </button>
                                          </div>
                                        </div>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          </>
                        )}

                        {optionDiffs.length > 0 && (
                          <div className="admin-diff">
                            <strong>变更摘要（{optionDiffs.length} 项）</strong>
                            <ul>
                              {optionDiffs.map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="admin-actions">
                          <button
                            type="button"
                            className="admin-btn primary"
                            disabled={!optionDiffs.length || savingOptions}
                            onClick={() => void handleSaveOptions()}
                          >
                            {savingOptions ? <LoaderCircle className="admin-spin" /> : null}
                            保存配置
                          </button>
                          <button
                            type="button"
                            className="admin-btn"
                            disabled={!optionDiffs.length || savingOptions}
                            onClick={() =>
                              setOptionsDraft(buildOptionsDraft(selectedFolder, overview))
                            }
                          >
                            放弃修改
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'batch' && (
              <div className="admin-card">
                <div className="admin-card-head">
                  <div>
                    <h2>批量刷新元数据</h2>
                    <p>逐项顺序执行，支持中途停止后续请求及失败项单独重试。</p>
                  </div>
                </div>

                <div className="admin-batch-filters">
                  <AdminChoice<string> label="媒体库" disabled={batchRunning || batchLoading} value={batchLibrary}
                    change={v => { clearBatch(); setBatchLibrary(v) }}
                    options={[{ value: '', content: '全部媒体库' }, ...(overview?.folders ?? []).map(f => ({ value: f.itemId ?? f.id, content: f.name }))]} />
                  <AdminChoice<typeof batchKind> label="类型筛选" disabled={batchRunning || batchLoading} value={batchKind}
                    change={v => { clearBatch(); setBatchKind(v) }}
                    options={[{value: 'ALL', content: '全部'}, {value: 'Movie', content: '电影'}, {value: 'Series', content: '剧集'}]} />
                  <button
                    type="button"
                    className="admin-btn"
                    disabled={batchLoading || batchRunning}
                    onClick={() => void loadBatchItems()}
                  >
                    {batchLoading ? <LoaderCircle className="admin-spin" /> : <RefreshCw />}
                    加载条目
                  </button>
                </div>

                <div className="admin-batch-options">
                  <div className="admin-inline-row" style={{ gap: 10 }}>
                    <span className="admin-field-label">刷新模式：</span>
                    <label className="admin-check">
                      <input
                        type="radio"
                        name="batch-mode"
                        disabled={batchRunning}
                        checked={batchMode === 'missing'}
                        onChange={() => setBatchMode('missing')}
                      />
                      补全缺失
                    </label>
                    <label className="admin-check">
                      <input
                        type="radio"
                        name="batch-mode"
                        disabled={batchRunning}
                        checked={batchMode === 'replace'}
                        onChange={() => setBatchMode('replace')}
                      />
                      替换全部元数据
                    </label>
                  </div>
                  <label className="admin-check">
                    <input
                      type="checkbox"
                      disabled={batchRunning}
                      checked={batchReplaceImages}
                      onChange={(e) => setBatchReplaceImages(e.target.checked)}
                    />
                    同时替换图片
                  </label>
                </div>

                {batchItems.length > 0 && (
                  <>
                    <div className="admin-card-head">
                      <div className="admin-actions">
                        <button
                          type="button"
                          className="admin-btn sm"
                          disabled={batchRunning}
                          onClick={() => setBatchSelected(new Set(batchItems.map((i) => i.id)))}
                        >
                          全选当前页
                        </button>
                        <button
                          type="button"
                          className="admin-btn sm"
                          disabled={batchRunning || batchSelected.size === 0}
                          onClick={() => setBatchSelected(new Set())}
                        >
                          清空选择
                        </button>
                      </div>
                      <span className="admin-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        已选 {batchSelected.size} 个条目 · 服务器：{displayServerName} · 范围：
                        {batchModeLabel}
                        {batchReplaceImages ? ' + 替换图片' : ''}
                      </span>
                    </div>

                    <div className="admin-item-list">
                      {batchItems.map((item) => {
                        const status = batchStatuses[item.id] ?? 'pending'
                        const checked = batchSelected.has(item.id)
                        const err = batchErrors[item.id]
                        return (
                          <div
                            key={item.id}
                            className={'admin-item-row' + (checked ? ' selected' : '')}
                          >
                            <input
                              type="checkbox"
                              aria-label={`选择 ${item.title}`}
                              disabled={batchRunning}
                              checked={checked}
                              onChange={() =>
                                setBatchSelected((prev) => {
                                  const next = new Set(prev)
                                  if (next.has(item.id)) next.delete(item.id)
                                  else next.add(item.id)
                                  return next
                                })
                              }
                            />
                            <div className="admin-item-info">
                              <strong title={item.title}>{item.title}</strong>
                              <small>
                                {item.type === 'Series' ? '剧集' : '电影'}
                                {item.year ? ` · ${item.year}` : ''}
                              </small>
                            </div>
                            {status === 'running' ? (
                              <span className="admin-badge running">刷新中</span>
                            ) : status === 'ok' ? (
                              <span className="admin-badge ok">已成功</span>
                            ) : status === 'error' ? (
                              <span className="admin-badge error" title={err}>
                                失败
                              </span>
                            ) : (
                              <span className="admin-badge muted">待处理</span>
                            )}
                            <button
                              type="button"
                              className="admin-btn sm ghost"
                              onClick={() => onOpenItem(item.id)}
                            >
                              详情
                            </button>
                          </div>
                        )
                      })}
                    </div>

                    {batchConfirming && !batchRunning && (
                      <div className="admin-confirm-box" role="alertdialog">
                        <span>
                          即将顺序刷新 <strong>{batchSelected.size}</strong> 个条目 · 服务器：
                          <strong>{displayServerName}</strong> · 范围：
                          <strong>{batchModeLabel}</strong>
                          {batchReplaceImages ? '（同时替换图片）' : ''}。
                        </span>
                        <div className="admin-actions">
                          <button
                            type="button"
                            className="admin-btn sm"
                            onClick={() => setBatchConfirming(false)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="admin-btn sm primary"
                            onClick={() => void executeBatch(Array.from(batchSelected))}
                          >
                            确认执行
                          </button>
                        </div>
                      </div>
                    )}

                    {batchRunning && (
                      <div className="admin-task">
                        <div className="admin-task-top">
                          <span className="admin-badge running">
                            执行中 {batchProgress.done} / {batchProgress.total}
                          </span>
                          <button
                            type="button"
                            className="admin-btn sm"
                            onClick={() => {
                              stopBatchRef.current = true
                            }}
                          >
                            <Square />
                            停止后续请求
                          </button>
                        </div>
                        <div className="admin-progress">
                          <div
                            style={{
                              width: `${
                                batchProgress.total
                                  ? Math.round((batchProgress.done / batchProgress.total) * 100)
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {batchSummary && !batchRunning && (
                      <div
                        className={
                          'admin-banner ' + (failedBatchIds.length > 0 ? 'warn' : 'ok')
                        }
                        role="status"
                      >
                        <div className="admin-banner-body">
                          {failedBatchIds.length > 0 ? <AlertTriangle /> : <CheckCircle2 />}
                          <span>{batchSummary}</span>
                        </div>
                      </div>
                    )}

                    {!batchRunning && (
                      <div className="admin-actions">
                        <button
                          type="button"
                          className="admin-btn primary"
                          disabled={batchSelected.size === 0}
                          onClick={() => setBatchConfirming(true)}
                        >
                          <Sparkles />
                          开始批量刷新
                        </button>
                        {failedBatchIds.length > 0 && (
                          <button
                            type="button"
                            className="admin-btn"
                            onClick={() => void executeBatch(failedBatchIds)}
                          >
                            <RotateCw />
                            重试失败项（{failedBatchIds.length}）
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}

                {!batchItems.length && !batchLoading && (
                  <div className="admin-empty">
                    <Sparkles />
                    <span>选择筛选条件后点击“加载条目”开始批量元数据维护。</span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Server directory picker modal */}
      <dialog
        ref={pickerDialogRef}
        className="admin-picker"
        aria-modal="true"
        aria-label="浏览服务器目录"
        onCancel={() => setPickerTarget(null)}
      >
        <header>
          <h2>浏览服务器目录（{displayServerName}）</h2>
          <button
            type="button"
            className="admin-btn ghost icon"
            aria-label="关闭"
            onClick={() => setPickerTarget(null)}
          >
            <X />
          </button>
        </header>
        <div className="admin-picker-bar">
          <button
            type="button"
            className="admin-btn sm"
            disabled={!pickerPath || pickerLoading}
            onClick={() =>
              void browseServerDir(pickerPath ? parentServerPath(pickerPath) : undefined)
            }
          >
            <ArrowLeft />
            上一级
          </button>
          <code title={pickerPath ?? '服务器根目录'}>
            {pickerPath ?? '服务器磁盘 / 根目录'}
          </code>
        </div>
        <div className="admin-picker-list">
          {pickerLoading ? (
            <div className="admin-empty">
              <LoaderCircle className="admin-spin" />
              <span>正在读取服务器目录…</span>
            </div>
          ) : pickerError ? (
            <div className="admin-banner error">
              <div className="admin-banner-body">
                <AlertTriangle />
                <span>{pickerError}</span>
              </div>
            </div>
          ) : pickerEntries.length === 0 ? (
            <div className="admin-empty">
              <Folder />
              <span>此目录下没有子文件夹</span>
            </div>
          ) : (
            pickerEntries.map((entry) => (
              <button
                key={entry.path}
                type="button"
                className="admin-picker-entry"
                onClick={() => void browseServerDir(entry.path)}
              >
                {entry.type === 'Drive' ? <HardDrive /> : <Folder />}
                <span title={entry.path}>{entry.name || entry.path}</span>
              </button>
            ))
          )}
        </div>
        <footer>
          <small className="admin-muted">请勿填写客户端本地路径</small>
          <div className="admin-actions">
            <button type="button" className="admin-btn" onClick={() => setPickerTarget(null)}>
              取消
            </button>
            <button
              type="button"
              className="admin-btn primary"
              disabled={!pickerPath || pickerLoading}
              onClick={() => void handlePickCurrentDir()}
            >
              选择此目录
            </button>
          </div>
        </footer>
      </dialog>
    </div>
  )
}
