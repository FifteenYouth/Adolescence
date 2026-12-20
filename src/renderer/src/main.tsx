import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  FolderOpen,
  House,
  LibraryBig,
  Search,
  RefreshCw,
  Film,
  Play,
  Pause,
  Square,
  Maximize,
  Languages,
  Captions,
  Plus,
  Trash2,
  X,
  Minus,
  LockKeyhole,
  UserRound,
  Server,
  Settings2,
  Check,
  PictureInPicture2,
} from 'lucide-react'
import { idle, type Playback, type Session, type Login, type Movie } from '../../shared/types'
import { DetailView } from './DetailView'
import { PlayerHud } from './PlayerHud'
import wordmark from '../../../prototype/assets/adolescence-wordmark.svg'
import icon from '../../../prototype/assets/adolescence-128.png'
import home from '../../../prototype/assets/home-wordmark.svg'
import './style.css'

const desktop = window.desktop
const isPlayerMode = new URLSearchParams(window.location.search).get('mode') === 'player'
const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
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
function epShortCode(item: Movie) {
  if (item.episodeNumber === undefined) return ''
  const s = item.seasonNumber !== undefined ? 'S' + String(item.seasonNumber).padStart(2, '0') : ''
  return s + 'E' + String(item.episodeNumber).padStart(2, '0')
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

function Card({
  item,
  server,
  onOpen,
  onPlay,
  onTogglePlayed,
}: {
  item: Movie
  server: string
  onOpen: () => void
  onPlay: () => void
  onTogglePlayed: () => void
}) {
  const { data } = useQuery({
    queryKey: ['image', server, item.id, item.image],
    enabled: !!item.image,
    staleTime: 300000,
    queryFn: () => desktop.image({ server, id: item.id, type: item.image! }),
  })
  const watching = item.duration > item.resume && item.resume > 0
  const isSeries = item.type === 'Series'
  const displayTitle =
    item.type === 'Episode' && item.seriesName ? item.seriesName : item.title
  const metaText = watching
    ? [
        item.type === 'Episode' ? epShortCode(item) : null,
        '剩余 ' + Math.ceil((item.duration - item.resume) / 60) + ' 分钟',
      ]
        .filter(Boolean)
        .join(' · ')
    : [
        item.year,
        isSeries ? '剧集' : item.type === 'Episode' ? epShortCode(item) : null,
        !isSeries && item.duration ? Math.ceil(item.duration / 60) + ' 分钟' : null,
      ]
        .filter(Boolean)
        .join(' · ')
  return (
    <article className="card">
      <div className="card-surface">
        <button type="button" className="card-main" onClick={onOpen} aria-label={displayTitle}>
          <span className="frame">
            {data ? <img src={data} alt="" /> : <Film size={28} />}
            {item.played && (
              <span className="badge-watched" aria-label="已看过">
                <Check size={12} strokeWidth={2.8} />
              </span>
            )}
            {isSeries && !item.played && item.unplayedCount !== undefined && item.unplayedCount > 0 && (
              <span className="badge-count">{item.unplayedCount}</span>
            )}
            {watching && <progress value={item.resume} max={item.duration} />}
          </span>
        </button>
        <div className="card-hover-actions">
          <button
            type="button"
            className="card-play-btn"
            aria-label={`播放 ${displayTitle}`}
            title="播放"
            onClick={(e) => {
              e.stopPropagation()
              onPlay()
            }}
          >
            <Play size={14} fill="currentColor" />
          </button>
          <button
            type="button"
            className={`card-watch-btn ${item.played ? 'is-played' : ''}`}
            aria-label={item.played ? '标记为未看' : '标为已看'}
            title={item.played ? '标记为未看' : '标为已看'}
            onClick={(e) => {
              e.stopPropagation()
              onTogglePlayed()
            }}
          >
            <Check size={13} strokeWidth={2.6} />
          </button>
        </div>
      </div>
      <button type="button" className="card-caption" onClick={onOpen}>
        <strong className="truncate">{displayTitle}</strong>
        <small>{metaText}</small>
      </button>
    </article>
  )
}

function Library({
  session,
  change,
  add,
}: {
  session: Session
  change: (s: Session) => void
  add: () => void
}) {
  const qc = useQueryClient()
  const active = session.activeServerId!
  const [library, choose] = useState('')
  const [selectedId, selectItem] = useState<string | null>(null)
  const [offset, page] = useState(0)
  const [search, find] = useState('')
  const [text, type] = useState('')
  const [error, warn] = useState('')
  const [pending, loading] = useState(false)
  const [confirm, ask] = useState(false)
  const query = useQuery({
    queryKey: ['catalog', active, library, search, offset],
    queryFn: () => desktop.browse({ library, search, offset }),
  })
  const data = query.data
  async function perform(work: () => Promise<unknown>) {
    if (pending) return
    loading(true)
    warn('')
    try {
      await work()
    } catch (e) {
      warn(message(e))
    } finally {
      loading(false)
    }
  }
  const open = (id: string) => {
    choose(id)
    selectItem(null)
    page(0)
    find('')
    type('')
  }
  const togglePlayed = (item: Movie) =>
    void perform(async () => {
      await desktop.setPlayed({ id: item.id, played: !item.played })
      await qc.invalidateQueries({ queryKey: ['catalog'] })
    })
  const cards = (items: Movie[]) => (
    <div className="cards grid">
      {items.map((item) => (
        <Card
          key={item.id}
          server={active}
          item={item}
          onOpen={() => {
            warn('')
            selectItem(item.type === 'Episode' && item.seriesId ? item.seriesId : item.id)
          }}
          onPlay={() => void perform(() => desktop.play(item.id))}
          onTogglePlayed={() => togglePlayed(item)}
        />
      ))}
    </div>
  )
  return (
    <main className="library flex">
      <aside className="glass flex flex-col">
        <Brand />
        <button className={!library && !selectedId ? 'chosen' : ''} onClick={() => open('')}>
          <House />
          首页
        </button>
        <small>媒体库</small>
        <div className="views flex-1 overflow-auto">
          {data?.views.map((v) => (
            <button
              key={v.id}
              className={v.id === library && !selectedId ? 'chosen' : ''}
              onClick={() => open(v.id)}
            >
              <LibraryBig />
              <span className="truncate">{v.name}</span>
            </button>
          ))}
        </div>
        <button onClick={() => perform(() => desktop.local())}>
          <FolderOpen />
          打开本地视频
        </button>
        <button onClick={add}>
          <Plus />
          添加服务器
        </button>
        <div className="accounts flex items-center">
          <select
            aria-label="当前服务器"
            value={active}
            onChange={(e) => perform(() => desktop.select(e.target.value).then(change))}
          >
            {session.servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.username}
              </option>
            ))}
          </select>
          <button aria-label="移除账号" onClick={() => ask(!confirm)}>
            <Trash2 />
          </button>
        </div>
        {confirm && (
          <button className="error" onClick={() => perform(() => desktop.remove(active).then(change))}>
            确认移除此本地账号
          </button>
        )}
      </aside>
      <section className={`content flex-1 min-w-0 overflow-auto ${selectedId ? 'is-detail' : ''}`}>
        {selectedId ? (
          <>
            {error && (
              <p className="error detail-err" role="alert">
                {error}
              </p>
            )}
            <DetailView
              id={selectedId}
              server={active}
              onBack={() => selectItem(null)}
              onPlay={(itemId, fromStart) =>
                void perform(() => desktop.play({ id: itemId, fromStart }))
              }
              onError={warn}
            />
          </>
        ) : (
          <>
            <div className="toolbar flex items-center gap-4">
              {library ? (
                <h1 className="truncate">{data?.views.find((v) => v.id === library)?.name}</h1>
              ) : (
                <img src={home} width="50" alt="首页" />
              )}
              <button className="ml-auto" aria-label="刷新" onClick={() => query.refetch()}>
                <RefreshCw />
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  find(text.trim())
                  page(0)
                }}
              >
                <label>
                  <Search />
                  <input
                    type="search"
                    aria-label="搜索"
                    placeholder="搜索片名"
                    value={text}
                    onChange={(e) => {
                      type(e.target.value)
                      if (!e.target.value) {
                        find('')
                        page(0)
                      }
                    }}
                  />
                </label>
              </form>
            </div>
            {pending && <p>正在准备…</p>}
            {(error || query.error) && (
              <p className="error" role="alert">
                {error || message(query.error)}
              </p>
            )}
            {query.isLoading && <p>正在读取片库…</p>}
            {data && (
              <>
                {!!data.resume.length && (
                  <>
                    <h2>继续观看</h2>
                    {cards(data.resume)}
                  </>
                )}
                <div className="flex items-center gap-2">
                  <h2>{search ? '搜索结果' : library ? '全部视频' : '最近添加'}</h2>
                  {data.total > 24 && (
                    <>
                      <button
                        className="ml-auto"
                        disabled={!offset}
                        aria-label="上一页"
                        onClick={() => page(offset - 24)}
                      >
                        <ChevronLeft />
                      </button>
                      <small>
                        {offset / 24 + 1} / {Math.ceil(data.total / 24)}
                      </small>
                      <button
                        disabled={offset + 24 >= data.total}
                        aria-label="下一页"
                        onClick={() => page(offset + 24)}
                      >
                        <ChevronRight />
                      </button>
                    </>
                  )}
                </div>
                {cards(data.items)}
                {!data.items.length && (
                  <p>{search ? '未找到匹配的视频。' : '当前片库没有可播放的视频。'}</p>
                )}
              </>
            )}
          </>
        )}
      </section>
    </main>
  )
}
function Transport() {
  const p = usePlayer((s) => s.playback)
  const [drag, set] = useState<number>()
  if (p.status === 'idle') return null
  const paused = p.status === 'paused'
  return (
    <div className="transport flex items-center gap-4" data-state={p.status}>
      {p.message ? (
        <span>{p.message}</span>
      ) : (
        <>
          <div className="track">
            <strong className="truncate block">{p.title}</strong>
            <small>
              {[p.status === 'loading' ? '正在打开…' : clock(p.time), p.decoder, p.subtitle]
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
          <input
            type="range"
            aria-label="进度"
            min={0}
            max={p.duration || 1}
            value={drag ?? p.time}
            step=".1"
            onChange={(e) => set(+e.target.value)}
            onPointerUp={(e) => {
              void desktop.control({ action: 'seek', time: +e.currentTarget.value })
              set(undefined)
            }}
            onKeyUp={(e) => {
              void desktop.control({ action: 'seek', time: +e.currentTarget.value })
              set(undefined)
            }}
          />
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
  const [session, set] = useState<Session>()
  const [adding, add] = useState(false)
  useEffect(() => {
    void desktop.session().then(set)
    return desktop.subscribe((playback) => {
      if (playback.status === 'idle' && usePlayer.getState().playback.status !== 'idle') {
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
      {session &&
        (adding || !session.activeServerId ? (
          <Connect change={change} back={adding ? () => add(false) : undefined} />
        ) : (
          <Library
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
