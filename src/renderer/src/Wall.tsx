import { useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueries } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronDown, SlidersHorizontal } from 'lucide-react'
import { pageSize, type Browse } from '../../shared/types'
import { Card, type Actions } from './MediaCard'
import { wallLayout } from './wallLayout'

export type Section = Omit<Browse, 'offset'> & { label: string }
type Props = { route: Section; actions: Actions; replace: (route: Section) => void }

function Filters({ route, replace, total }: Omit<Props, 'actions'> & { total?: number }) {
  const { kind, year, watched, mode, sort, ascending } = route
  const update = (values: Partial<Section>) => replace({ ...route, ...values })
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
            <select
              aria-label="类型"
              value={kind ?? ''}
              onChange={(e) => update({ kind: (e.target.value || undefined) as Browse['kind'] })}
            >
              <option value="">全部类型</option>
              <option value="Movie">电影</option>
              {!history && <option value="Series">剧集</option>}
              {(history || mode === 'favorites') && <option value="Episode">单集</option>}
              <option value="Video">视频</option>
            </select>
            <ChevronDown />
          </div>
          <div className="filter-pill">
            <select
              aria-label="年份"
              value={year ?? ''}
              onChange={(e) => update({ year: Number(e.target.value) || undefined })}
            >
              <option value="">全部年份</option>
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
            <ChevronDown />
          </div>
          {!history && (
            <div className="filter-pill">
              <select
                aria-label="观看状态"
                value={watched === undefined ? '' : String(watched)}
                onChange={(e) =>
                  update({ watched: e.target.value === '' ? undefined : e.target.value === 'true' })
                }
              >
                <option value="">观看状态</option>
                <option value="false">未看</option>
                <option value="true">已看</option>
              </select>
              <ChevronDown />
            </div>
          )}
          <div className="filter-pill sort">
            <select
              aria-label="排序"
              value={sort ?? (history ? 'DatePlayed' : 'DateCreated')}
              onChange={(e) =>
                update({
                  sort: e.target.value as Browse['sort'],
                  ascending: e.target.value === 'SortName',
                })
              }
            >
              {history && <option value="DatePlayed">播放时间</option>}
              <option value="DateCreated">添加时间</option>
              <option value="CommunityRating">评分</option>
              <option value="ProductionYear">发行年份</option>
              <option value="SortName">片名</option>
            </select>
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

export function Wall({ route, actions, replace }: Props) {
  const { label, ...criteria } = route
  const pane = useRef<HTMLDivElement>(null)
  const [viewport, set] = useState({ width: 900, height: 600, top: 0 })
  useLayoutEffect(() => {
    const target = pane.current!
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
            const { stride } = wallLayout(width, height, top, 0)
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
  }, [])
  const page = (offset: number) => ({
    queryKey: ['catalog', actions.server, criteria, offset],
    queryFn: () => window.desktop.browse({ ...criteria, offset }),
    staleTime: 60000,
    gcTime: 90000,
  })
  const first = useQuery(page(0))
  const total = first.data?.total ?? 0
  const { columns, stride, rows, start, end, offsets } = wallLayout(
    viewport.width,
    viewport.height,
    viewport.top,
    total,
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
        <Card key={i + '-' + item.id} item={item} actions={actions} />
      ) : (
        <div className="placeholder" key={i} />
      ),
    )
  }
  return (
    <>
      <Filters route={route} replace={replace} total={first.data?.total} />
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
            className="wall-rows"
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
