import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  ArrowRight,
  ChevronLeft,
  ChevronDown,
  FolderOpen,
  Play,
  Pause,
  Square,
  Maximize,
  Languages,
  Captions,
  X,
  Minus,
  LockKeyhole,
  UserRound,
  Server,
  Settings2,
  PictureInPicture2,
} from 'lucide-react'
import { idle, type Playback, type Session, type Login } from '../../shared/types'
import { Library } from './Library'
import { Settings } from './Settings'
import { ConnectionNotice } from './ConnectionNotice'
import { useTimeline } from './useTimeline'
import { PlayerHud } from './PlayerHud'
import wordmark from '../../../prototype/assets/adolescence-wordmark.svg'
import icon from '../../../prototype/assets/adolescence-128.png'
import './style.css'
import './library.css'

const desktop = window.desktop
const isPlayerMode = new URLSearchParams(window.location.search).get('mode') === 'player'
const cache = new QueryClient({
  // IPC can reach a local Emby server even when Chromium considers the device offline.
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } },
})
const usePlayer = create<{ playback: Playback }>(() => ({ playback: idle }))
function message(error: unknown) {
  return error instanceof Error ? error.message : '操作未完成。'
}
function clock(n: number) {
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n % 60)]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
}
function Brand() {
  return (
    <div className="brand flex items-center gap-3">
      <img width="44" src={icon} alt="" />
      <img width="176" src={wordmark} alt="Adolescence" />
    </div>
  )
}
function WindowBar() {
  return (
    <header className="drag">
      <div className="lights flex">
        <button aria-label="关闭" onClick={() => desktop.window('close')}>
          <X />
        </button>
        <button aria-label="最小化" onClick={() => desktop.window('minimize')}>
          <Minus />
        </button>
        <button aria-label="最大化" onClick={() => desktop.window('maximize')}>
          <Maximize />
        </button>
      </div>
    </header>
  )
}
function Connect({ change, back }: { change: (s: Session) => void; back?: () => void }) {
  const [form, set] = useState<Login>({
    url: '',
    username: '',
    password: '',
    userAgent: '',
    referer: '',
  })
  const [status, show] = useState({ success: false, text: '' })
  const [busy, wait] = useState('')
  const field = (name: keyof Login) => ({
    value: form[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      set({ ...form, [name]: e.target.value })
      show({ success: false, text: '' })
    },
  })
  async function run(action: 'probe' | 'login' | 'local') {
    wait(action)
    show({ success: false, text: '' })
    try {
      if (action === 'probe') {
        const { url, userAgent, referer } = form
        const name = await desktop.probe({ url, userAgent, referer })
        show({ success: true, text: '已连接到 ' + name })
      } else if (action === 'local') await desktop.local()
      else change(await desktop.login(form))
    } catch (e) {
      show({ success: false, text: message(e) })
    } finally {
      wait('')
    }
  }
  return (
    <main className="connect flex items-center justify-end">
      <div className="caption">
        <span>ALPINE DAWN</span>
        <h2>孤峰黎明</h2>
      </div>
      <section className="glass sheet">
        {back && (
          <button className="back" onClick={back} aria-label="返回">
            <ChevronLeft />
          </button>
        )}
        <Brand />
        <h1>连接 Emby 服务器</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void run('login')
          }}
        >
          <label>
            <Server />
            <input
              aria-label="服务器地址"
              type="url"
              placeholder="https://emby.example.com"
              required
              {...field('url')}
            />
          </label>
          <div className="pair">
            <label>
              <UserRound />
              <input
                aria-label="用户名"
                placeholder="用户名"
                autoComplete="username"
                required
                {...field('username')}
              />
            </label>
            <label>
              <LockKeyhole />
              <input
                aria-label="密码"
                placeholder="密码"
                autoComplete="current-password"
                type="password"
                {...field('password')}
              />
            </label>
          </div>
          <details>
            <summary>
              <Settings2 />
              网络设置
              <ChevronDown />
            </summary>
            <label>
              <input aria-label="User-Agent" placeholder="User-Agent（可选）" {...field('userAgent')} />
            </label>
            <label>
              <input
                aria-label="Referer"
                type="url"
                placeholder="Referer（可选）"
                {...field('referer')}
              />
            </label>
          </details>
          {status.text && (
            <p role="status" className={status.success ? 'ok' : 'error'}>
              {status.text}
            </p>
          )}
          <div className="actions flex gap-3">
            <button
              className="pill"
              type="button"
              disabled={!!busy || !form.url}
              onClick={() => run('probe')}
            >
              {busy === 'probe' ? '正在测试…' : '测试连接'}
            </button>
            <button className="pill primary" disabled={!!busy}>
              {busy === 'login' ? '正在登录…' : '登录'}
              <ArrowRight />
            </button>
          </div>
        </form>
        <button className="local" disabled={!!busy} onClick={() => run('local')}>
          <FolderOpen />
          打开本地视频
        </button>
      </section>
    </main>
  )
}

