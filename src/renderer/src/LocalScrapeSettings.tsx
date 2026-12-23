import { useEffect, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, Pause, Play, RefreshCw, Sparkles, Trash2, X } from 'lucide-react'
import { LOCAL_SERVER_ID, type LocalScrapeConfig, type LocalScrapeConfigUpdate } from '../../shared/types'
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

const configKey = ['local-scrape-config'] as const
type PublicPatch = Omit<LocalScrapeConfigUpdate, 'apiKey' | 'clearKey'>

// Serialize sparse writes across tab switches/reopens. The visible cache may be
// optimistic, but old polling responses must not replace newer user selections.
// Never put the password draft (or a key-bearing mutation) in the query cache.
let writes: Promise<void> = Promise.resolve()
let failures = 0
let revision = 0
let confirmed: LocalScrapeConfig | undefined

export async function flushScrapeSettings() {
  const since = failures
  let current: Promise<void>
  do { current = writes; await current } while (current !== writes)
  return since === failures
}
const pending = new Set<PublicPatch>()

function persistConfig(qc: QueryClient, input: LocalScrapeConfigUpdate) {
  const { apiKey, clearKey, ...patch } = input
  if (!pending.size) confirmed = qc.getQueryData<LocalScrapeConfig>(configKey) ?? confirmed
  revision++
  void qc.cancelQueries({ queryKey: configKey })
  pending.add(patch)
  qc.setQueryData<LocalScrapeConfig>(configKey, (old) => old && { ...old, ...patch })
  const operation = writes.then(async () => {
    try {
      const saved = await window.desktop.localSaveScrapeConfig(input)
      confirmed = saved
      pending.delete(patch)
      qc.setQueryData<LocalScrapeConfig>(configKey, { ...saved, ...Object.assign({}, ...pending) })
    } catch {
      failures++
      pending.delete(patch)
      // Fetch persisted values, preserving later edits that are still queued.
      try {
        confirmed = await window.desktop.localScrapeConfig()
      } catch {
        // Fall back to the last confirmed state; the invalidation retries the read.
      }
      if (confirmed) qc.setQueryData<LocalScrapeConfig>(configKey, { ...confirmed, ...Object.assign({}, ...pending) })
      throw new Error('设置未保存，请重试。')
    }
  })
  writes = operation.catch(() => {})
  return operation.finally(() => {
    // Do not await this refetch inside the serialized writer.
    void qc.invalidateQueries({ queryKey: configKey })
    void qc.invalidateQueries({ queryKey: ['local-folders'] })
    void qc.invalidateQueries({ queryKey: ['catalog', LOCAL_SERVER_ID] })
  })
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

  const cfgQuery = useQuery({
    queryKey: configKey,
    queryFn: async () => {
      await writes
      const at = revision
      const result = await window.desktop.localScrapeConfig()
      if (!pending.size && at === revision) confirmed = result
      return result
    },
    refetchInterval: (q) => (q.state.data?.status.active ? 1500 : false),
  })

  const cfg = cfgQuery.data

  useEffect(() => {
    if (!cfg) return
    void qc.invalidateQueries({ queryKey: ['catalog', LOCAL_SERVER_ID] })
  }, [cfg?.status.done, qc])

  const language = cfg?.language ?? 'zh-CN'
  const readNfo = cfg?.readNfo ?? true
  const writeNfo = cfg?.writeNfo ?? false

  function changeConfig(patch: PublicPatch) {
    if (!cfg) return
    warn('')
    notify('')
    void persistConfig(qc, patch).catch(() => warn('刮削设置未保存，请重试。'))
  }

  function commitUrl(key: 'baseUrl' | 'imageBaseUrl', field: HTMLInputElement) {
    if (!cfg) return
    const value = field.value.trim()
    if (value === cfg[key]) { field.value = value; return }
    const url = URL.parse(value)
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || value.length > 512) {
      field.value = cfg[key]
      warn('请输入有效的 HTTP 或 HTTPS 基地址，不含用户名、密码、查询参数或片段。')
      return
    }
    field.value = value
    changeConfig({ [key]: value })
  }

  async function refreshAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['local-scrape-config'] }),
      qc.invalidateQueries({ queryKey: ['local-folders'] }),
      qc.invalidateQueries({ queryKey: ['catalog', LOCAL_SERVER_ID] }),
    ])
  }

  async function saveKey(clear = false) {
    if (busy || !cfg || (!clear && !apiKeyInput.trim())) return
    const input = apiKeyInput.trim()
    if (!clear && input.length > 256) {
      warn('TMDB API Key 过长。')
      return
    }
    warn('')
    notify('')
    setBusy('save')
    try {
      await persistConfig(qc, clear ? { clearKey: true } : { apiKey: input })
      setApiKeyInput('')
      notify(clear ? '已清除 TMDB API Key' : 'TMDB API Key 已加密保存')
    } catch {
      warn(clear ? '清除 TMDB API Key 失败，请重试。' : 'TMDB API Key 未保存，请重试。')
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
      await writes
      await window.desktop.localTestTmdb()
      notify('TMDB 连接测试成功')
    } catch (e) {
      warn('TMDB 连接测试失败，请检查已保存的密钥和连接配置。')
    } finally {
      setBusy('')
    }
  }

  async function startScrape() {
    if (busy) return
    warn('')
    setBusy('start')
    try {
      await writes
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
              {cfg?.hasKey ? '已加密保存在本机（不会导出密钥）；输入新密钥后点击右侧保存' : '输入 v3 API Key 并点击右侧保存，即可启用自动刮削、识别与在线海报'}
            </small>
          </div>
          <div className="scrape-input-row">
            <input
              type="password"
              aria-label="TMDB API Key"
              disabled={!cfg || busy === 'save'}
              className="scrape-input"
              autoComplete="off"
              placeholder={cfg?.hasKey ? '••••••••（留空保留现有密钥）' : '输入 TMDB v3 API Key'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <button type="button" className="pref-primary-btn" disabled={!cfg || !!busy || !apiKeyInput.trim()} onClick={() => void saveKey()}>
              {busy === 'save' ? '保存中…' : '保存'}
            </button>
            {cfg?.hasKey && (
              <button type="button" className="pref-action" disabled={!!busy} onClick={() => void saveKey(true)}>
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
            aria-label="API 基地址（反代域名）"
            disabled={!cfg}
            key={cfg?.baseUrl}
            defaultValue={cfg?.baseUrl ?? ''}
            onBlur={(e) => commitUrl('baseUrl', e.currentTarget)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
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
            aria-label="图片基地址"
            disabled={!cfg}
            key={cfg?.imageBaseUrl}
            defaultValue={cfg?.imageBaseUrl ?? ''}
            onBlur={(e) => commitUrl('imageBaseUrl', e.currentTarget)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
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
              change={(language) => changeConfig({ language })}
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
            disabled={!cfg}
            onClick={() => changeConfig({ readNfo: !readNfo })}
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
            disabled={!cfg}
            onClick={() => changeConfig({ writeNfo: !writeNfo })}
          >
            <i />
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
