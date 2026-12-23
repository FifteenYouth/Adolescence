import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  ArrowRight,
  Plus,
  LoaderCircle,
  ChevronLeft,
  ChevronDown,
  FolderOpen,
  Maximize,
  X,
  Minus,
  LockKeyhole,
  UserRound,
  Server,
  Settings2,
} from 'lucide-react'
import { LOCAL_SERVER_ID, idle, type Playback, type Session, type Login, type VideoSettingsSection, type PlayerAppDialogRequest } from '../../shared/types'
import { defaults, type Preferences } from '../../shared/preferences'
import { Library } from './Library'
import { Settings } from './Settings'
import { OpenUrlDialog } from './OpenUrlDialog'
import { ConnectionNotice } from './ConnectionNotice'
import { PlayerHud } from './PlayerHud'
import { applyAppearance, bindThemeSync } from './theme'
import wordmark from '../../../prototype/assets/adolescence-wordmark.svg'
import icon from '../../../prototype/assets/adolescence-128.png'
import './style.css'
import './library.css'
import './theme.css'
import './motion.css'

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
function Connect({ session, change, back }: { session: Session; change: (s: Session) => void; back?: () => void }) {
  const embyServers = session.servers.filter((s) => s.id !== LOCAL_SERVER_ID)
  const [newLogin, setNewLogin] = useState(!embyServers.length)
  const choosing = !newLogin && embyServers.length > 0
  function switchMode(newLogin: boolean) {
    setNewLogin(newLogin)
    show({ success: false, text: '' })
    set(old => ({ ...old, password: '' }))
  }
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
  async function run(action: 'probe' | 'login' | 'local' | 'saved', id?: string) {
    if (busy) return
    wait(id ?? action)
    show({ success: false, text: '' })
    try {
      if (action === 'saved' && id) change(await desktop.select(id))
      else if (action === 'probe') {
        const { url, userAgent, referer } = form
        const name = await desktop.probe({ url, userAgent, referer })
        show({ success: true, text: '已连接到 ' + name })
      } else if (action === 'local') change(await desktop.enterLocal())
      else change(await desktop.login(form))
    } catch (e) {
      show({ success: false, text: message(e) })
    } finally {
      wait('')
    }
  }
  return (
    <main className="connect flex items-center justify-center">
      <section className="glass sheet">
        {(back || (!choosing && embyServers.length > 0)) && (
          <button className="back" disabled={!!busy} onClick={!choosing && embyServers.length ? () => switchMode(false) : back} aria-label="返回">
            <ChevronLeft />
          </button>
        )}
        <Brand />
        <h1>{choosing ? '选择已登录的服务器' : '连接 Emby 服务器'}</h1>
        {choosing ? (
          <div className="saved-login">
            <div className="saved-list">
              {session.servers.filter(s => s.id !== LOCAL_SERVER_ID).map(s => (
                <button key={s.id} disabled={!!busy} onClick={() => run('saved', s.id)}
                  aria-label={`登录 ${s.name} · ${s.username} · ${s.host}`}>
                  <Server />
                  <span className="server-label">
                    <strong className="truncate">{s.name}</strong>
                    <small className="truncate">{s.username} · {s.host}</small>
                  </span>
                  {busy === s.id ? <LoaderCircle className="metadata-spinner" /> :
                    s.id === session.activeServerId ? <small>当前</small> : <ArrowRight />}
                </button>
              ))}
            </div>
            {status.text && <p role="alert" className="error">{status.text}</p>}
            <button className="pill primary" disabled={!!busy} onClick={() => switchMode(true)}>
              <Plus />登录新服务器
            </button>
          </div>
        ) : (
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
        )}
        <button className="local" disabled={!!busy} onClick={() => run('local')}>
          <FolderOpen />
          进入本地媒体库
        </button>
      </section>
    </main>
  )
}

