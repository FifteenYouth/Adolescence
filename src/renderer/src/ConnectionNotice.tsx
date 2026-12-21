import { useQueryClient } from '@tanstack/react-query'
import { WifiOff, Wifi } from 'lucide-react'
import { useEffect, useState, useCallback, useRef } from 'react'

type Status = 'ok' | 'offline' | 'unreachable' | 'restored'
export function ConnectionNotice({ urgent, library = false }: { urgent: boolean; library?: boolean }) {
  const cache = useQueryClient()
  const [status, set] = useState<Status>(navigator.onLine ? 'ok' : 'offline')
  const [busy, checking] = useState(false)
  const down = status === 'offline' || status === 'unreachable'
  const generation = useRef(0)
  const check = useCallback(async () => {
    const seq = ++generation.current
    checking(true)
    const ok = await window.desktop.checkConnection().catch(() => false)
    if (seq !== generation.current) return
    checking(false)
    if (!ok) set(navigator.onLine ? 'unreachable' : 'offline')
    else set((old) => (old === 'ok' ? 'ok' : 'restored'))
  }, [])
  useEffect(() => {
    function offline() {
      generation.current++
      checking(false)
      set('offline')
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', check)
    window.addEventListener('check-emby', check)
    const unsub = cache.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') void check()
    })
    return () => {
      generation.current++
      unsub()
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', check)
      window.removeEventListener('check-emby', check)
    }
  }, [check, cache])
  useEffect(() => {
    if (status !== 'restored') return
    if (library)
      void cache.invalidateQueries({
        predicate: (q) => ['catalog', 'detail', 'episodes', 'image'].includes(String(q.queryKey[0])),
      })
    const timer = setTimeout(() => set('ok'), 2300)
    return () => clearTimeout(timer)
  }, [status, cache, library])
  useEffect(() => {
    if (!urgent || down) return
    const timer = setTimeout(check, library ? 0 : 1800)
    return () => clearTimeout(timer)
  }, [urgent, down, check, library])
  useEffect(() => {
    if (!down && !library && !urgent) return
    const timer = setInterval(
      () => {
        if (down || urgent || !document.hidden) void check()
      },
      down ? 8000 : urgent ? 15000 : 60000,
    )
    return () => clearInterval(timer)
  }, [check, down, urgent, library])
  if (status === 'ok') return null
  return (
    <div className="network-notice" role="status">
      {down ? (
        <>
          <WifiOff />
          {status === 'offline' ? '网络已断开' : '无法连接 Emby 服务器'}
          <button disabled={busy} onClick={check}>
            {busy ? '检测中…' : '重新检测'}
          </button>
        </>
      ) : (
        <>
          <Wifi />
          连接已恢复
        </>
      )}
    </div>
  )
}
