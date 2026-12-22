import { useEffect, useState, useRef, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Film,
  Folder,
  FolderOpen,
  Heart,
  History,
  House,
  LayoutGrid,
  LibraryBig,
  PanelLeft,
  PictureInPicture2,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Tv,
  X,
} from 'lucide-react'
import { LOCAL_SERVER_ID, type LibraryView, type Movie, type Session } from '../../shared/types'
import type { Preferences, ShelfArtworkPref } from '../../shared/preferences'
import { ChoiceMenu } from './ChoiceMenu'
import { DetailView } from './DetailView'
import { Home, type Layout } from './Home'
import { RemovalDialog } from './RemovalDialog'
import { LibraryAdmin } from './LibraryAdmin'
import { Wall, type Section } from './Wall'
import type { Actions } from './MediaCard'
import homeArt from '../../../prototype/assets/home-wordmark.svg'

type Route = Section | { label: string; mode: 'admin'; library: string; search: string }

const desktop = window.desktop
const home: Section = { label: '首页', mode: 'home', library: '', search: '' }
const collection: Section = { ...home, label: '全部片库', mode: 'library' }
const links: [Section, typeof House][] = [
  [home, House],
  [{ ...home, label: '我的收藏', mode: 'favorites' }, Heart],
  [{ ...home, label: '播放记录', mode: 'history' }, History],
]
const layouts = { wide: '沉浸大图', split: '图文并排', compact: '仅片架' }
const layoutKeys = Object.keys(layouts) as Layout[]

function LayoutGlyph({ layout }: { layout: Layout }) {
  return (
    <svg aria-hidden="true" width="22" height="18" viewBox="0 0 24 20" fill="currentColor">
      {layout === 'compact' ? (
        <g>
          {[1, 9, 17].map((x) => (
            <rect key={x} x={x} y="1" width="6" height="8" rx="1.45" />
          ))}
        </g>
      ) : (
        <>
          <rect
            x="1.7"
            y="1.7"
            width="20.6"
            height="10.6"
            rx="2.2"
            stroke="currentColor"
            strokeWidth="1.4"
            fill="none"
          />
          <path d="M3 11.6V10l3-3a1 1 0 0 1 1.4 0L9 8.5l2-2a1 1 0 0 1 1.4 0l.6.6v4.5Z" opacity=".65" />
          <circle cx="5.5" cy="5" r="1.15" />
          {layout === 'split' ? (
            <path
              d="M13 2v10m2.5-6.5h4.3m-4.3 3h3"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          ) : (
            <path d="M13 7.1l1.4 1.4 2.2-2.2a1 1 0 0 1 1.4 0l3 3v2.3h-8Z" opacity=".65" />
          )}
        </>
      )}
      {[1, 9, 17].map((x) => (
        <rect
          key={x}
          x={x}
          y={layout === 'compact' ? 11 : 15}
          width="6"
          height={layout === 'compact' ? 8 : 4}
          rx="1.3"
        />
      ))}
    </svg>
  )
}

function LayoutMenu({ layout, change }: { layout: Layout; change: (value: Layout) => void }) {
  return (
    <ChoiceMenu
      name="layout"
      label="首页布局"
      title={'首页布局 · ' + layouts[layout]}
      value={layout}
      options={layoutKeys.map((value) => ({
        value,
        content: (
          <>
            <LayoutGlyph layout={value} />
            {layouts[value]}
          </>
        ),
      }))}
      change={(next) => {
        change(next)
        localStorage.setItem('home-layout', next)
        void desktop
          .preferences()
          .then((p) => (p.homeLayout === next ? p : desktop.savePreferences({ ...p, homeLayout: next })))
          .catch(() => {})
      }}
    >
      <LayoutGlyph layout={layout} />
    </ChoiceMenu>
  )
}
const saved = () => {
  const value = localStorage.getItem('home-layout')
  return value === 'split' || value === 'compact' ? value : 'wide'
}

