import { useEffect, useState } from 'react'
import { Download, FileCode2, Link2, Upload } from 'lucide-react'
import type { Preferences } from '../../shared/preferences'

const BLOCKED_HINTS = [
  '--input-ipc-server',
  '--wid',
  '--script',
  '--load-scripts',
  '--o',
  '--vo',
  '--config-dir',
  '--no-config',
]

export function AutoProfilesSettings({
  p,
  setPref,
  flush,
  notify,
  warn,
}: {
  p: Preferences
  flush: () => Promise<boolean>
  setPref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void
  notify: (msg: string) => void
  warn: (msg: string) => void
}) {
  const savedText = (p.expertMpvArgs ?? []).join('\n')
  const [expertText, setExpertText] = useState(savedText)
  useEffect(() => setExpertText(savedText), [savedText])
  const [busy, setBusy] = useState('')

  function toggleProfile(id: string) {
    setPref(
      'autoProfiles',
      p.autoProfiles.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    )
  }

  function applyExpertText(text: string) {
    if (text === savedText) return
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
    const blocked = lines.filter((line) => {
      const flag = line.split('=')[0].trim().toLowerCase()
      return !flag.startsWith('--') || BLOCKED_HINTS.includes(flag)
    })
    if (blocked.length > 0) {
      warn(`已拦截危险或不合法参数：${blocked[0]}`)
      return
    }
    warn('')
    setPref('expertMpvArgs', lines)
  }

  async function handleExport() {
    if (busy) return
    setBusy('export')
    try {
      if (!await flush()) return
      const path = await window.desktop.exportPreferences()
      if (path) notify(`已导出配置（已自动剔除私密凭据）`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '导出失败。')
    } finally {
      setBusy('')
    }
  }

  async function handleImport() {
    if (busy) return
    setBusy('import')
    try {
      if (!await flush()) return
      const loaded = await window.desktop.importPreferences()
      if (loaded) {
        setExpertText((loaded.expertMpvArgs ?? []).join('\n'))
        notify('已导入配置并应用')
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : '导入失败，请检查 JSON 格式与参数安全性。')
    } finally {
      setBusy('')
    }
  }

  async function handleAssoc(action: 'register' | 'unregister') {
    if (busy) return
    setBusy(action)
    try {
      const msg = await window.desktop.registerFileAssoc(action)
      notify(msg)
    } catch (e) {
      warn(e instanceof Error ? e.message : '文件关联操作失败。')
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <h2>条件自动配置档（Auto-Profiles）</h2>
      <div className="pref-group">
        {p.autoProfiles.map((rule) => {
          const desc: string[] = []
          if (rule.match.pathContains?.length) desc.push(`路径包含 ${rule.match.pathContains.join('/')}`)
          if (rule.match.minHeight) desc.push(`分辨率 ≥ ${rule.match.minHeight}p`)
          if (rule.match.hdrOnly) desc.push('仅 HDR')
          if (rule.match.sourceKind?.length) desc.push(`来源 ${rule.match.sourceKind.join('/')}`)
          return (
            <div key={rule.id} className="pref-row">
              <div>
                <strong>{rule.name}</strong>
                <small>{desc.join(' · ') || '自定义规则'}（优先级 {rule.priority}）</small>
              </div>
              <button
                type="button"
                className="pref-switch"
                role="switch"
                aria-checked={rule.enabled}
                aria-label={rule.name}
                onClick={() => toggleProfile(rule.id)}
              >
                <i />
              </button>
            </div>
          )
        })}
      </div>
      <p>播放时按优先级动态覆盖当次渲染或缓存参数，绝不篡改全局默认设置。</p>

      <h2>配置备份与 Windows 文件关联</h2>
      <div className="pref-group">
        <div className="pref-row">
          <div>
            <strong>配置导入 / 导出（JSON）</strong>
            <small>自动剔除 TMDB API Key 与账号令牌等私密凭据</small>
          </div>
          <div className="local-folder-toolbar">
            <button type="button" className="pref-action" disabled={!!busy} onClick={() => void handleImport()}>
              <Upload size={14} /> 导入配置
            </button>
            <button type="button" className="pref-action" disabled={!!busy} onClick={() => void handleExport()}>
              <Download size={14} /> 导出配置
            </button>
          </div>
        </div>
        <div className="pref-row">
          <div>
            <strong>免管理员视频文件关联</strong>
            <small>仅写入 HKCU\Software\Classes，绝不触发 UAC 弹窗</small>
          </div>
          <div className="local-folder-toolbar">
            <button type="button" className="pref-action" disabled={!!busy} onClick={() => void handleAssoc('register')}>
              <Link2 size={14} /> 注册打开方式
            </button>
            <button type="button" className="pref-action" disabled={!!busy} onClick={() => void handleAssoc('unregister')}>
              卸载清理
            </button>
          </div>
        </div>
      </div>

      <details className="pref-expert-details">
        <summary><FileCode2 size={14} /> 专家附加 mpv 参数（高级）</summary>
        <div className="pref-group">
          <div className="pref-row pref-row-stack">
            <small>每行一条 --参数=值，离开输入框或按 Ctrl+Enter 保存，下次打开视频时加载。自动拦截 --input-ipc-server、--wid、--script、--vo、--config-dir 等危险参数。</small>
            <textarea
              className="scrape-input pref-expert-textarea"
              rows={4}
              placeholder="--correct-pts=yes"
              value={expertText}
              onChange={(e) => setExpertText(e.target.value)}
              onBlur={(e) => applyExpertText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) e.currentTarget.blur() }}
            />
          </div>
        </div>
      </details>
    </>
  )
}