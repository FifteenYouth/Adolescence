import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Heart, Info, Play, Star } from 'lucide-react'
import type { Movie, Catalog } from '../../shared/types'
import { resumeElapsed } from '../../shared/playbackTime'
import { Card, useArtwork, useVisible, type Actions } from './MediaCard'
import type { Section } from './Wall'
export type Layout = 'wide' | 'split' | 'compact'
type Navigate = (next: Section) => void

function Feature({
  items,
  actions,
  layout,
  visible,
  tint,
}: {
  items: Movie[]
  actions: Actions
  layout: Layout
  visible: boolean
  tint: (url: string) => void
}) {
  const [slide, setSlide] = useState(0)
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const index = slide % items.length
  const item = items[index]
  const { data } = useArtwork(actions.server, item, 'hero')
  const next = (index + 1) % items.length
  useArtwork(actions.server, items[next], 'hero', !!data && visible && items.length > 1)
  useEffect(() => {
    if (data) tint(data)
  }, [data, tint])
  useEffect(() => {
    if (
      items.length < 2 ||
      !visible ||
      hover ||
      focus ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const timer = setInterval(() => {
      if (!document.hidden) setSlide((i) => (i + 1) % items.length)
    }, 9500)
    return () => clearInterval(timer)
  }, [visible, items.length, focus, hover])
  const elapsed = resumeElapsed(item.resume, item.duration)
  const title = item.seriesName || item.title
  const format =
    item.type === 'Series'
      ? '剧集'
      : item.type === 'Movie'
        ? '电影'
        : item.type === 'Video'
          ? '视频'
          : ''
  const episode =
    item.type === 'Episode'
      ? [
          item.seasonNumber != null ? '第 ' + item.seasonNumber + ' 季' : '',
          item.episodeNumber != null ? '第 ' + item.episodeNumber + ' 集' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : ''
  const meta = [
    item.year,
    episode || format,
    item.genres.slice(0, 2).join(' / '),
    item.duration > 0 && item.type !== 'Series' ? Math.ceil(item.duration / 60) + ' 分钟' : '',
  ].filter(Boolean)
  return (
    <section
      className={'feature ' + layout}
      aria-label="精选影片"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false)
      }}
    >
      {data && <img className="scene" key={item.id} src={data} alt="" />}
      {layout === 'split' && data && <img className="focal" src={data} alt="" />}
      <div className="feature-copy">
        <div key={item.id} className="film-name">
          {item.originalTitle && item.originalTitle !== title && item.type !== 'Episode' && (
            <div className="original truncate">{item.originalTitle}</div>
          )}
          <h1
            title={'查看 ' + title + ' 详情'}
            className={'feature-title-link' + (title.length > 12 ? ' long-title' : '')}
            role="link"
            tabIndex={0}
            onClick={() => actions.open(item)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                actions.open(item)
              }
            }}
          >
            {title}
          </h1>
          <div className="feature-meta">
            {!!item.rating && (
              <span>
                <Star fill="currentColor" />
                {item.rating.toFixed(1)}
              </span>
            )}
            {meta.map((part, i) => (
              <span key={i} className={part === format && item.genres.length ? 'optional-format' : ''}>
                {part}
              </span>
            ))}
          </div>
          {layout === 'split' && item.overview && <p>{item.overview}</p>}
        </div>
        <div className="feature-buttons">
          <button className="frosted play-now" onClick={() => actions.play(item)}>
            <Play fill="currentColor" />
            {elapsed ? '继续播放' : '播放'}
            {elapsed && <small className="resume-stamp">已播 {elapsed}</small>}
          </button>
          <button
            className="frosted"
            title="查看详情"
            aria-label="查看精选详情"
            onClick={() => actions.open(item)}
          >
            <Info />
          </button>
          <button
            className="frosted"
            title={item.favorite ? '取消收藏' : '加入收藏'}
            aria-label="收藏精选影片"
            aria-pressed={item.favorite}
            onClick={() => actions.favorite(item)}
          >
            <Heart fill={item.favorite ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>
      {items.length > 1 && (
        <>
          <div className="dots">
            {items.map((m, i) => (
              <button
                key={m.id}
                aria-label={'第 ' + (i + 1) + ' 张'}
                aria-current={i === index}
                onClick={() => setSlide(i)}
              />
            ))}
          </div>
          <div className="feature-arrows">
            <button
              className="frosted"
              aria-label="上一张"
              onClick={() => setSlide((index + items.length - 1) % items.length)}
            >
              <ChevronLeft />
            </button>
            <button className="frosted" aria-label="下一张" onClick={() => setSlide(next)}>
              <ChevronRight />
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function Shelf({
  title,
  items,
  poster,
  actions,
  open,
}: {
  title: string
  items: Movie[]
  poster: boolean
  actions: Actions
  open: () => void
}) {
  const rail = useRef<HTMLDivElement>(null)
  const [edges, mark] = useState({ left: false, right: false })
  useLayoutEffect(() => {
    const el = rail.current!
    const measure = () => {
      const left = el.scrollLeft > 2,
        right = el.scrollWidth - el.scrollLeft - el.clientWidth > 2
      mark((old) => (old.left === left && old.right === right ? old : { left, right }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.addEventListener('scroll', measure)
    measure()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [items.length, poster])
  const move = (direction: number) => {
    const el = rail.current!
    el.scrollBy({
      left: direction * (el.clientWidth + 20),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  return (
    <section className="shelf" aria-label={title}>
      <div className="shelf-head">
        <h2>
          <button onClick={open}>
            {title}
            <ChevronRight />
          </button>
        </h2>
        {(edges.left || edges.right) && (
          <div className="stepper">
            <button aria-label={title + '向左'} disabled={!edges.left} onClick={() => move(-1)}>
              <ChevronLeft />
            </button>
            <button aria-label={title + '向右'} disabled={!edges.right} onClick={() => move(1)}>
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      <div className={poster ? 'rail posters' : 'rail'} ref={rail}>
        {items.map((item) => (
          <Card key={item.id} item={item} actions={actions} poster={poster} />
        ))}
      </div>
    </section>
  )
}
function Latest({
  view,
  poster,
  actions,
  navigate,
}: {
  view: Catalog['views'][number]
  poster: boolean
  actions: Actions
  navigate: Navigate
}) {
  const { ref, seen } = useVisible<HTMLDivElement>()
  const route: Section = { library: view.id, label: view.name, mode: 'library', search: '' }
  const query = useQuery({
    queryKey: ['catalog', actions.server, 'shelf', view.id],
    enabled: seen,
    staleTime: 120000,
    queryFn: () => window.desktop.browse({ library: view.id, search: '', mode: 'shelf', offset: 0 }),
  })
  return (
    <div ref={ref}>
      {query.isPending ? (
        <div className="skeleton" />
      ) : query.error ? (
        <button className="error" onClick={() => query.refetch()}>
          {view.name} 加载失败，重试
        </button>
      ) : query.data.items.length ? (
        <Shelf
          title={view.name}
          poster={poster}
          items={query.data.items}
          open={() => navigate(route)}
          actions={actions}
        />
      ) : null}
    </div>
  )
}

export function Home({
  data,
  poster,
  actions,
  navigate,
  layout,
  visible,
  tint,
}: {
  data: Catalog
  poster: boolean
  actions: Actions
  navigate: Navigate
  layout: Layout
  visible: boolean
  tint: (url: string) => void
}) {
  const distinct = Array.from(
    new Map([...data.items, ...data.resume].map((item) => [item.id, item])).values(),
  )
  const features = distinct.filter((item) => item.image === 'Backdrop').slice(0, 5)
  if (!features.length) features.push(...distinct.filter((item) => item.image).slice(0, 5))
  if (!distinct.length) return <p className="empty">暂无可播放的影片或剧集。</p>
  return (
    <>
      {layout !== 'compact' && !!features.length && (
        <Feature items={features} actions={actions} layout={layout} visible={visible} tint={tint} />
      )}
      {!!data.resume.length && (
        <Shelf
          title="继续观看"
          poster={poster}
          items={data.resume}
          actions={actions}
          open={() => navigate({ library: '', mode: 'resume', search: '', label: '继续观看' })}
        />
      )}
      {!!data.items.length && (
        <Shelf
          title="最近添加"
          poster={poster}
          items={data.items}
          actions={actions}
          open={() => navigate({ library: '', mode: 'library', search: '', label: '全部片库' })}
        />
      )}
      {data.views.length > 1 &&
        data.views.map((view) => (
          <Latest key={view.id} view={view} actions={actions} navigate={navigate} poster={poster} />
        ))}
    </>
  )
}
