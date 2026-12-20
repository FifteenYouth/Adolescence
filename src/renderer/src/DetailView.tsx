import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronDown, Play, RotateCcw, Check, Star, Heart, Film } from 'lucide-react'
import type { Movie } from '../../shared/types'

const desktop = window.desktop

function formatSize(bytes?: number) {
  if (!bytes) return undefined
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB'
  return (bytes / 1e6).toFixed(0) + ' MB'
}

function formatBitrate(bps?: number) {
  if (!bps) return undefined
  return (bps / 1e6).toFixed(1) + ' Mbps'
}

function epCode(ep: Movie) {
  const s = ep.seasonNumber !== undefined ? 'S' + String(ep.seasonNumber).padStart(2, '0') : ''
  const e = ep.episodeNumber !== undefined ? 'E' + String(ep.episodeNumber).padStart(2, '0') : ''
  return s + e
}

function EpisodeCard({
  ep,
  server,
  onPlay,
  onTogglePlayed,
}: {
  ep: Movie
  server: string
  onPlay: () => void
  onTogglePlayed: () => void
}) {
  const { data } = useQuery({
    queryKey: ['image', server, ep.id, ep.image],
    enabled: !!ep.image,
    staleTime: 300000,
    queryFn: () => desktop.image({ server, id: ep.id, type: ep.image! }),
  })
  const watching = ep.duration > ep.resume && ep.resume > 0
  return (
    <article className="ep-card">
      <div
        className="frame ep-frame"
        role="button"
        tabIndex={0}
        onClick={onPlay}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onPlay()
          }
        }}
      >
        {data ? <img src={data} alt="" /> : <Film size={24} />}
        {ep.played && (
          <span className="badge-watched" aria-label="已看过">
            <Check size={12} strokeWidth={2.8} />
          </span>
        )}
        <span className="go">
          <Play fill="currentColor" />
        </span>
        <button
          type="button"
          className={`card-watch-btn ${ep.played ? 'is-played' : ''}`}
          aria-label={ep.played ? '标记为未看' : '标为已看'}
          title={ep.played ? '标记为未看' : '标为已看'}
          onClick={(e) => {
            e.stopPropagation()
            onTogglePlayed()
          }}
        >
          <Check size={13} strokeWidth={2.6} />
        </button>
        {watching && <progress value={ep.resume} max={ep.duration} />}
      </div>
      <div className="ep-meta">
        <strong className="truncate">
          {ep.episodeNumber !== undefined ? `第 ${ep.episodeNumber} 集 · ` : ''}
          {ep.title}
        </strong>
        {ep.duration > 0 && <small>{Math.ceil(ep.duration / 60)} 分钟</small>}
      </div>
      {ep.overview && <p className="ep-overview">{ep.overview}</p>}
    </article>
  )
}