function Transport() {
  const p = usePlayer((s) => s.playback)
  const [retrying, retry] = useState(false)
  const [failure, report] = useState('')
  useEffect(() => report(''), [p.retry])
  const { slider, position } = useTimeline(p)
  if (p.status === 'idle') return null
  const paused = p.status === 'paused'
  return (
    <div className="transport flex items-center gap-4" data-state={p.status}>
      {p.message ? (
        <>
          <span>{failure || p.message}</span>
          {p.retry && (
            <button
              disabled={retrying}
              onClick={async () => {
                if (!p.retry) return
                retry(true)
                try {
                  await desktop.play(p.retry)
                } catch (e) {
                  report(message(e))
                  window.dispatchEvent(new Event('check-emby'))
                } finally {
                  retry(false)
                }
              }}
            >
              {retrying ? '正在重试…' : '重试播放'}
            </button>
          )}
        </>
      ) : (
        <>
          <div className="track">
            <strong className="truncate block">
              {[p.title, p.subTitle].filter(Boolean).join(' · ')}
            </strong>
            <small>
              {[
                p.status === 'loading'
                  ? p.loadingText || '正在打开…'
                  : p.buffering
                    ? '正在缓冲…'
                    : clock(position),
                p.decoder,
                p.subtitle,
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          <button
            aria-label={paused ? '继续' : '暂停'}
            onClick={() => desktop.control({ action: 'pause' })}
          >
            {paused ? <Play /> : <Pause />}
          </button>
          <input {...slider} title="按住 Shift 精确定位" />
          <button aria-label="音轨" onClick={() => desktop.control({ action: 'audio' })}>
            <Languages />
          </button>
          <button aria-label="字幕" onClick={() => desktop.control({ action: 'subtitle' })}>
            <Captions />
          </button>
          <button
            aria-label="回到播放器"
            title="回到播放器"
            onClick={() => desktop.control({ action: 'focus' })}
          >
            <PictureInPicture2 />
          </button>
          <button aria-label="全屏" onClick={() => desktop.control({ action: 'fullscreen' })}>
            <Maximize />
          </button>
        </>
      )}
      <button aria-label="停止" onClick={() => desktop.control({ action: 'stop' })}>
        {p.message ? <X /> : <Square />}
      </button>
    </div>
  )
}
function App() {
  const playing = usePlayer((s) => s.playback.status === 'playing' || s.playback.status === 'paused')
  const [session, set] = useState<Session>()
  const [adding, add] = useState(false)
  const [settings, showSettings] = useState(false)
  const server = session?.servers.find((s) => s.id === session.activeServerId)
  const failed = usePlayer((s) => !!s.playback.retry || !!s.playback.syncFailed)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        showSettings(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    void desktop.session().then(set)
    return desktop.subscribe((playback) => {
      const previous = usePlayer.getState().playback
      if (
        (playback.status === 'idle' && previous.status !== 'idle') ||
        (previous.itemId && playback.itemId !== previous.itemId)
      ) {
        void cache.invalidateQueries({ queryKey: ['catalog'] })
        void cache.invalidateQueries({ queryKey: ['detail'] })
        void cache.invalidateQueries({ queryKey: ['episodes'] })
      }
      usePlayer.setState({ playback })
    })
  }, [])
  function change(value: Session) {
    cache.clear()
    set(value)
    add(false)
  }
  return (
    <>
      <WindowBar />
      {server && <ConnectionNotice key={server.id} urgent={failed} library />}
      {(adding || !server) && (
        <button className="open-prefs" title="设置 (Ctrl+,)" onClick={() => showSettings(true)}>
          <Settings2 />
          设置
        </button>
      )}
      {settings && <Settings close={() => showSettings(false)} server={server?.name} />}
      {session &&
        (adding || !session.activeServerId ? (
          <Connect change={change} back={adding ? () => add(false) : undefined} />
        ) : (
          <Library
            openSettings={() => showSettings(true)}
            playing={playing}
            brand={<Brand />}
            key={session.activeServerId}
            session={session}
            change={change}
            add={() => add(true)}
          />
        ))}
      <Transport />
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cache}>{isPlayerMode ? <PlayerHud /> : <App />}</QueryClientProvider>,
)
