import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Cloud,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Trash2,
  Usb,
} from 'lucide-react'
import { LOCAL_SERVER_ID, type LocalContentKind, type LocalFolder, type LocalLibrary, type StorageKind } from '../../shared/types'
import { ChoiceMenu } from './ChoiceMenu'

const storageLabels: Record<StorageKind, string> = {
  fixed: '本机盘',
  removable: '移动硬盘',
  'cloud-mount': '网盘挂载',
}

const contentLabels: Record<LocalContentKind, string> = {
  Movie: '电影',
  Series: '剧集',
  Mixed: '混合',
}

function StorageIcon({ kind }: { kind: StorageKind }) {
  if (kind === 'removable') return <Usb size={15} />
  if (kind === 'cloud-mount') return <Cloud size={15} />
  return <HardDrive size={15} />
}

export function LocalFoldersSettings({
  notify,
  warn,
}: {
  notify: (msg: string) => void
  warn: (msg: string) => void
}) {
  const qc = useQueryClient()
  const [busyId, setBusyId] = useState('')
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const librariesQuery = useQuery({
    queryKey: ['local-libraries'],
    queryFn: () => window.desktop.localLibraries(),
  })
  const foldersQuery = useQuery({
    queryKey: ['local-folders'],
    queryFn: () => window.desktop.localFolders(),
  })

  async function invalidateCatalog() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['local-libraries'] }),
      qc.invalidateQueries({ queryKey: ['local-folders'] }),
      qc.invalidateQueries({ queryKey: ['catalog', LOCAL_SERVER_ID] }),
    ])
  }

  async function addFolder(libraryId?: string) {
    if (busyId) return
    warn('')
    notify('')
    setBusyId('add')
    try {
      const picked = await window.desktop.pickLocalFolder()
      if (!picked) return
      const res = await window.desktop.localFolderAdd({ path: picked, libraryId })
      await invalidateCatalog()
      notify(`已添加「${res.folder.displayName}」，发现 ${res.scan.added} 个新文件`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '添加文件夹失败。')
    } finally {
      setBusyId('')
    }
  }

  async function detectVolumes() {
    if (busyId) return
    warn('')
    notify('')
    setBusyId('volumes')
    try {
      const res = await window.desktop.localDetectVolumes()
      await invalidateCatalog()
      if (res.remapped.length > 0) {
        notify(`已恢复盘符：${res.remapped.join('；')}`)
      } else {
        notify(`在线 ${res.onlineFolders} 个 · 离线 ${res.offlineFolders} 个`)
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : '检测存储卷失败。')
    } finally {
      setBusyId('')
    }
  }

  async function scan(folderId?: string, libraryId?: string) {
    if (busyId) return
    warn('')
    notify('')
    setBusyId(libraryId ?? folderId ?? 'scan-all')
    try {
      const res = libraryId ? await window.desktop.localLibraryScan(libraryId) : await window.desktop.localFolderScan(folderId)
      await invalidateCatalog()
      const tail = res.skippedOffline > 0 ? `，跳过离线 ${res.skippedOffline} 个` : ''
      const summary = `新增 ${res.added} · 更新 ${res.updated} · 移除 ${res.removed}${tail}`
      if (res.errors > 0) warn(`扫描存在 ${res.errors} 项错误：${summary}；请检查目录是否可读取并重试。`)
      else notify(`扫描完成：${summary}`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '扫描失败。')
    } finally {
      setBusyId('')
    }
  }

  async function updateFolder(folder: LocalFolder, patch: { contentKind?: LocalContentKind; storageKind?: StorageKind; libraryId?: string | null }) {
    if (busyId) return
    warn('')
    setBusyId(folder.id)
    try {
      await window.desktop.localFolderUpdate({ id: folder.id, ...patch })
      await invalidateCatalog()
      notify('已更新文件夹设置')
    } catch (e) {
      warn(e instanceof Error ? e.message : '更新失败。')
    } finally {
      setBusyId('')
    }
  }

  async function removeFolder(folder: LocalFolder) {
    if (busyId) return
    warn('')
    setBusyId(folder.id)
    try {
      await window.desktop.localFolderRemove(folder.id)
      setConfirmRemoveId(null)
      await invalidateCatalog()
      notify(`已移除「${folder.displayName}」（原文件保留）`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '移除失败。')
    } finally {
      setBusyId('')
    }
  }

  const folders = foldersQuery.data ?? []
  const libraries = librariesQuery.data ?? []
  async function editLibrary() {
    if (busyId || editing === null || !name.trim()) return
    setBusyId('library-edit')
    warn('')
    try {
      if (editing === '') await window.desktop.localLibraryCreate({ name: name.trim() })
      else await window.desktop.localLibraryRename({ id: editing, name: name.trim() })
      setEditing(null)
      await invalidateCatalog()
      notify('已保存媒体库名称')
    } catch (e) {
      warn(e instanceof Error ? e.message : '保存媒体库失败。')
    } finally { setBusyId('') }
  }
  async function dissolveLibrary(library: LocalLibrary) {
    if (busyId) return
    // Dissolving a group does not remove even its indexed media.
    setBusyId(library.id)
    warn('')
    try {
      await window.desktop.localLibraryRemove(library.id)
      await invalidateCatalog()
      notify(`已解散「${library.name}」，文件夹和索引均保留`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '解散媒体库失败。')
    } finally { setBusyId('') }
  }

  function renderFolder(folder: LocalFolder) {
    return (
      <div key={folder.id} className={folder.isOnline ? 'local-folder-item' : 'local-folder-item is-offline'}>
        <div className="local-folder-main">
          <span className="local-folder-icon"><StorageIcon kind={folder.storageKind} /></span>
          <div className="local-folder-meta">
            <div className="local-folder-title">
              <strong>{folder.displayName}</strong>
              <span className={folder.isOnline ? 'local-pill online' : 'local-pill offline'}>{folder.isOnline ? '在线' : '未接入'}</span>
              <span className="local-pill">{folder.itemCount} 项</span>
            </div>
            <small className="local-folder-path">{folder.isOnline ? folder.absolutePath : `上次 ${folder.absolutePath}`}</small>
            {folder.lastScannedAt && <small>扫描于 {new Date(folder.lastScannedAt).toLocaleString('zh-CN')}</small>}
          </div>
        </div>
        <div className="local-folder-fields">
          <div>
            <label>内容类型</label>
            <ChoiceMenu name={`kind-${folder.id}`} label={`内容类型 ${folder.displayName}`}
              value={folder.contentKind}
              options={(['Mixed', 'Movie', 'Series'] as const).map(k => ({ value: k, content: contentLabels[k] }))}
              disabled={!!busyId} change={v => void updateFolder(folder, { contentKind: v as LocalContentKind })}>
              <span>{contentLabels[folder.contentKind]}</span>
            </ChoiceMenu>
          </div>
          <div>
            <label>存储类型</label>
            <ChoiceMenu name={`storage-${folder.id}`} label={`存储类型 ${folder.displayName}`}
              value={folder.storageKind}
              options={(['fixed', 'removable', 'cloud-mount'] as const).map(k => ({ value: k, content: storageLabels[k] }))}
              disabled={!!busyId} change={v => void updateFolder(folder, { storageKind: v as StorageKind })}>
              <span>{storageLabels[folder.storageKind]}</span>
            </ChoiceMenu>
          </div>
          <div>
            <label>所属媒体库</label>
            <ChoiceMenu name={`group-${folder.id}`} label={`所属媒体库 ${folder.displayName}`}
              value={folder.libraryId ?? ''}
              options={[{ value: '', content: '独立文件夹' }, ...libraries.map(l => ({ value: l.id, content: l.name }))]}
              disabled={!!busyId} change={v => void updateFolder(folder, { libraryId: v || null })}>
              <span>{libraries.find(l => l.id === folder.libraryId)?.name ?? '独立文件夹'}</span>
            </ChoiceMenu>
          </div>
        </div>
        <div className="local-folder-controls">
          <button type="button" className="pref-action" aria-label={`扫描 ${folder.displayName}`} disabled={!!busyId || !folder.isOnline}
            onClick={() => void scan(folder.id)}><RefreshCw size={14} />扫描文件夹</button>
          <button type="button" className="pref-action danger" aria-label={`移除文件夹 ${folder.displayName}`} disabled={!!busyId}
            onClick={() => { warn(''); setConfirmRemoveId(folder.id) }}><Trash2 size={14} />移除索引</button>
        </div>
        {confirmRemoveId === folder.id && (
          <div className="local-folder-remove-confirm" role="group" aria-label={`确认移除 ${folder.displayName}`}>
            <p>不会删除磁盘上的视频，但会移除此目录的媒体索引、观看记录和收藏。如仅需移出分组，请将「所属媒体库」改为独立文件夹。</p>
            <div className="local-folder-controls">
              <button type="button" className="pref-action" disabled={!!busyId} autoFocus onClick={() => setConfirmRemoveId(null)}>取消</button>
              <button type="button" className="pref-action danger" disabled={!!busyId} onClick={() => void removeFolder(folder)}>确认移除索引</button>
            </div>
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="local-libraries-settings">
      <h2>本地媒体库</h2>
      <p>将多块硬盘上的文件夹归到同一媒体库，在海报墙合并浏览；也可以保留原来的独立文件夹。移动分组不会重新扫描，也不会丢失观看记录。</p>
      <div className="pref-group local-library-toolbar">
        <button type="button" className="pref-action" disabled={!!busyId} onClick={() => void detectVolumes()}><HardDrive size={14} />检测存储卷</button>
        <button type="button" className="pref-action" disabled={!!busyId || !folders.length} onClick={() => void scan()}><RefreshCw size={14} />{busyId === 'scan-all' ? '扫描中…' : '全部扫描'}</button>
        <button type="button" className="pref-action" disabled={!!busyId} onClick={() => void addFolder()}><FolderPlus size={14} />添加文件夹</button>
        <button type="button" className="pill primary" disabled={!!busyId} onClick={() => { setEditing(''); setName('') }}>新建媒体库</button>
      </div>
      {editing !== null && (
        <form className="pref-group local-library-editor" onSubmit={e => { e.preventDefault(); void editLibrary() }}>
          <label htmlFor="local-library-name">{editing ? '重命名媒体库' : '新建媒体库'}</label>
          <input id="local-library-name" value={name} maxLength={120} onChange={e => setName(e.target.value)} autoFocus disabled={!!busyId} />
          <button type="submit" className="pill primary" disabled={!!busyId || !name.trim()}>确定</button>
          <button type="button" className="pref-action" onClick={() => setEditing(null)} disabled={!!busyId}>取消</button>
        </form>
      )}
      {foldersQuery.isPending || librariesQuery.isPending ? <p>正在读取媒体库…</p> :
       foldersQuery.isError || librariesQuery.isError ? <p role="alert">媒体库读取失败。请重新打开设置后重试。</p> :
       <>
        {libraries.map(library => {
          const members = folders.filter(folder => folder.libraryId === library.id)
          return (
            <section key={library.id} className="pref-group local-library-card">
              <div className="local-library-head">
                <h3>{library.name} <small>{members.length} 个文件夹</small></h3>
                <div className="local-library-toolbar">
                  <button type="button" className="pref-action" disabled={!!busyId} onClick={() => void addFolder(library.id)}>添加文件夹</button>
                  <button type="button" className="pref-action" disabled={!!busyId || !members.length} onClick={() => void scan(undefined, library.id)}>扫描媒体库</button>
                  <button type="button" className="pref-action" disabled={!!busyId} onClick={() => { setEditing(library.id); setName(library.name) }}>重命名</button>
                  <button type="button" className="pref-action" disabled={!!busyId} onClick={() => void dissolveLibrary(library)}>解散分组</button>
                </div>
              </div>
              {members.length ? members.map(renderFolder) : <p className="local-library-empty">还没有文件夹。可添加新文件夹，或从其他文件夹的「所属媒体库」移入。</p>}
            </section>
          )
        })}
        <section className="pref-group local-library-card">
          <div className="local-library-head"><h3>独立文件夹 <small>{folders.filter(f => !f.libraryId).length} 个</small></h3></div>
          {folders.filter(f => !f.libraryId).map(renderFolder)}
          {!folders.some(f => !f.libraryId) && <p className="local-library-empty">没有独立文件夹。</p>}
        </section>
       </>}
      <p>移除文件夹会解除该文件夹的索引，但不会删除磁盘视频。解散媒体库仅取消分组，所有索引和观看记录保留。</p>
    </div>
  )
}