export function Library({
  openSettings,
  session,
  change,
  add,
  brand,
  playing,
}: {
  session: Session
  openSettings: (tab?: 'appearance' | 'folders') => void
  change: (s: Session) => void
  add: () => void
  brand: ReactNode
  playing: boolean
}) {
  const active = session.activeServerId!
  const isLocal = active === LOCAL_SERVER_ID
  const qc = useQueryClient()
  const [layout, setLayout] = useState<Layout>(saved)
  const [poster, setPoster] = useState(() => localStorage.getItem('home-artwork') !== 'backdrop')
  const [art, tint] = useState('')
  const [collapsed, collapse] = useState(false)
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set())
  const [routes, history] = useState<Route[]>([home])
  const [index, go] = useState(0)
  const [selected, select] = useState('')
  const [text, type] = useState('')
  const [error, warn] = useState('')
  const [pending, loading] = useState(false)
  const [added, setAdded] = useState('')
  useEffect(() => {
    if (!added) return
    const timer = setTimeout(() => setAdded(''), 2200)
    return () => clearTimeout(timer)
  }, [added])
  useEffect(() => {
    let active = true
    function onAppearance(e: Event) {
      const detail = (e as CustomEvent<Partial<Preferences>>).detail
      if (!detail) return
      if (
        detail.homeLayout === 'wide' ||
        detail.homeLayout === 'split' ||
        detail.homeLayout === 'compact'
      ) {
        setLayout(detail.homeLayout)
      }
      if (detail.shelfArtwork === 'poster' || detail.shelfArtwork === 'backdrop') {
        setPoster(detail.shelfArtwork === 'poster')
      }
    }
    window.addEventListener('adolescence-appearance', onAppearance)
    return () => {
      active = false
      window.removeEventListener('adolescence-appearance', onAppearance)
    }
  }, [])
  const account = session.servers.find(s => s.id === active)!
  const [removing, ask] = useState<Session['servers'][number] | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const route = routes[index]
  const isHome = route.mode === 'home'
  const isAdmin = route.mode === 'admin'
  const homeQuery = useQuery({
    queryKey: ['catalog', active, 'home'],
    staleTime: 90000,
    queryFn: () => desktop.browse({ library: '', search: '', offset: 0, mode: 'home' }),
  })
  const adminQuery = useQuery({
    queryKey: ['admin-status', active],
    enabled: !isLocal,
    staleTime: 60000,
    queryFn: () => desktop.adminStatus(),
  })
  function reset() {
    select('')
    warn('')
    ask(null)
  }
  function visit(next: Route) {
    reset()
    type(next.search)
    if (JSON.stringify(next) === JSON.stringify(route)) return
    const stack = [...routes.slice(0, index + 1), next].slice(-40)
    history(stack)
    go(stack.length - 1)
  }
  function travel(n: number) {
    reset()
    go(n)
    type(routes[n].search)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open], :popover-open')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (selected) {
          select('')
          requestAnimationFrame(() => search.current?.select())
        } else search.current?.select()
        return
      }
      if (e.key === 'Escape' && selected) {
        select('')
        warn('')
        return
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input,select,textarea,[contenteditable=true]')
      )
        return
      if (e.altKey && e.key === 'ArrowLeft') {
        if (selected) select('')
        else if (index) travel(index - 1)
      }
      if (e.altKey && e.key === 'ArrowRight' && index + 1 < routes.length) travel(index + 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [selected, index, routes])
  async function perform(work: () => Promise<unknown>) {
    if (pending) return
    loading(true)
    warn('')
    try {
      await work()
    } catch (e) {
      window.dispatchEvent(new Event('check-emby'))
      warn(e instanceof Error ? e.message : '操作未完成。')
    } finally {
      loading(false)
    }
  }
  const refresh = async () => {
    await Promise.all(
      ['catalog', 'detail', 'episodes', 'admin-status'].map((key) => qc.invalidateQueries({ queryKey: [key, active] })),
    )
  }
  const actions: Actions = {
    server: active,
    failed: warn,
    metadataChanged: async () => {
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['image', active] })])
    },
    open: (item) => {
      warn('')
      select(item.type === 'Episode' && item.seriesId ? item.seriesId : item.id)
    },
    play: (item) => void perform(() => desktop.play(item.id)),
    append: playing
      ? (item) =>
          void perform(async () => {
            await desktop.enqueue(item.id)
            setAdded(item.title)
          })
      : undefined,
    watched: (item) =>
      void perform(async () => {
        await desktop.setPlayed({ id: item.id, played: !item.played })
        await refresh()
      }),
    favorite: (item: Movie) =>
      void perform(async () => {
        await desktop.setFavorite({ id: item.id, favorite: !item.favorite })
        await refresh()
      }),
  }
  const nav = ([link, Icon]: [Section, typeof House]) => (
    <button
      key={link.mode + '-' + link.library}
      className={
        (route.mode === 'resume' ? 'history' : route.mode) === link.mode &&
        route.library === link.library &&
        !(route.mode === 'library' && route.subPath) &&
        !route.search
          ? 'chosen'
          : ''
      }
      onClick={() => visit(link)}
    >
      <Icon />
      <span className="truncate">{link.label}</span>
    </button>
  )
  const toggleDir = (key: string) =>
    setCollapsedDirs((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const renderLocalTree = (view: LibraryView, depth = 0): ReactNode => {
    const key = view.subPath ? `${view.id}:${view.subPath}` : view.id
    const hasChildren = !!view.children?.length
    const isOpen = hasChildren && !collapsedDirs.has(key)
    const chosen =
      route.mode === 'library' &&
      route.library === view.id &&
      (route.subPath ?? '') === (view.subPath ?? '') &&
      !route.search
    const row = depth === 0 ? (
      <div className="folder-nav-row">
        <button
          className={'folder-nav-item' + (chosen ? ' chosen' : '') + (view.offline ? ' is-offline' : '')}
          onClick={() => visit({ ...collection, label: view.name, library: view.id, subPath: undefined })}
        >
          <FolderOpen />
          <span className="folder-nav-text">
            <span className="folder-nav-title">
              <span className="truncate">{view.name}</span>
              {view.offline && <span className="folder-offline-dot">未接入</span>}
            </span>
            {view.subtitle && <small className="folder-subpath truncate">{view.subtitle}</small>}
          </span>
        </button>
        {hasChildren && (
          <button
            type="button"
            className="folder-nav-caret"
            aria-label={isOpen ? `收起 ${view.name}` : `展开 ${view.name}`}
            onClick={(e) => {
              e.stopPropagation()
              toggleDir(key)
            }}
          >
            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        )}
      </div>
    ) : (
      <div className="folder-nav-row">
        <button
          className={'folder-nav-sub' + (chosen ? ' chosen' : '') + (view.offline ? ' is-offline' : '')}
          style={{ paddingLeft: 10 + depth * 12 }}
          onClick={() => visit({ ...collection, label: view.name, library: view.id, subPath: view.subPath })}
        >
          {isOpen ? <FolderOpen size={14} /> : <Folder size={14} />}
          <span className="truncate">{view.name}</span>
          {view.itemCount !== undefined && <small className="folder-nav-count">{view.itemCount}</small>}
        </button>
        {hasChildren && (
          <button
            type="button"
            className="folder-nav-caret"
            aria-label={isOpen ? `收起 ${view.name}` : `展开 ${view.name}`}
            onClick={(e) => {
              e.stopPropagation()
              toggleDir(key)
            }}
          >
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        )}
      </div>
    )
    return (
      <div key={key} className="folder-nav-branch">
        {row}
        {isOpen && (
          <div className="folder-nav-children">
            {view.children!.map((child) => renderLocalTree(child, depth + 1))}
          </div>
        )}
      </div>
    )
  }
  const back = () => {
    select('')
    warn('')
  }
  return (
    <main className={'library flex' + (collapsed ? ' collapsed' : '')}>
      <div className="ambient">{art && <img alt="" src={art} />}</div>
      <button
        className="toggle-side"
        title="切换侧边栏"
        aria-label="切换侧边栏"
        aria-expanded={!collapsed}
        onClick={() => collapse(!collapsed)}
      >
        <PanelLeft />
      </button>
      {!collapsed && (
        <aside className="glass flex flex-col">
          {brand}
          {links.map(nav)}
          <div className="side-group-head">
            <small>{isLocal ? '文件夹' : '媒体库'}</small>
            {isLocal && (
              <button
                type="button"
                className="side-add-folder"
                aria-label="添加文件夹"
                title="管理本地文件夹"
                onClick={() => openSettings('folders')}
              >
                <Plus size={13} />
              </button>
            )}
          </div>
          <div className="views flex-1 overflow-auto">
            {nav([{ ...collection, label: isLocal ? '全部影片' : '全部片库' }, LibraryBig])}
            {isLocal
              ? homeQuery.data?.views.map((view) => renderLocalTree(view, 0))
              : homeQuery.data?.views.map((view) =>
                  nav([
                    { ...collection, label: view.name, library: view.id },
                    /剧|电视|series|shows/i.test(view.name)
                      ? Tv
                      : /电影|movie/i.test(view.name)
                        ? Film
                        : LayoutGrid,
                  ]),
                )}
          </div>
          {!isLocal && adminQuery.data?.isAdmin && (
            <button
              className={route.mode === 'admin' ? 'chosen' : ''}
              onClick={() => visit({ label: '媒体库管理', mode: 'admin', library: '', search: '' })}
            >
              <ShieldCheck />
              <span className="truncate">媒体库管理</span>
            </button>
          )}
          {playing && (
            <button onClick={() => desktop.control({ action: 'focus' })}>
              <PictureInPicture2 />
              回到播放器
            </button>
          )}
          <button onClick={add}>
            <Plus />
            添加服务器
          </button>
          <div className="accounts flex items-center">
            <button
              type="button"
              className="side-settings-btn"
              aria-label="设置"
              title="设置 (Ctrl+,)"
              onClick={() => openSettings('appearance')}
            >
              <Settings />
            </button>
            <ChoiceMenu
              name="account"
              label="当前服务器"
              value={active}
              options={session.servers.map((s) => ({
                value: s.id,
                content: (
                  <span className="server-label">
                    <span className="truncate">{s.name} · {s.username}</span>
                    <small className="truncate">{s.host}</small>
                  </span>
                ),
              }))}
              disabled={pending}
              renderAction={(id, close) => {
                if (id === LOCAL_SERVER_ID) return null
                const target = session.servers.find(s => s.id === id)!
                return (
                  <button type="button" role="menuitem" tabIndex={-1} className="remove-account"
                    aria-label={`移除账号 ${target.name} · ${target.username} · ${target.host}`}
                    title="从本机移除此账号"
                    onClick={() => { close(); ask(target) }}>
                    <Trash2 />
                  </button>
                )
              }}
              change={(next) => { if (next !== active) void perform(() => desktop.select(next).then(change)) }}
            >
              <span>{account.name}<small className="truncate">{account.username}</small></span>
              <ChevronDown />
            </ChoiceMenu>
          </div>
        </aside>
      )}
      {removing && (
        <RemovalDialog title={`移除服务器「${removing.name}」？`} action="确认移除此本地账号"
          close={() => ask(null)} remove={async () => {
            const next = await desktop.remove(removing.id)
            ask(null)
            change(next)
          }}>
          <p>将从本机移除 {removing.username} 在 {removing.host} 的登录信息，服务器上的账号、媒体库和文件都会保留。</p>
          {playing && removing.id === active && <p>当前播放也会停止。</p>}
        </RemovalDialog>
      )}
      <div className="workspace">
        <section className="browse" inert={!!selected} aria-hidden={!!selected}>
          <div className="toolbar flex items-center">
            <div className="stepper travel">
              <button aria-label="后退" disabled={!index} onClick={() => travel(index - 1)}>
                <ChevronLeft />
              </button>
              <button
                aria-label="前进"
                disabled={index === routes.length - 1}
                onClick={() => travel(index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
            {isHome ? (
              <img className="home-art" src={homeArt} alt="首页" />
            ) : (
              <h1 className="truncate">{route.label}</h1>
            )}
            <div className="toolbar-tools">
              {collapsed && playing && (
                <button
                  title="回到播放器"
                  aria-label="回到播放器"
                  onClick={() => desktop.control({ action: 'focus' })}
                >
                  <PictureInPicture2 />
                </button>
              )}
              {!isAdmin && (
                <ChoiceMenu
                  name="layout"
                  label="片架封面"
                  title={poster ? '片架封面 · 竖版海报' : '片架封面 · 横版剧照'}
                  value={poster ? 'poster' : 'backdrop'}
                  options={[
                    {
                      value: 'poster',
                      content: (
                        <>
                          <RectangleVertical />
                          竖版海报
                        </>
                      ),
                    },
                    {
                      value: 'backdrop',
                      content: (
                        <>
                          <RectangleHorizontal />
                          横版剧照
                        </>
                      ),
                    },
                  ]}
                  change={(value) => {
                    const artwork: ShelfArtworkPref = value === 'backdrop' ? 'backdrop' : 'poster'
                    setPoster(artwork === 'poster')
                    localStorage.setItem('home-artwork', artwork)
                    void desktop
                      .preferences()
                      .then((p) =>
                        p.shelfArtwork === artwork
                          ? p
                          : desktop.savePreferences({ ...p, shelfArtwork: artwork }),
                      )
                      .catch(() => {})
                  }}
                >
                  {poster ? <RectangleVertical /> : <RectangleHorizontal />}
                </ChoiceMenu>
              )}
              {isHome && <LayoutMenu layout={layout} change={setLayout} />}
              {collapsed && (
                <button aria-label="设置" title="设置 (Ctrl+,)" onClick={() => openSettings('appearance')}>
                  <Settings />
                </button>
              )}
              <button aria-label="刷新" title="刷新" onClick={() => perform(refresh)}>
                <RefreshCw className={homeQuery.isFetching ? 'spin' : ''} />
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (text.trim()) visit({ ...collection, label: '搜索结果', search: text.trim() })
                }}
              >
                <label>
                  <Search />
                  <input
                    ref={search}
                    aria-label="搜索"
                    placeholder="搜索影片、剧集"
                    maxLength={128}
                    value={text}
                    onChange={(e) => {
                      type(e.target.value)
                      if (!e.target.value && route.search) travel(Math.max(0, index - 1))
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        if (route.search) travel(Math.max(0, index - 1))
                        else type('')
                        e.currentTarget.blur()
                      }
                    }}
                  />
                  {text ? (
                    <button
                      type="button"
                      aria-label="清除搜索"
                      onClick={() => {
                        if (route.search) travel(Math.max(0, index - 1))
                        else type('')
                      }}
                    >
                      <X />
                    </button>
                  ) : (
                    <kbd>Ctrl K</kbd>
                  )}
                </label>
              </form>
            </div>
          </div>
          {isAdmin ? (
            <LibraryAdmin
              key={active}
              serverId={active}
              serverName={
                adminQuery.data?.serverName ??
                session.servers.find((s) => s.id === active)?.name ??
                ''
              }
              username={
                adminQuery.data?.username ??
                session.servers.find((s) => s.id === active)?.username ??
                ''
              }
              onCatalogChanged={() => void refresh()}
              onOpenItem={(id) => {
                warn('')
                select(id)
              }}
            />
          ) : isHome ? (
            <div className="content home-scroll">
              {homeQuery.isPending ? (
                <div className="skeleton large" />
              ) : homeQuery.error ? (
                <div className="feedback error" role="alert">
                  {homeQuery.error.message} <button onClick={() => homeQuery.refetch()}>重试</button>
                </div>
              ) : (
                <Home
                  data={homeQuery.data}
                  poster={poster}
                  actions={actions}
                  navigate={visit}
                  layout={layout}
                  visible={!selected}
                  tint={tint}
                />
              )}
            </div>
          ) : (
            <Wall
              poster={poster}
              key={JSON.stringify(route)}
              route={route}
              actions={actions}
              replace={(next) => history(routes.map((r, i) => (i === index ? next : r)))}
            />
          )}
        </section>
        {selected && (
          <section className="content is-detail">
            <DetailView
              key={selected}
              id={selected}
              server={active}
              onBack={back}
              onPlay={(input) => void perform(() => desktop.play(input))}
              onError={warn}
              onFavorite={actions.favorite}
            />
          </section>
        )}
        {error && (
          <div className="feedback error toast" role="alert">
            {error}
            <button aria-label="关闭提示" onClick={() => warn('')}>
              <X />
            </button>
          </div>
        )}
        {added && !error && (
          <div className="feedback toast" role="status">
            已加入播放队列 · {added}
          </div>
        )}
        {pending && (
          <div className="busy" role="status">
            正在处理…
          </div>
        )}
      </div>
    </main>
  )
}