function PlaybackError() {
  const p = usePlayer((s) => s.playback)
  const [retrying, retry] = useState(false)
  const [failure, report] = useState('')
  useEffect(() => report(''), [p.retry])
  if (p.status !== 'failed' || !p.message) return null
  return (
    <div role="alert" className="playback-error flex items-center gap-4">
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
      <button aria-label="关闭错误提示" onClick={() => desktop.control({ action: 'stop' })}>
        <X />
      </button>
    </div>
  )
}
function App() {
  const playing = usePlayer((s) => s.playback.status === 'playing' || s.playback.status === 'paused')
  const [session, set] = useState<Session>()
  const [adding, add] = useState(false)
  const [settings, showSettings] = useState<false | 'appearance' | 'folders' | 'video'>(false)
  const [settingsJump, jumpToSettings] = useState<{ section: VideoSettingsSection; id: number }>()
  const [urlDialog, showUrlDialog] = useState(false)
  const requestedDialog = useRef<PlayerAppDialogRequest | null>(null)
  const appearanceRef = useRef<Preferences>(defaults)
  const server = session?.servers.find((s) => s.id === session.activeServerId)
  const isLocal = session?.activeServerId === LOCAL_SERVER_ID
  const settingsMode: 'emby' | 'local' | 'connect' =
    adding || !session?.activeServerId ? 'connect' : isLocal ? 'local' : 'emby'
  const failed = usePlayer((s) => !!s.playback.retry || !!s.playback.syncFailed)
  useEffect(() => desktop.onPlayerAppDialog?.((request) => {
    requestedDialog.current = request
    // Reuse the normal main-window dialogs; the HUD gets no configuration or URL permissions.
    showUrlDialog(request.kind === 'openUrl')
    const section = request.kind === 'settings' ? request.section : undefined
    jumpToSettings(request.kind === 'settings' && section ? { section, id: request.id } : undefined)
    showSettings(request.kind === 'settings' ? (section ? 'video' : 'appearance') : false)
  }), [])
  function finishDialog(kind: 'openUrl' | 'settings') {
    if (kind === 'openUrl') showUrlDialog(false)
    else { showSettings(false); jumpToSettings(undefined) }
    const request = requestedDialog.current
    if (request?.kind === kind) {
      requestedDialog.current = null
      void desktop.finishPlayerAppDialog(request.id).catch(() => {})
    }
  }
  useEffect(() => {
    let active = true
    void desktop
      .preferences()
      .then((prefs) => {
        if (!active) return
        appearanceRef.current = prefs
        applyAppearance(prefs)
        window.dispatchEvent(new CustomEvent('adolescence-appearance', { detail: prefs }))
      })
      .catch(() => {})
    const unbind = bindThemeSync(() => appearanceRef.current.theme)
    return () => {
      active = false
      unbind()
    }
  }, [])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        showSettings('appearance')
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void desktop.local().catch(() => {})
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
        e.preventDefault()
        showUrlDialog(true)
      }
    }
    window.addEventListener('keydown', key)
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      const files = e.dataTransfer?.files
      if (!files || files.length === 0) return
      e.preventDefault()
      const paths: string[] = []
      for (const file of Array.from(files)) {
        const resolved = desktop.pathForFile ? desktop.pathForFile(file) : (file as File & { path?: string }).path
        if (resolved) paths.push(resolved)
      }
      if (paths.length > 0) void desktop.openPaths(paths).catch(() => {})
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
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
    if (value.activeServerId !== session?.activeServerId || adding) cache.clear()
    set(value)
    add(false)
  }
  return (
    <>
      <WindowBar />
      {server && !isLocal && <ConnectionNotice key={server.id} urgent={failed} library />}
      {(adding || !server) && (
        <button className="open-prefs" title="设置 (Ctrl+,)" onClick={() => showSettings('appearance')}>
          <Settings2 />
          设置
        </button>
      )}
      {settings && (
        <Settings
          close={() => finishDialog('settings')}
          server={server?.name}
          mode={settingsMode}
          initialTab={settings}
          jump={settingsJump}
          onAppearanceChanged={(current) => { appearanceRef.current = current }}
        />
      )}
      {session &&
        (adding || !session.activeServerId ? (
          <Connect session={session} change={change} back={adding ? () => add(false) : undefined} />
        ) : (
          <Library
            openSettings={(tab) => showSettings(tab === 'folders' ? 'folders' : 'appearance')}
            playing={playing}
            brand={<Brand />}
            key={session.activeServerId}
            session={session}
            change={change}
            add={() => add(true)}
          />
        ))}
      <PlaybackError />
      {urlDialog && <OpenUrlDialog close={() => finishDialog('openUrl')} />}
    </>
  )
}
if (!isPlayerMode) applyAppearance(defaults)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cache}>{isPlayerMode ? <PlayerHud /> : <App />}</QueryClientProvider>,
)
