import { useEffect, useRef, useState } from 'react'
import { Link2, X } from 'lucide-react'

export function OpenUrlDialog({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState('')
  const [userAgent, setUserAgent] = useState('')
  const [referer, setReferer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    ref.current?.showModal()
    navigator.clipboard
      ?.readText()
      .then((txt) => {
        const t = txt.trim()
        if (/^https?:\/\//i.test(t)) setUrl((cur) => cur || t)
      })
      .catch(() => {})
  }, [])

  async function submit() {
    if (busy) return
    setError('')
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) {
      setError('请输入以 http:// 或 https:// 开头的直链地址。')
      return
    }
    setBusy(true)
    try {
      await window.desktop.openStreamUrl({
        url: trimmed,
        userAgent: userAgent.trim() || undefined,
        referer: referer.trim() || undefined,
      })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : '打开直链失败。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={ref}
      className="url-dialog"
      aria-label="打开网络直链"
      onCancel={(e) => { e.preventDefault(); close() }}
      onClick={(e) => { if (e.target === e.currentTarget) close() }}
    >
      <div className="url-dialog-card">
        <header>
          <strong><Link2 size={15} /> 打开网络直链</strong>
          <button type="button" aria-label="关闭" onClick={close}><X size={16} /></button>
        </header>
        <div className="url-dialog-body">
          <label>
            <span>视频直链（HTTP / HTTPS / WebDAV / HLS）</span>
            <input
              type="url"
              className="scrape-input"
              autoFocus
              placeholder="https://example.com/video.m3u8"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void submit() }}
            />
          </label>
          <label>
            <span>User-Agent（可选）</span>
            <input
              type="text"
              className="scrape-input"
              placeholder="留空使用默认"
              value={userAgent}
              onChange={(e) => setUserAgent(e.target.value)}
            />
          </label>
          <label>
            <span>Referer（可选）</span>
            <input
              type="url"
              className="scrape-input"
              placeholder="留空不发送"
              value={referer}
              onChange={(e) => setReferer(e.target.value)}
            />
          </label>
          {error && <small className="pref-error">{error}</small>}
        </div>
        <footer>
          <button type="button" onClick={close}>取消</button>
          <button type="button" className="pref-primary-btn" disabled={busy} onClick={() => void submit()}>
            {busy ? '正在打开…' : '立即播放'}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
