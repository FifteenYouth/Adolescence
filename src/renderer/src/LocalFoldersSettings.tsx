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
import { LOCAL_SERVER_ID, type LocalContentKind, type LocalFolder, type StorageKind } from '../../shared/types'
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
  const foldersQuery = useQuery({
    queryKey: ['local-folders'],
    queryFn: () => window.desktop.localFolders(),
  })

  async function invalidateCatalog() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['local-folders'] }),
      qc.invalidateQueries({ queryKey: ['catalog', LOCAL_SERVER_ID] }),
    ])
  }

  async function addFolder() {
    if (busyId) return
    warn('')
    notify('')
    setBusyId('add')
    try {
      const picked = await window.desktop.pickLocalFolder()
      if (!picked) return
      const res = await window.desktop.localFolderAdd({ path: picked })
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

  async function scan(folderId?: string) {
    if (busyId) return
    warn('')
    notify('')
    setBusyId(folderId ?? 'scan-all')
    try {
      const res = await window.desktop.localFolderScan(folderId)
      await invalidateCatalog()
      const tail = res.skippedOffline > 0 ? `，跳过离线 ${res.skippedOffline} 个` : ''
      notify(`扫描完成：新增 ${res.added} · 更新 ${res.updated} · 移除 ${res.removed}${tail}`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '扫描失败。')
    } finally {
      setBusyId('')
    }
  }

  async function updateFolder(folder: LocalFolder, patch: { contentKind?: LocalContentKind; storageKind?: StorageKind }) {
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
      await invalidateCatalog()
      notify(`已移除「${folder.displayName}」（原文件保留）`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '移除失败。')
    } finally {
      setBusyId('')
    }
  }

  const folders = foldersQuery.data ?? []

  return (
    <>
      <h2>本地文件夹</h2>
      <div className="pref-group">
        <div className="pref-row">
          <div>
            <strong>管理媒体文件夹</strong>
            <small>支持本机盘、移动硬盘（拔出不丢记录、换盘符自动恢复）与网盘挂载目录</small>
          </div>
          <div className="local-folder-toolbar">
            <button type="button" className="pref-action" disabled={!!busyId} onClick={() => void detectVolumes()}>
              <HardDrive size={14} />
              {busyId === 'volumes' ? '检测中…' : '检测存储卷'}
            </button>
            <button type="button" className="pref-action" disabled={!!busyId || folders.length === 0} onClick={() => void scan()}>
              <RefreshCw size={14} />
              {busyId === 'scan-all' ? '扫描中…' : '全部扫描'}
            </button>
            <button type="button" className="pill primary" disabled={!!busyId} onClick={() => void addFolder()}>
              <FolderPlus size={14} />
              {busyId === 'add' ? '添加中…' : '添加文件夹'}
            </button>
          </div>
        </div>
      </div>

      {foldersQuery.isPending ? (
        <p>正在读取文件夹列表…</p>
      ) : folders.length === 0 ? (
        <div className="pref-group local-folder-empty">
          <p>还没有添加本地文件夹。点击上方「添加文件夹」开始建立本机海报墙。</p>
        </div>
      ) : (
        <div className="pref-group local-folder-list">
          {folders.map((folder) => (
            <div key={folder.id} className={folder.isOnline ? 'local-folder-item' : 'local-folder-item is-offline'}>
              <div className="local-folder-main">
                <span className="local-folder-icon"><StorageIcon kind={folder.storageKind} /></span>
                <div className="local-folder-meta">
                  <div className="local-folder-title">
                    <strong>{folder.displayName}</strong>
                    <span className={folder.isOnline ? 'local-pill online' : 'local-pill offline'}>
                      {folder.isOnline ? '在线' : '未接入'}
                    </span>
                    <span className="local-pill">{folder.itemCount} 项</span>
                  </div>
                  <small className="local-folder-path">
                    {folder.isOnline ? folder.absolutePath : `上次 ${folder.absolutePath}`}
                    {folder.lastScannedAt ? ` · 扫描于 ${new Date(folder.lastScannedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                  </small>
                </div>
              </div>
              <div className="local-folder-controls">
                <ChoiceMenu
                  name={`kind-${folder.id}`}
                  label="内容类型"
                  value={folder.contentKind}
                  options={(['Mixed', 'Movie', 'Series'] as const).map((k) => ({ value: k, content: contentLabels[k] }))}
                  disabled={!!busyId}
                  change={(v) => void updateFolder(folder, { contentKind: v as LocalContentKind })}
                >
                  <span>{contentLabels[folder.contentKind]}</span>
                </ChoiceMenu>
                <ChoiceMenu
                  name={`storage-${folder.id}`}
                  label="存储类型"
                  value={folder.storageKind}
                  options={(['fixed', 'removable', 'cloud-mount'] as const).map((k) => ({ value: k, content: storageLabels[k] }))}
                  disabled={!!busyId}
                  change={(v) => void updateFolder(folder, { storageKind: v as StorageKind })}
                >
                  <span>{storageLabels[folder.storageKind]}</span>
                </ChoiceMenu>
                <button
                  type="button"
                  className="pref-action"
                  aria-label={`扫描 ${folder.displayName}`}
                  disabled={!!busyId || !folder.isOnline}
                  onClick={() => void scan(folder.id)}
                >
                  <RefreshCw size={14} />
                </button>
                <button
                  type="button"
                  className="pref-action danger"
                  aria-label={`移除文件夹 ${folder.displayName}`}
                  disabled={!!busyId}
                  onClick={() => void removeFolder(folder)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <p>移除文件夹仅解除索引，绝不会删除磁盘上的任何视频文件。对于网盘挂载目录（cloud-mount），播放器自动禁用 48 帧后台缩略图预热以防触发限流。</p>
    </>
  )
}