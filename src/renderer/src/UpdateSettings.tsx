import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import type { UpdateState } from '../../shared/types'
import icon from '../../../prototype/assets/adolescence-128.png'

function formatBytes(bytes = 0) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function formatTime(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

const MODE_LABEL: Record<UpdateState['installMode'], string> = {
  nsis: '安装版 · 支持静默更新',
  portable: '便携版 · 下载后手动替换',
  dev: '开发模式 · 仅预览下载',
}

export function UpdateSettings({
  notify,
  warn,
}: {
  notify: (msg: string) => void
  warn: (msg: string) => void
}) {
  const [state, setState] = useState<UpdateState | null>(null)
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    let alive = true
    void window.desktop
      .updateState()
      .then((initial) => {
        if (alive) setState(initial)
      })
      .catch(() => {})
    const unsub = window.desktop.subscribeUpdate((next) => {
      if (alive) setState(next)
    })
    return () => {
      alive = false
      unsub()
    }
  }, [])

  async function handleCheck() {
    warn('')
    notify('')
    try {
      const next = await window.desktop.checkForUpdates()
      if (next.phase === 'up-to-date') notify('当前已是最新版本')
      else if (next.phase === 'available') notify(`发现新版本 v${next.latestVersion}`)
      else if (next.phase === 'ready') notify(`新版本 v${next.latestVersion} 已就绪，可立即安装`)
      else if (next.phase === 'error' && next.error) warn(next.error)
    } catch (e) {
      warn(e instanceof Error ? e.message : '检查更新失败。')
    }
  }

  async function handleDownload() {
    if (starting) return
    setStarting(true)
    warn('')
    notify('')
    try {
      const next = await window.desktop.downloadUpdate({ autoInstall: true })
      if (next.phase === 'error' && next.error) warn(next.error)
      else if (next.phase === 'ready') notify('更新已下载并校验完成')
    } catch (e) {
      warn(e instanceof Error ? e.message : '下载更新失败。')
    } finally {
      setStarting(false)
    }
  }

  async function handleCancel() {
    try {
      await window.desktop.cancelUpdateDownload()
      notify('已取消下载')
    } catch {
      /* ignore */
    }
  }

  async function handleInstall() {
    warn('')
    try {
      await window.desktop.installUpdate()
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法启动更新程序。')
    }
  }

  async function handleOpenPage() {
    try {
      await window.desktop.openReleasePage()
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法打开浏览器。')
    }
  }

  const phase = state?.phase ?? 'idle'
  const isBusy = phase === 'checking' || phase === 'downloading' || phase === 'verifying' || phase === 'installing'
  const percent = state?.percent ?? 0
  const hasNewVersion =
    (phase === 'available' || phase === 'downloading' || phase === 'verifying' || phase === 'ready' || phase === 'installing') &&
    state?.latestVersion

  const statusText = (() => {
    switch (phase) {
      case 'checking':
        return '正在检查 GitHub 最新版本…'
      case 'up-to-date':
        return `当前已是最新版本${state?.checkedAt ? ` · 上次检查 ${formatTime(state.checkedAt)}` : ''}`
      case 'available':
        return `发现新版本 v${state?.latestVersion}${state?.asset?.size ? ` · ${formatBytes(state.asset.size)}` : ''}`
      case 'downloading':
        return `正在下载 v${state?.latestVersion}…`
      case 'verifying':
        return '下载完成，正在校验安装包完整性…'
      case 'ready':
        return state?.canAutoInstall
          ? `v${state?.latestVersion} 已下载并校验完成，点击重启即可无缝更新`
          : `v${state?.latestVersion} 已下载并校验完成`
      case 'installing':
        return '正在关闭当前应用并启动更新程序…'
      case 'error':
        return state?.error || '检查或下载更新时出现错误'
      default:
        return '点击检查 GitHub Releases 最新版本，支持应用内直接下载并更新'
    }
  })()

  return (
    <>
      <div className="update-hero">
        <img src={icon} alt="Adolescence" />
        <div className="update-hero-meta">
          <div className="update-hero-title">
            <strong>Adolescence</strong>
            <span className="update-version-badge">v{state?.currentVersion ?? '—'}</span>
          </div>
          <small>Windows 桌面 Emby 与本地媒体播放器 · {state ? MODE_LABEL[state.installMode] : '加载中…'}</small>
        </div>
        <button type="button" className="pref-action" onClick={() => void handleOpenPage()}>
          <ExternalLink size={14} />
          发布页面
        </button>
      </div>

      <h2>软件更新</h2>
      <div className="pref-group">
        <div className="pref-row">
          <div>
            <strong className="update-status-title">
              {phase === 'up-to-date' && <CheckCircle2 size={15} className="update-ok-icon" />}
              {(phase === 'available' || phase === 'ready') && <Sparkles size={15} className="update-new-icon" />}
              {(phase === 'checking' || phase === 'verifying' || phase === 'installing') && (
                <LoaderCircle size={15} className="update-spin" />
              )}
              {phase === 'up-to-date'
                ? '已是最新版本'
                : phase === 'available'
                  ? `发现新版本 v${state?.latestVersion}`
                  : phase === 'ready'
                    ? '更新已就绪'
                    : phase === 'downloading'
                      ? '正在下载更新'
                      : phase === 'verifying'
                        ? '正在校验安装包'
                        : phase === 'installing'
                          ? '正在安装更新'
                          : phase === 'checking'
                            ? '正在检查更新'
                            : phase === 'error'
                              ? '更新遇到问题'
                              : '应用内自动更新'}
            </strong>
            <small>{statusText}</small>
          </div>
          <div className="update-actions">
            {(phase === 'idle' || phase === 'up-to-date' || phase === 'error') && (
              <button type="button" className="pref-action" onClick={() => void handleCheck()}>
                <RefreshCw size={14} />
                检查更新
              </button>
            )}
            {phase === 'checking' && (
              <button type="button" className="pref-action" disabled>
                <LoaderCircle size={14} className="update-spin" />
                检查中…
              </button>
            )}
            {phase === 'available' && (
              <>
                <button type="button" className="pref-action" onClick={() => void handleCheck()}>
                  <RefreshCw size={14} />
                  重检
                </button>
                <button
                  type="button"
                  className="pref-primary-btn"
                  disabled={starting}
                  onClick={() => void handleDownload()}
                >
                  <Download size={14} />
                  立即更新
                </button>
              </>
            )}
            {phase === 'downloading' && (
              <button type="button" className="pref-action" onClick={() => void handleCancel()}>
                <X size={14} />
                取消
              </button>
            )}
            {phase === 'ready' && (
              <>
                <button type="button" className="pref-action" onClick={() => void handleCheck()}>
                  <RefreshCw size={14} />
                  重检
                </button>
                <button type="button" className="pref-primary-btn" onClick={() => void handleInstall()}>
                  <RotateCcw size={14} />
                  {state?.canAutoInstall ? '立即重启并安装' : state?.installMode === 'dev' ? '在目录中显示' : '启动安装程序'}
                </button>
              </>
            )}
            {phase === 'installing' && (
              <button type="button" className="pref-primary-btn" disabled>
                <LoaderCircle size={14} className="update-spin" />
                正在启动…
              </button>
            )}
          </div>
        </div>

        {(phase === 'downloading' || phase === 'verifying') && (
          <div className="update-progress-wrap">
            <div
              className="update-progress-bar"
              role="progressbar"
              aria-label="更新下载进度"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <i style={{ width: `${percent}%` }} />
            </div>
            <div className="update-progress-meta">
              <span>
                {formatBytes(state?.downloadedBytes)} / {formatBytes(state?.totalBytes || state?.asset?.size)}
              </span>
              <span>
                {phase === 'verifying'
                  ? '正在校验…'
                  : `${percent}%${state?.bytesPerSecond ? ` · ${formatBytes(state.bytesPerSecond)}/s` : ''}`}
              </span>
            </div>
          </div>
        )}
      </div>

      {hasNewVersion && (state?.releaseNotes || state?.releaseName) && (
        <>
          <h2>
            更新说明{state.publishedAt ? `（${formatDate(state.publishedAt)}）` : ''}
          </h2>
          <div className="pref-group update-notes">
            {state.releaseName && <strong>{state.releaseName}</strong>}
            <pre>{state.releaseNotes || '暂无详细更新说明。'}</pre>
          </div>
        </>
      )}

      {!isBusy && (
        <p>
          更新包通过 GitHub Releases HTTPS 通道下载并自动校验 SHA-256 / SHA-512 摘要，安装时保留全部本地片库、账号与个性化设置。
        </p>
      )}
    </>
  )
}
