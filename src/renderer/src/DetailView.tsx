import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronDown, Play, RotateCcw, Check, Star, Heart, Film } from 'lucide-react'
import { ChoiceMenu } from './ChoiceMenu'
import { MetadataTools } from './MetadataTools'
import type {
  MediaDetail,
  Movie,
  Person,
  PlayInput,
  StreamOption,
  StreamSelection,
} from '../../shared/types'
import { useVisible } from './MediaCard'

const desktop = window.desktop

function StreamPicker({
  kind,
  options,
  value,
  select,
}: {
  kind: 'audio' | 'subtitle'
  options: StreamOption[]
  value: number
  select: (index: number) => void
}) {
  const sub = kind === 'subtitle'
  const label = sub ? '字幕' : '音频'
  const items = options.map((o) => {
    const note = [
      sub ? (o.external ? '外挂' : '内嵌') : '',
      o.isDefault && !/默认|default/i.test(o.label) ? '默认' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const text = o.label + (note ? ' (' + note + ')' : '')
    return {
      value: String(o.index),
      text,
      content: (
        <span title={text} className="truncate">
          {text}
        </span>
      ),
    }
  })
  if (sub) items.unshift({ value: '-1', text: '关闭', content: <span>关闭</span> })
  const active = items.find((i) => i.value === String(value)) ?? items[0]
  if (!active) return null
  return (
    <div className="stream-field">
      <b>{label}</b>
      <ChoiceMenu
        name={kind}
        label={'选择' + label}
        title={active.text}
        value={active.value}
        options={items}
        change={(v) => select(Number(v))}
      >
        <span className="truncate">{active.text}</span>
        <ChevronDown />
      </ChoiceMenu>
    </div>
  )
}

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

const occupations: Record<string, string> = {
  Actor: '演员',
  Director: '导演',
  Writer: '编剧',
  Producer: '制片人',
  GuestStar: '客串',
  Composer: '作曲',
  VoiceActor: '配音',
}

function CastMember({ person, server }: { person: Person; server: string }) {
  const { ref, seen } = useVisible<HTMLDivElement>()
  const [broken, failed] = useState(false)
  const { data } = useQuery({
    queryKey: ['image', server, person.id, 'Primary', 'portrait', person.imageTag],
    enabled: seen && !!person.id,
    staleTime: 300000,
    queryFn: () =>
      desktop.image({ server, id: person.id!, type: 'Primary', size: 'portrait' }).catch(() => ''),
  })
  const role = person.role || occupations[person.type ?? ''] || person.type
  return (
    <div ref={ref} className="cast-member">
      <div className="cast-photo" aria-hidden="true">
        {data && !broken ? (
          <img src={data} alt="" onError={() => failed(true)} />
        ) : (
          Array.from(person.name.trim())[0]
        )}
      </div>
      <b className="truncate" title={person.name}>
        {person.name}
      </b>
      {role && (
        <small className="truncate" title={role}>
          {role}
        </small>
      )}
    </div>
  )
}

function EpisodeCard({
  ep,
  server,
  onPlay,
  onTogglePlayed,
  selected,
  onSelect,
}: {
  ep: Movie
  server: string
  onPlay: () => void
  selected: boolean
  onSelect: () => void
  onTogglePlayed: () => void
}) {
  const { data } = useQuery({
    queryKey: ['image', server, ep.id, ep.image],
    enabled: !!ep.image,
    staleTime: 300000,
    queryFn: () => desktop.image({ server, id: ep.id, type: ep.image! }),
  })
  const watching = ep.duration > ep.resume && ep.resume > 0
  const title = (ep.episodeNumber !== undefined ? '第 ' + ep.episodeNumber + ' 集 · ' : '') + ep.title
  return (
    <article className="ep-card">
      <button
        className="ep-select"
        aria-label={'查看分集详情 ' + title}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="frame ep-frame">
          {data ? <img src={data} alt="" /> : <Film size={24} />}
          {ep.played && (
            <span className="badge-watched" aria-label="已看过">
              <Check size={12} strokeWidth={2.8} />
            </span>
          )}
          {watching && <progress value={ep.resume} max={ep.duration} />}
        </span>
        <span className="ep-meta">
          <strong className="truncate">{title}</strong>
          {ep.duration > 0 && <small>{Math.ceil(ep.duration / 60)} 分钟</small>}
        </span>
        {ep.overview && <span className="ep-overview">{ep.overview}</span>}
      </button>
      <div className="ep-controls">
        <button className="go" aria-label={'播放 ' + title} onClick={onPlay}>
          <Play fill="currentColor" />
        </button>
        <button
          className={'card-watch-btn' + (ep.played ? ' is-played' : '')}
          aria-label={ep.played ? '标记为未看' : '标为已看'}
          title={ep.played ? '标记为未看' : '标为已看'}
          onClick={onTogglePlayed}
        >
          <Check size={13} strokeWidth={2.6} />
        </button>
      </div>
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
  onPlay: (input: PlayInput) => void
  onError: (msg: string) => void
  onFavorite: (item: Movie) => void
}) {
  const qc = useQueryClient()
  const [seasonId, setSeasonId] = useState<string>('')
  const [episodeId, selectEpisode] = useState('')
  const [selection, pick] = useState<StreamSelection & { id: string }>()
  const hero = useRef<HTMLElement>(null)
  const [toggling, setToggling] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['detail', server, id],
    queryFn: () => desktop.detail(id),
  })
  const series = detailQuery.data
  const season =
    series?.seasons.find((s) => s.id === seasonId) ??
    series?.seasons.find((s) => s.indexNumber === series.nextEpisode?.seasonNumber) ??
    series?.seasons[0]
  // A progress refresh can change NextUp while the user is reading this season.
  useEffect(() => {
    if (season) setSeasonId(season.id)
  }, [season?.id])
  const episodesQuery = useQuery({
    queryKey: ['episodes', server, id, season?.id],
    enabled: !!season,
    queryFn: () => desktop.episodes({ seriesId: id, seasonId: season!.id }),
  })
  const episode = episodesQuery.data?.find((ep) => ep.id === episodeId)
  const targetEpisode = episode ?? series?.nextEpisode ?? episodesQuery.data?.[0]
  const episodeQuery = useQuery({
    queryKey: ['detail', server, targetEpisode?.id],
    enabled: !!targetEpisode,
    queryFn: () => desktop.detail(targetEpisode!.id),
  })
  const detail: MediaDetail | undefined = episode
    ? { ...episode, people: [], seasons: [], ...episodeQuery.data }
    : series
  const art = detail?.image ? detail : series
  const backdropQuery = useQuery({
    queryKey: ['image', server, art?.id, art?.image, 'hero'],
    enabled: !!art?.image,
    staleTime: 300000,
    queryFn: () => desktop.image({ server, id: art!.id, type: art!.image!, size: 'hero' }),
  })
  const preview = episode && qc.getQueryData<string>(['image', server, episode.id, episode.image])
  function showEpisode(next: string) {
    selectEpisode(next)
    hero.current?.focus({ preventScroll: true })
    hero.current?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  useEffect(() => {
    if (!episodeId) return
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open], :popover-open')) return
      if (e.key === 'Escape' || (e.altKey && e.key === 'ArrowLeft')) {
        e.preventDefault()
        e.stopPropagation()
        showEpisode('')
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [episodeId])

  const togglePlayed = async (targetId: string, currentPlayed: boolean) => {
    if (toggling) return
    setToggling(true)
    try {
      await desktop.setPlayed({ id: targetId, played: !currentPlayed })
      await Promise.all([
        qc.invalidateQueries({
          queryKey: ['detail', server],
          predicate: (q) => q.queryKey[2] === id || q.queryKey[2] === targetId,
        }),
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
  const people = detail.people.length ? detail.people : (series?.people ?? [])
  const isEpisode = detail.type === 'Episode'
  const episodeLabel = [
    detail.seasonNumber != null ? '第 ' + detail.seasonNumber + ' 季' : '',
    detail.episodeNumber != null ? '第 ' + detail.episodeNumber + ' 集' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const original = isEpisode ? detail.seriesName || series?.title : detail.originalTitle
  const image =
    backdropQuery.data ||
    preview ||
    qc.getQueryData<string>(['image', server, id, series?.image, 'hero'])
  const playTarget = isSeries && targetEpisode ? (episodeQuery.data ?? targetEpisode) : detail
  const media = isSeries ? episodeQuery.data?.mediaInfo : detail.mediaInfo
  const current =
    selection?.id === playTarget.id && selection.sourceId === media?.sourceId ? selection : undefined
  const audioIndex =
    media?.audio.find((t) => t.index === current?.audioIndex)?.index ?? media?.defaultAudio
  const subtitleIndex =
    current?.subtitleIndex === -1
      ? -1
      : (media?.subtitles.find((t) => t.index === current?.subtitleIndex)?.index ??
        media?.defaultSubtitle ??
        -1)
  function choose(change: StreamSelection) {
    pick({ ...current, ...change, id: playTarget.id, sourceId: media?.sourceId })
  }
  function play(itemId: string, fromStart = false) {
    const apply = itemId === playTarget.id && media && (media.audio.length || media.subtitles.length)
    onPlay({
      id: itemId,
      fromStart,
      ...(apply
        ? {
            sourceId: media.sourceId,
            audioIndex,
            subtitleIndex: media.subtitles.length ? subtitleIndex : undefined,
          }
        : {}),
    })
  }
  async function refreshMetadata() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['detail', server] }),
      qc.invalidateQueries({ queryKey: ['catalog'] }),
      qc.invalidateQueries({ queryKey: ['image', server] }),
    ])
  }
  const hasResume = playTarget.resume > 0 && playTarget.duration > playTarget.resume
  const playLabel = isSeries
    ? targetEpisode
      ? `${hasResume ? '继续播放' : '播放'} ${epCode(playTarget)}`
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
      <button className="detail-back" onClick={episode ? () => showEpisode('') : onBack}>
        <ChevronLeft />
        {episode ? '返回剧集' : '返回'}
      </button>

      <section className="detail-hero" ref={hero} tabIndex={-1}>
        <div className="detail-scene" aria-hidden="true">
          {image ? <img src={image} alt="" /> : null}
          <div className="detail-scene-fade" />
        </div>

        <div className="detail-hero-body" key={detail.id}>
          {original && original !== detail.title && <span className="detail-orig">{original}</span>}
          <div className="detail-title-row">
            <h1>{detail.title}</h1>
            <MetadataTools detail={detail} changed={refreshMetadata} failed={onError} />
          </div>
          <div className="detail-meta">
            {detail.year && <span>{detail.year}</span>}
            <span>
              {isEpisode
                ? episodeLabel || '分集'
                : isSeries
                  ? '剧集'
                  : detail.type === 'Movie'
                    ? '电影'
                    : '视频'}
            </span>
            {detail.rating !== undefined && detail.rating > 0 && (
              <span className="detail-rating">
                <Star size={14} fill="currentColor" />
                {detail.rating.toFixed(1)}
              </span>
            )}
            {isSeries && detail.seasons.length > 0 && <span>共 {detail.seasons.length} 季</span>}
            {!isSeries && detail.duration > 0 && <span>{Math.ceil(detail.duration / 60)} 分钟</span>}
            {(detail.genres.length ? detail.genres : (series?.genres ?? [])).slice(0, 3).map((g) => (
              <em key={g}>{g}</em>
            ))}
          </div>
          {detail.overview && <p className="detail-overview">{detail.overview}</p>}

          {media && !!(media.videoLabel || media.audio.length || media.subtitles.length) && (
            <div className="detail-streams">
              {media.videoLabel && (
                <div className="stream-field">
                  <b>视频</b>
                  <span className="truncate" title={media.videoLabel}>
                    {media.videoLabel}
                  </span>
                </div>
              )}
              {audioIndex !== undefined && (
                <StreamPicker
                  kind="audio"
                  options={media.audio}
                  value={audioIndex}
                  select={(audioIndex) => choose({ audioIndex })}
                />
              )}
              <StreamPicker
                kind="subtitle"
                options={media.subtitles}
                value={subtitleIndex}
                select={(subtitleIndex) => choose({ subtitleIndex })}
              />
            </div>
          )}

          <div className="detail-actions">
            <button className="pill primary detail-play" onClick={() => play(playTarget.id)}>
              <Play size={16} fill="currentColor" />
              {playLabel}
            </button>
            {hasResume && (
              <button className="pill detail-sec" onClick={() => play(playTarget.id, true)}>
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

      {season && series && (
        <section className="detail-section">
          <div className="detail-season-head">
            <h2>分集</h2>
            <ChoiceMenu
              name="season"
              label="选择季"
              value={season.id}
              options={series.seasons.map((s) => ({
                value: s.id,
                content: (
                  <>
                    <span className="truncate">{s.name}</span>
                    {s.unplayedCount > 0 && <small>{s.unplayedCount} 集未看</small>}
                  </>
                ),
              }))}
              change={(next) => {
                if (next !== season.id) {
                  selectEpisode('')
                  setSeasonId(next)
                }
              }}
            >
              <span className="truncate">{season.name}</span>
              {season.unplayedCount > 0 && <small>{season.unplayedCount} 集未看</small>}
              <ChevronDown />
            </ChoiceMenu>
          </div>
          {episodesQuery.isLoading && <p className="detail-loading">正在读取分集…</p>}
          {episodesQuery.error && (
            <p className="error">
              分集加载失败 <button onClick={() => episodesQuery.refetch()}>重试</button>
            </p>
          )}
          {episodesQuery.data && (
            <div className="ep-grid">
              {episodesQuery.data.map((ep) => (
                <EpisodeCard
                  key={ep.id}
                  ep={ep}
                  selected={ep.id === episodeId}
                  onSelect={() => showEpisode(ep.id)}
                  server={server}
                  onPlay={() => play(ep.id)}
                  onTogglePlayed={() => void togglePlayed(ep.id, ep.played)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {(specs.length > 0 || people.length > 0) && (
        <section className="detail-section detail-info-grid">
          {people.length > 0 && (
            <div>
              <h2>演职人员</h2>
              <div className="detail-cast">
                {people.map((person, i) => (
                  <CastMember
                    key={[person.id ?? person.name, person.imageTag, i].join('-')}
                    server={server}
                    person={person}
                  />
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
