import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, Pause, Play, RefreshCw, Sparkles, Trash2, X } from 'lucide-react'
import { LOCAL_SERVER_ID } from '../../shared/types'
import { ChoiceMenu } from './ChoiceMenu'

const languageOptions = [
  { value: 'zh-CN', label: '简体中文（优先）' },
  { value: 'zh-TW', label: '繁体中文（优先）' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'ja-JP', label: '日本語' },
]

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function LocalScrapeSettings({
  notify,
  warn,
}: {
  notify: (msg: string) => void
  warn: (msg: string) => void
}) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState('')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [baseUrl, setBaseUrl] = useState('https://api.themoviedb.org/3')
  const [imageBaseUrl, setImageBaseUrl] = useState('https://image.tmdb.org/t/p')
  const [language, setLanguage] = useState('zh-CN')
  const [readNfo, setReadNfo] = useState(true)
  const [writeNfo, setWriteNfo] = useState(false)

  const cfgQuery = useQuery({
    queryKey: ['local-scrape-config'],
    queryFn: () => window.desktop.localScrapeConfig(),
    refetchInterval: (q) => (q.state.data?.status.active ? 1500 : false),
  })

  const cfg = cfgQuery.data

  useEffect(() => {
    if (!cfg) return
    void qc.invalidateQueries({ queryKey: ['catalog', LOCAL_SERVER_ID] })
  }, [cfg?.status.done, qc])

  useEffect(() => {
    if (!cfg) return
    setBaseUrl(cfg.baseUrl)
    setImageBaseUrl(cfg.imageBaseUrl)
    setLanguage(cfg.language)
    setReadNfo(cfg.readNfo)
    setWriteNfo(cfg.writeNfo)
  }, [cfg?.baseUrl, cfg?.imageBaseUrl, cfg?.language, cfg?.readNfo, cfg?.writeNfo])

  async function refreshAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['local-scrape-config'] }),
      qc.invalidateQueries({ queryKey: ['local-folders'] }),
      qc.invalidateQueries({ queryKey: ['catalog', LOCAL_SERVER_ID] }),
    ])
  }

  async function save(clearKey = false) {
    if (busy) return
    warn('')
    notify('')
    setBusy('save')
    try {
      await window.desktop.localSaveScrapeConfig({
        apiKey: clearKey ? undefined : apiKeyInput.trim() || undefined,
        clearKey,
        baseUrl: baseUrl.trim(),
        imageBaseUrl: imageBaseUrl.trim(),
        language,
        readNfo,
        writeNfo,
      })
      setApiKeyInput('')
      await refreshAll()
      notify(clearKey ? '已清除 TMDB API Key' : '已保存刮削配置（密钥已加密存储）')
    } catch (e) {
      warn(e instanceof Error ? e.message : '保存失败。')
    } finally {
      setBusy('')
    }
  }

  async function testConn() {
    if (busy) return
    warn('')
    notify('')
    setBusy('test')
    try {
      await window.desktop.localTestTmdb()
      notify('TMDB 连接测试成功')
    } catch (e) {
      warn(e instanceof Error ? e.message : 'TMDB 连接测试失败。')
    } finally {
      setBusy('')
    }
  }

  async function startScrape() {
    if (busy) return
    warn('')
    setBusy('start')
    try {
      await window.desktop.localScrapeStart()
      await refreshAll()
      notify('已开始后台刮削待匹配条目')
    } catch (e) {
      warn(e instanceof Error ? e.message : '启动刮削失败。')
    } finally {
      setBusy('')
    }
  }

  async function retryFailed() {
    if (busy) return
    warn('')
    setBusy('retry')
    try {
      await window.desktop.localScrapeRetryFailed()
      await refreshAll()
      notify('已重新排队失败条目')
    } catch (e) {
      warn(e instanceof Error ? e.message : '重试失败。')
    } finally {
      setBusy('')
    }
  }

  async function togglePause() {
    if (!cfg || busy) return
    setBusy('pause')
    try {
      await window.desktop.localScrapePause(!cfg.status.paused)
      await refreshAll()
    } finally {
      setBusy('')
    }
  }

  async function cancelScrape() {
    if (busy) return
    setBusy('cancel')
    try {
      await window.desktop.localScrapeCancel()
      await refreshAll()
      notify('已停止后台刮削任务')
    } finally {
      setBusy('')
    }
  }

  async function clearCache() {
    if (busy) return
    warn('')
    setBusy('cache')
    try {
      const res = await window.desktop.localClearImageCache()
      await refreshAll()
      notify(`已清理海报缓存 ${formatBytes(res.freedBytes)}`)
    } catch (e) {
      warn(e instanceof Error ? e.message : '清理缓存失败。')
    } finally {
      setBusy('')
    }
  }

  const status = cfg?.status
  const totalActive = (status?.queued ?? 0) + (status?.running ?? 0)

  return (
    <>
      <h2>TMDB 连接配置</h2>
      <div className="pref-group">
        <div className="pref-row pref-row-stack">
          <div>
            <strong>TMDB API Key</strong>
            <small>
              {cfg?.hasKey ? '已加密保存在本机 userdata/tmdb.bin（导出设置时自动剔除）' : '填入 v3 API Key 后即可启用自动刮削、识别与在线海报'}
            </small>
          </div>
          <div className="scrape-input-row">
            <input
              type="password"
              className="scrape-input"
              autoComplete="off"
              placeholder={cfg?.hasKey ? '••••••••（留空保留现有密钥）' : '输入 TMDB v3 API Key'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            {cfg?.hasKey && (
              <button type="button" className="pref-action" disabled={!!busy} onClick={() => void save(true)}>
                清除
              </button>
            )}
            <button type="button" className="pref-action" disabled={!!busy || !cfg?.hasKey} onClick={() => void testConn()}>
              <CheckCircle2 size={14} />
              {busy === 'test' ? '测试中…' : '测试连接'}
            </button>
          </div>
        </div>

        <div className="pref-row pref-row-stack">
          <div>
            <strong>API 基地址（反代域名）</strong>
            <small>默认 https://api.themoviedb.org/3，可替换为自建反代地址</small>
          </div>
          <input
            type="url"
            className="scrape-input"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
        </div>

        <div className="pref-row pref-row-stack">
          <div>
            <strong>图片基地址</strong>
            <small>默认 https://image.tmdb.org/t/p</small>
          </div>
          <input
            type="url"
            className="scrape-input"
            value={imageBaseUrl}
            onChange={(e) => setImageBaseUrl(e.target.value)}
          />
        </div>

        <div className="pref-row">
          <div>
            <strong>首选元数据语言</strong>
            <small>若对应语言字段为空，自动回退英文 en-US</small>
          </div>
          <div className="pref-choice pref-glass-choice">
            <ChoiceMenu
              name="tmdb-language"
              label="首选元数据语言"
              value={language}
              options={languageOptions.map((o) => ({ value: o.value, content: <span>{o.label}</span> }))}
              change={setLanguage}
            >
              <span>{languageOptions.find((o) => o.value === language)?.label ?? language}</span>
            </ChoiceMenu>
            <ChevronDown />
          </div>
        </div>
      </div>

      <h2>本地 .nfo 与海报策略</h2>
      <div className="pref-group">
        <div className="pref-row">
          <div>
            <strong>自动读取已有 .nfo 与本地海报</strong>
            <small>网盘挂载目录会自动跳过，避免小文件读取风暴</small>
          </div>
          <button
            type="button"
            className="pref-switch"
            role="switch"
            aria-checked={readNfo}
            aria-label="自动读取已有 .nfo 与本地海报"
            onClick={() => setReadNfo((v) => !v)}
          >
            <i />
          </button>
        </div>
        <div className="pref-row">
          <div>
            <strong>刮削成功后回写 .nfo 与海报到原目录</strong>
            <small>默认关闭（不改动用户磁盘）；网盘挂载目录强制禁用</small>
          </div>
          <button
            type="button"
            className="pref-switch"
            role="switch"
            aria-checked={writeNfo}
            aria-label="刮削成功后回写 .nfo 与海报到原目录"
            onClick={() => setWriteNfo((v) => !v)}
          >
            <i />
          </button>
        </div>
        <div className="pref-row">
          <div>
            <strong>保存以上刮削设置</strong>
            <small>密钥通过 Electron safeStorage 加密保存，不写入明文配置</small>
          </div>
          <button type="button" className="pref-primary-btn" disabled={!!busy} onClick={() => void save(false)}>
            {busy === 'save' ? '保存中…' : '保存刮削设置'}
          </button>
        </div>
      </div>

      <h2>后台刮削队列与缓存</h2>
      <div className="pref-group">
        <div className="pref-row">
          <div>
            <strong>刮削进度</strong>
            <small>
              {status
                ? `待处理 ${status.queued} · 进行中 ${status.running} · 已完成 ${status.done} · 失败 ${status.failed}${status.activeTitle ? `（${status.activeTitle}）` : ''}`
                : '正在读取…'}
            </small>
          </div>
          <div className="local-folder-toolbar">
            <button type="button" className="pref-primary-btn" disabled={!!busy || !cfg?.hasKey} onClick={() => void startScrape()}>
              <Sparkles size={14} />
              开始刮削
            </button>
            {status?.active && (
              <>
                <button type="button" className="pref-action" disabled={!!busy} onClick={() => void togglePause()}>
                  {status.paused ? <Play size={14} /> : <Pause size={14} />}
                  {status.paused ? '继续' : '暂停'}
                </button>
                <button type="button" className="pref-action" disabled={!!busy} onClick={() => void cancelScrape()}>
                  <X size={14} />
                  停止
                </button>
              </>
            )}
            {(status?.failed ?? 0) > 0 && (
              <button type="button" className="pref-action" disabled={!!busy} onClick={() => void retryFailed()}>
                <RefreshCw size={14} />
                重试失败项
              </button>
            )}
          </div>
        </div>
        <div className="pref-row">
          <div>
            <strong>本地海报缓存</strong>
            <small>
              当前占用 {formatBytes(cfg?.cacheBytes ?? 0)}{totalActive > 0 ? '（刮削任务运行中）' : ''}
            </small>
          </div>
          <button type="button" className="pref-action" disabled={!!busy || (cfg?.cacheBytes ?? 0) === 0} onClick={() => void clearCache()}>
            <Trash2 size={14} />
            清理缓存
          </button>
        </div>
      </div>
    </>
  )
}
