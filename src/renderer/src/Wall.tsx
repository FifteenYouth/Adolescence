import { useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueries } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Folder, SlidersHorizontal } from 'lucide-react'
import { pageSize, type Browse, type LibraryView } from '../../shared/types'
import { Card, type Actions } from './MediaCard'
import { wallLayout } from './wallLayout'
import { ChoiceMenu } from './ChoiceMenu'

export type Section = Omit<Browse, 'offset'> & { label: string }
type Props = { route: Section; actions: Actions; replace: (route: Section) => void }

function Filters({ route, replace, total }: Omit<Props, 'actions'> & { total?: number }) {
  const { kind, year, watched, mode, sort, ascending } = route
  const update = (values: Partial<Section>) => replace({ ...route, ...values })
  const choice = <T extends string | number>({
    name,
    label,
    value,
    options,
    change,
  }: {
    name: string
    label: string
    value: string
    options: { value: T; label: string }[]
    change: (value: T) => void
  }) => (
    <ChoiceMenu
      name={name}
      label={label}
      value={value}
      options={options.map((option) => ({ value: String(option.value), content: <span>{option.label}</span> }))}
      change={(next) => {
        const selected = options.find((option) => String(option.value) === next)
        if (selected) change(selected.value)
      }}
    >
      <span>{options.find((option) => String(option.value) === value)?.label ?? label}</span>
      <ChevronDown />
    </ChoiceMenu>
  )
  const history = mode === 'history'
  const years = Array.from(
    { length: new Date().getFullYear() - 1879 },
    (_, i) => new Date().getFullYear() - i,
  )
  return (
    <div className="filters">
      {(history || mode === 'resume') && (
        <div className="history-switch">
          <button
            aria-pressed={history}
            onClick={() => replace({ library: '', search: '', label: '播放记录', mode: 'history' })}
          >
            已看
          </button>
          <button
            aria-pressed={mode === 'resume'}
            onClick={() => replace({ library: '', search: '', label: '播放记录', mode: 'resume' })}
          >
            继续观看
          </button>
        </div>
      )}
      <span className="result-count">
        {total !== undefined ? total.toLocaleString() + ' 项' : '读取中…'}
      </span>
      {mode !== 'resume' && (
        <>
          <div className="filter-pill">
            <SlidersHorizontal />
            {choice({
              name: 'filter-kind',
              label: '类型',
              value: kind ?? '',
              options: [
                { value: '', label: '全部类型' },
                { value: 'Movie' as const, label: '电影' },
                ...(!history ? [{ value: 'Series' as const, label: '剧集' }] : []),
                ...((history || mode === 'favorites') ? [{ value: 'Episode' as const, label: '单集' }] : []),
                { value: 'Video' as const, label: '视频' },
              ],
              change: (value) => update({ kind: (value || undefined) as Browse['kind'] }),
            })}
          </div>
          <div className="filter-pill">
            {choice({
              name: 'filter-year',
              label: '年份',
              value: String(year ?? ''),
              options: [{ value: 0, label: '全部年份' }, ...years.map((y) => ({ value: y, label: String(y) }))],
              change: (value) => update({ year: value || undefined }),
            })}
          </div>
          {!history && (
            <div className="filter-pill">
              {choice({
                name: 'filter-watched',
                label: '观看状态',
                value: watched === undefined ? '' : String(watched),
                options: [
                  { value: '', label: '观看状态' },
                  { value: 'false', label: '未看' },
                  { value: 'true', label: '已看' },
                ],
                change: (value) => update({ watched: value === '' ? undefined : value === 'true' }),
              })}
            </div>
          )}
          <div className="filter-pill sort">
            {choice({
              name: 'filter-sort',
              label: '排序',
              value: sort ?? (history ? 'DatePlayed' : 'DateCreated'),
              options: [
                ...(history ? [{ value: 'DatePlayed' as const, label: '播放时间' }] : []),
                { value: 'DateCreated' as const, label: '添加时间' },
                { value: 'CommunityRating' as const, label: '评分' },
                { value: 'ProductionYear' as const, label: '发行年份' },
                { value: 'SortName' as const, label: '片名' },
              ],
              change: (value) => update({ sort: value as Browse['sort'], ascending: value === 'SortName' }),
            })}
            <button
              aria-label={ascending ? '切换降序' : '切换升序'}
              onClick={() => update({ ascending: !ascending })}
            >
              {ascending ? <ArrowUp /> : <ArrowDown />}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function Wall({ route, actions, replace, poster }: Props & { poster: boolean }) {
  const { label, ...criteria } = route
  const pane = useRef<HTMLDivElement>(null)
  const [viewport, set] = useState({ width: 900, height: 600, top: 0 })
  const previousPoster = useRef(poster)
  useLayoutEffect(() => {
    const target = pane.current!
    if (previousPoster.current !== poster) {
      const { width, height, top } = viewport
      const before = wallLayout(width, height, top, 0, previousPoster.current)
      const after = wallLayout(width, height, top, 0, poster)
      const index = Math.floor(top / before.stride) * before.columns
      target.scrollTop = Math.floor(index / after.columns) * after.stride
      previousPoster.current = poster
    }
    let frame = 0
    const measure = () => {
      frame = 0
      const css = getComputedStyle(target)
      const width = target.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
      if (width > 0)
        set((old) => {
          const height = target.clientHeight
          const top = target.scrollTop
          if (old.width === width && old.height === height) {
            const { stride } = wallLayout(width, height, top, 0, poster)
            if (
              Math.floor(top / stride) === Math.floor(old.top / stride) &&
              Math.ceil((top + height) / stride) === Math.ceil((old.top + height) / stride)
            )
              return old
          }
          return { width, height, top }
        })
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(target)
    measure()
    target.addEventListener('scroll', schedule)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      target.removeEventListener('scroll', schedule)
    }
  }, [poster])
  const page = (offset: number) => ({
    queryKey: ['catalog', actions.server, criteria, offset],
    queryFn: () => window.desktop.browse({ ...criteria, offset }),
    staleTime: 60000,
    gcTime: 90000,
  })
  const first = useQuery(page(0))
  const total = first.data?.total ?? 0
  const findRoot = (views: LibraryView[], id: string): LibraryView | undefined => {
    for (const view of views) {
      if (view.id === id && !view.subPath) return view
      const child = findRoot(view.children ?? [], id)
      if (child) return child
    }
  }
  const rootView = criteria.library ? findRoot(first.data?.views ?? [], criteria.library) : undefined
  const activeSub = criteria.subPath ?? ''
  const findNode = (node: LibraryView | undefined, subPath: string): LibraryView | undefined => {
    if (!node) return undefined
    if (!subPath) return node
    for (const child of node.children ?? []) {
      if (child.subPath === subPath) return child
      const deeper = findNode(child, subPath)
      if (deeper) return deeper
    }
    return undefined
  }
  const currentDir = rootView?.children?.length ? findNode(rootView, activeSub) : undefined
  const childDirs = currentDir?.children ?? []
  const crumbs = activeSub ? activeSub.split('/').filter(Boolean) : []
  const { columns, stride, rows, start, end, offsets } = wallLayout(
    viewport.width,
    viewport.height,
    viewport.top,
    total,
    poster,
  )
  const more = useQueries({ queries: offsets.filter((n) => n > 0).map(page) })
  const pages = new Map([
    [0, first],
    ...offsets.filter((n) => n > 0).map((n, i) => [n, more[i]] as const),
  ])
  const failed = [first, ...more].find((p) => p.isError)
  const cells = []
  for (let i = start; i < end; i++) {
    const index = i % pageSize
    const data = pages.get(i - index)?.data
    const item = data?.items[index]
    cells.push(
      item ? (
        <Card key={i + '-' + item.id} item={item} actions={actions} poster={poster} />
      ) : (
        <div className="placeholder" key={i} />
      ),
    )
  }
  return (
    <>
      <Filters route={route} replace={replace} total={first.data?.total} />
      {rootView && (rootView.children?.length ?? 0) > 0 && (
        <div className="folder-bar" aria-label="子文件夹导航">
          {activeSub && (
            <nav className="folder-crumbs">
              <button
                type="button"
                onClick={() => replace({ ...route, label: rootView.name, subPath: undefined })}
              >
                {rootView.name}
              </button>
              {crumbs.map((seg, idx) => {
                const path = crumbs.slice(0, idx + 1).join('/')
                const isLast = idx === crumbs.length - 1
                return (
                  <span key={path} className="folder-crumb-seg">
                    <ChevronRight size={13} />
                    <button
                      type="button"
                      disabled={isLast}
                      onClick={() => replace({ ...route, label: seg, subPath: path })}
                    >
                      {seg}
                    </button>
                  </span>
                )
              })}
            </nav>
          )}
          {childDirs.length > 0 && (
            <div className="folder-chips">
              {childDirs.map((dir) => (
                <button
                  key={dir.id + ":" + (dir.subPath ?? "")}
                  type="button"
                  className="folder-chip"
                  onClick={() => replace({ ...route, label: dir.name, library: dir.id, subPath: dir.subPath })}
                >
                  <Folder size={14} />
                  <span>{dir.name}</span>
                  {dir.itemCount !== undefined && <small>{dir.itemCount}</small>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {failed && (
        <p className="feedback error" role="alert">
          {failed.error?.message} <button onClick={() => failed.refetch()}>重试</button>
        </p>
      )}
      <div className="wall-scroll" ref={pane} aria-label={label + '列表'} tabIndex={0}>
        {first.isPending ? (
          <div className="skeleton" />
        ) : !total && !failed ? (
          <p className="empty">
            {criteria.search
              ? '未找到匹配的影片或剧集。'
              : route.mode === 'favorites'
                ? '还没有收藏。在影片上点击爱心即可加入。'
                : '没有符合条件的视频。'}
          </p>
        ) : null}
        <div style={{ height: stride * rows, position: 'relative' }}>
          <div
            className={poster ? 'wall-rows posters' : 'wall-rows'}
            style={{
              top: (start / columns) * stride,
              gridTemplateColumns: 'repeat(' + columns + ',minmax(0,1fr))',
              gridAutoRows: stride,
            }}
          >
            {cells}
          </div>
        </div>
      </div>
    </>
  )
}