export function DetailView({
  id,
  server,
  onBack,
  onPlay,
  onError,
  onFavorite,
}: {
  id: string
  server: string
  onBack: () => void
  onPlay: (itemId: string, fromStart?: boolean) => void
  onError: (msg: string) => void
  onFavorite: (item: Movie) => void
}) {
  const qc = useQueryClient()
  const [seasonId, setSeasonId] = useState<string>('')
  const [toggling, setToggling] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['detail', server, id],
    queryFn: () => desktop.detail(id),
  })
  const detail = detailQuery.data

  useEffect(() => {
    setSeasonId('')
  }, [id])

  useEffect(() => {
    if (!detail || detail.type !== 'Series' || !detail.seasons.length || seasonId) return
    const nextSeasonNum = detail.nextEpisode?.seasonNumber
    const matched = detail.seasons.find((s) => s.indexNumber === nextSeasonNum)
    setSeasonId((matched ?? detail.seasons[0]).id)
  }, [detail, seasonId])

  const backdropQuery = useQuery({
    queryKey: ['image', server, id, detail?.image, 'hero'],
    enabled: !!detail?.image,
    staleTime: 300000,
    queryFn: () => desktop.image({ server, id, type: detail!.image!, size: 'hero' }),
  })

  const episodesQuery = useQuery({
    queryKey: ['episodes', server, id, seasonId],
    enabled: !!detail && detail.type === 'Series' && !!seasonId,
    queryFn: () => desktop.episodes({ seriesId: id, seasonId }),
  })

  const togglePlayed = async (targetId: string, currentPlayed: boolean) => {
    if (toggling) return
    setToggling(true)
    try {
      await desktop.setPlayed({ id: targetId, played: !currentPlayed })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['detail', server, id] }),
        qc.invalidateQueries({ queryKey: ['catalog'] }),
        qc.invalidateQueries({ queryKey: ['episodes', server, id] }),
      ])
    } catch (e) {
      onError(e instanceof Error ? e.message : '更新观看状态失败。')
    } finally {
      setToggling(false)
    }
  }

  if (detailQuery.isLoading) {
    return (
      <div className="detail-shell">
        <button className="detail-back" onClick={onBack}>
          <ChevronLeft />
          返回
        </button>
        <p className="detail-loading">正在读取影片详情…</p>
      </div>
    )
  }

  if (detailQuery.error || !detail) {
    return (
      <div className="detail-shell">
        <button className="detail-back" onClick={onBack}>
          <ChevronLeft />
          返回
        </button>
        <p className="error" role="alert">
          {detailQuery.error instanceof Error ? detailQuery.error.message : '无法加载详情。'}
        </p>
      </div>
    )
  }

  const isSeries = detail.type === 'Series'
  const playTarget = isSeries && detail.nextEpisode ? detail.nextEpisode : detail
  const hasResume = playTarget.resume > 0 && playTarget.duration > playTarget.resume
  const playLabel = isSeries
    ? detail.nextEpisode
      ? `${hasResume ? '继续播放' : '播放'} ${epCode(detail.nextEpisode)}`
      : '播放剧集'
    : hasResume
      ? '继续播放'
      : '立即播放'

  const specs = detail.mediaInfo
    ? [
        ['容器', detail.mediaInfo.container],
        ['分辨率', detail.mediaInfo.resolution],
        ['视频编码', detail.mediaInfo.videoCodec],
        ['音频', detail.mediaInfo.audioCodec],
        ['文件大小', formatSize(detail.mediaInfo.size)],
        ['码率', formatBitrate(detail.mediaInfo.bitrate)],
      ].filter(([, v]) => Boolean(v))
    : []

  return (
    <div className="detail-shell">
      <button className="detail-back" onClick={onBack}>
        <ChevronLeft />
        返回
      </button>

      <section className="detail-hero">
        <div className="detail-scene" aria-hidden="true">
          {backdropQuery.data ? <img src={backdropQuery.data} alt="" /> : null}
          <div className="detail-scene-fade" />
        </div>

        <div className="detail-hero-body">
          {detail.originalTitle && detail.originalTitle !== detail.title && (
            <span className="detail-orig">{detail.originalTitle}</span>
          )}
          <h1>{detail.title}</h1>
          <div className="detail-meta">
            {detail.year && <span>{detail.year}</span>}
            <span>{isSeries ? '剧集' : detail.type === 'Movie' ? '电影' : '视频'}</span>
            {detail.rating !== undefined && detail.rating > 0 && (
              <span className="detail-rating">
                <Star size={14} fill="currentColor" />
                {detail.rating.toFixed(1)}
              </span>
            )}
            {isSeries && detail.seasons.length > 0 && <span>共 {detail.seasons.length} 季</span>}
            {!isSeries && detail.duration > 0 && <span>{Math.ceil(detail.duration / 60)} 分钟</span>}
            {detail.genres.slice(0, 3).map((g) => (
              <em key={g}>{g}</em>
            ))}
          </div>
          {detail.overview && <p className="detail-overview">{detail.overview}</p>}

          <div className="detail-actions">
            <button className="pill primary detail-play" onClick={() => onPlay(playTarget.id, false)}>
              <Play size={16} fill="currentColor" />
              {playLabel}
            </button>
            {hasResume && (
              <button className="pill detail-sec" onClick={() => onPlay(playTarget.id, true)}>
                <RotateCcw size={15} />
                从头播放
              </button>
            )}
            <button
              className={`pill detail-watch ${detail.played ? 'is-played' : ''}`}
              disabled={toggling}
              aria-pressed={detail.played}
              onClick={() => void togglePlayed(detail.id, detail.played)}
            >
              <Check size={15} strokeWidth={2.5} />
              {detail.played ? '已看过' : '标为已看'}
            </button>
            <button
              className="pill detail-sec detail-favorite"
              aria-label={detail.favorite ? '取消收藏' : '加入收藏'}
              title={detail.favorite ? '取消收藏' : '加入收藏'}
              aria-pressed={detail.favorite}
              onClick={() => onFavorite(detail)}
            >
              <Heart fill={detail.favorite ? 'currentColor' : 'none'} />
            </button>
          </div>
        </div>
      </section>

      {isSeries && detail.seasons.length > 0 && (
        <section className="detail-section">
          <div className="detail-season-head">
            <h2>分集</h2>
            <div className="season-select">
              <select aria-label="选择季" value={seasonId} onChange={(e) => setSeasonId(e.target.value)}>
                {detail.seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.unplayedCount > 0 ? `（${s.unplayedCount} 集未看）` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </div>
          </div>
          {episodesQuery.isLoading && <p className="detail-loading">正在读取分集…</p>}
          {episodesQuery.data && (
            <div className="ep-grid">
              {episodesQuery.data.map((ep) => (
                <EpisodeCard
                  key={ep.id}
                  ep={ep}
                  server={server}
                  onPlay={() => onPlay(ep.id, false)}
                  onTogglePlayed={() => void togglePlayed(ep.id, ep.played)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {(specs.length > 0 || detail.people.length > 0) && (
        <section className="detail-section detail-info-grid">
          {detail.people.length > 0 && (
            <div>
              <h2>演职人员</h2>
              <div className="detail-cast">
                {detail.people.slice(0, 8).map((person, i) => (
                  <div key={`${person.name}-${i}`} className="cast-chip">
                    <b>{person.name}</b>
                    {person.role && <small>{person.role}</small>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {specs.length > 0 && (
            <div>
              <h2>媒体规格</h2>
              <div className="detail-specs">
                {specs.map(([label, value]) => (
                  <div key={label} className="spec-item">
                    <span>{label}</span>
                    <b>{value}</b>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
