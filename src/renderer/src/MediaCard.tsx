import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Film, Heart, Play, ListPlus } from 'lucide-react'
import { MetadataTools } from './MetadataTools'
import { LOCAL_SERVER_ID, type Movie } from '../../shared/types'
import { resumeElapsed } from '../../shared/playbackTime'

export type Actions = {
  append?: (item: Movie) => void
  server: string
  metadataChanged: () => Promise<void>
  failed: (message: string) => void
  open: (item: Movie) => void
  play: (item: Movie) => void
  watched: (item: Movie) => void
  favorite: (item: Movie) => void
}
export function useVisible<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (!ref.current || seen) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px 100px' },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [seen])
  return { ref, seen }
}

export function useArtwork(server: string, item: Pick<Movie, 'id' | 'image'>, size: 'card' | 'hero', enabled = true) {
  return useQuery({
    queryKey: ['image', server, item.id, item.image, size],
    enabled: enabled && !!item.image,
    staleTime: 300000,
    gcTime: size === 'card' ? 45000 : 90000,
    queryFn: () => window.desktop.image({ server, id: item.id, type: item.image!, size }),
  })
}
function epShortCode(item: Movie) {
  if (item.episodeNumber === undefined) return ''
  const s = item.seasonNumber !== undefined ? 'S' + String(item.seasonNumber).padStart(2, '0') : ''
  return s + 'E' + String(item.episodeNumber).padStart(2, '0')
}

export function Card({ item, actions, poster = false }: { item: Movie; actions: Actions; poster?: boolean }) {
  const { ref, seen } = useVisible<HTMLElement>()
  const art = poster && item.posterId ? { id: item.posterId, image: 'Primary' } : item
  const primary = useArtwork(actions.server, art, 'card', seen)
  const fallback = useArtwork(actions.server, item, 'card',
    seen && art !== item && primary.isFetched && !primary.data)
  const data = primary.data || (primary.isFetched ? fallback.data : undefined)
  const elapsed = resumeElapsed(item.resume, item.duration)
  const watching = !!elapsed && item.duration > 0
  const isSeries = item.type === 'Series'
  const displayTitle = item.type === 'Episode' && item.seriesName ? item.seriesName : item.title
  const metaText = elapsed
    ? [
        item.type === 'Episode' ? epShortCode(item) : null,
        '已播 ' + elapsed,
        watching ? '剩余 ' + Math.ceil((item.duration - item.resume) / 60) + ' 分钟' : null,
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
    <article ref={ref} className={poster ? 'card poster' : 'card'}>
      <div className="card-surface">
        <button
          type="button"
          className="card-main"
          onClick={() => actions.open(item)}
          aria-label={displayTitle}
        >
          <span className="frame">
            {data ? <img loading="lazy" decoding="async" src={data} alt="" /> : <Film size={28} />}
            {item.offline && (
              <span className="badge-offline" aria-label="未接入">
                未接入
              </span>
            )}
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
        <MetadataTools
          key={item.id}
          card
          isLocal={actions.server === LOCAL_SERVER_ID}
          detail={item.type === 'Episode' && item.seriesId
            ? { id: item.seriesId, type: 'Series', title: displayTitle }
            : item}
          changed={actions.metadataChanged}
          failed={actions.failed}
        />
        <div className="card-hover-actions">
          <button
            type="button"
            className="card-play-btn"
            aria-label={`播放 ${displayTitle}`}
            title="播放"
            onClick={(e) => {
              e.stopPropagation()
              actions.play(item)
            }}
          >
            <Play size={14} fill="currentColor" />
          </button>
          {actions.append && (
            <button
              className="card-watch-btn"
              aria-label={'加入播放队列 ' + displayTitle}
              title="加入播放队列"
              onClick={() => actions.append?.(item)}
            >
              <ListPlus />
            </button>
          )}
          <button
            className="card-watch-btn favorite-btn"
            aria-label={item.favorite ? '取消收藏' : '加入收藏'}
            title={item.favorite ? '取消收藏' : '加入收藏'}
            aria-pressed={item.favorite}
            onClick={() => actions.favorite(item)}
          >
            <Heart fill={item.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className={`card-watch-btn ${item.played ? 'is-played' : ''}`}
            aria-label={item.played ? '标记为未看' : '标为已看'}
            title={item.played ? '标记为未看' : '标为已看'}
            onClick={(e) => {
              e.stopPropagation()
              actions.watched(item)
            }}
          >
            <Check size={13} strokeWidth={2.6} />
          </button>
        </div>
      </div>
      <button type="button" className="card-caption" onClick={() => actions.open(item)}>
        <strong className="truncate">{displayTitle}</strong>
        <small>{metaText}</small>
      </button>
    </article>
  )
}
