import { useEffect, useId, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronDown, Play, RotateCcw, Check, Star, Heart, Film } from 'lucide-react'
import { ChoiceMenu } from './ChoiceMenu'
import { MetadataTools } from './MetadataTools'
import type {
  MediaDetail,
  MediaInfo,
  Movie,
  Person,
  PlayInput,
  StreamOption,
  StreamSelection,
} from '../../shared/types'
import { useVisible } from './MediaCard'
import { resumeElapsed } from '../../shared/playbackTime'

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
  if (!bytes || bytes <= 0) return undefined
  if (bytes >= 1024 ** 3) return Number((bytes / 1024 ** 3).toFixed(1)) + ' GB'
  return Math.max(1, Math.round(bytes / 1024 ** 2)) + ' MB'
}

function formatBitrate(bps?: number) {
  if (!bps) return undefined
  return (bps / 1e6).toFixed(1) + ' Mbps'
}

const addedAt = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function MediaDetails({ media, created }: { media?: MediaInfo; created?: string }) {
  const date = created ? Date.parse(created) : NaN
  const specs = [media?.resolution, media?.videoCodec, media?.audioCodec, formatBitrate(media?.bitrate)]
    .filter(Boolean)
    .join(' · ')
  const size = formatSize(media?.size)
  if (!media?.path && !media?.container && !size && !specs && !Number.isFinite(date)) return null
  return (
    <section className="detail-section media-details" aria-label="媒体信息">
      <h2>媒体信息</h2>
      {media?.path && <p className="media-path">{media.path}</p>}
      <div className="media-facts">
        {media?.container && <span>{media.container}</span>}
        {size && <span>{size}</span>}
        {Number.isFinite(date) && <time dateTime={created}>添加于 {addedAt.format(date)}</time>}
        {specs && <span className="media-specs">{specs}</span>}
      </div>
    </section>
  )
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
  const elapsed = resumeElapsed(ep.resume, ep.duration)
  const watching = !!elapsed && ep.duration > 0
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
          {elapsed ? <small>已播 {elapsed}</small> : ep.duration > 0 && <small>{Math.ceil(ep.duration / 60)} 分钟</small>}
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
  const [revision, setRevision] = useState(0)
  const hero = useRef<HTMLElement>(null)
  const watchMenuId = 'watch-' + useId().replace(/[^a-z0-9_-]/gi, '-')
  const watchAnchor = '--' + watchMenuId
  const watchMenuRef = useRef<HTMLDivElement>(null)
  const closeWatchMenu = () => {
    if (watchMenuRef.current?.matches(':popover-open')) watchMenuRef.current.hidePopover()
  }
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
        qc.invalidateQueries({ queryKey: ['detail', server] }),
        qc.invalidateQueries({ queryKey: ['episodes', server] }),
        qc.invalidateQueries({ queryKey: ['catalog'] }),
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
  const playable = isSeries ? episodeQuery.data : detail
  const versions = playable?.mediaInfo
    ? [playable.mediaInfo, ...(playable.otherVersions ?? [])]
    : []
  const media = (selection?.id === playTarget.id
    ? versions.find((v) => v.sourceId === selection.sourceId)
    : undefined) ?? versions[0]
  function versionLabel(v: MediaInfo, index: number) {
    return ['版本 ' + (index + 1), v.videoLabel || v.container, formatSize(v.size)]
      .filter(Boolean)
      .join(' · ')
  }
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
    const apply = itemId === playTarget.id && media &&
      (versions.length > 1 || media.audio.length || media.subtitles.length)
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
  async function refreshMetadata(textOnly = false) {
    const updates = [
      qc.invalidateQueries({ queryKey: ['detail', server] }),
      qc.invalidateQueries({ queryKey: ['catalog'] }),
      // The current season is a separate query from the series detail. Refresh it
      // in place so the newly selected language appears without leaving the page.
      qc.invalidateQueries({ queryKey: ['episodes', server, id] }),
    ]
    if (!textOnly) updates.push(qc.invalidateQueries({ queryKey: ['image', server] }))
    await Promise.all(updates)
    setRevision(n => n + 1)
  }
  const elapsed = resumeElapsed(playTarget.resume, playTarget.duration)
  const hasResume = elapsed !== undefined
  const playLabel = isSeries
    ? targetEpisode
      ? `${hasResume ? '继续播放' : '播放'} ${epCode(playTarget)}`
      : '播放剧集'
    : hasResume
      ? '继续播放'
      : '立即播放'

  return (
    <div className="detail-shell">
      <button className="detail-back" onClick={episode ? () => showEpisode('') : onBack}>
        <ChevronLeft />
        {episode ? '返回剧集' : '返回'}
      </button>
      <MetadataTools detail={detail} isLocal={server === 'local'} changed={refreshMetadata} failed={onError} onDeleted={episode ? () => showEpisode('') : onBack} />

      <section className="detail-hero" ref={hero} tabIndex={-1}>
        <div className="detail-scene" aria-hidden="true">
          {image && <SceneImage src={image} />}
          <div className="detail-scene-fade" />
        </div>

        <div className="detail-hero-body" key={detail.id}>
          {original && original !== detail.title && <span className="detail-orig">{original}</span>}
          <div className="detail-title-row">
            <h1 key={revision}>{detail.title}</h1>
          </div>
          <div key={'meta-' + revision} className="detail-meta">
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
          {detail.overview && <p key={'overview-' + revision} className="detail-overview">{detail.overview}</p>}

          {media && !!(versions.length > 1 || media.videoLabel || media.audio.length || media.subtitles.length) && (
            <div className="detail-streams">
              {versions.length > 1 ? (
                <div className="stream-field">
                  <b>视频</b>
                  <ChoiceMenu
                    name="version"
                    label="选择视频版本"
                    value={media.sourceId!}
                    options={versions.map((v, i) => ({
                      value: v.sourceId!,
                      content: <span className="truncate">{versionLabel(v, i)}</span>,
                    }))}
                    change={(sourceId) => {
                      if (sourceId !== media.sourceId) pick({ id: playTarget.id, sourceId })
                    }}
                  >
                    <span className="truncate">{versionLabel(media, versions.indexOf(media))}</span>
                    <ChevronDown />
                  </ChoiceMenu>
                </div>
              ) : media.videoLabel && (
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
              {elapsed && <small className="resume-stamp">已播 {elapsed}</small>}
            </button>
            {hasResume && (
              <button className="pill detail-sec" onClick={() => play(playTarget.id, true)}>
                <RotateCcw size={15} />
                从头播放
              </button>
            )}
            {isSeries ? (
              <div className="detail-watch-tool">
                <button
                  type="button"
                  className={`pill detail-watch detail-watch-trigger ${detail.played ? 'is-played' : ''}`}
                  style={{ anchorName: watchAnchor }}
                  disabled={toggling}
                  aria-haspopup="menu"
                  popoverTarget={watchMenuId}
                >
                  <Check size={15} strokeWidth={2.5} />
                  {detail.played ? '已看过' : '标为已看'}
                  <ChevronDown size={14} />
                </button>
                <div
                  ref={watchMenuRef}
                  id={watchMenuId}
                  className="choice-menu detail-watch-menu"
                  style={{ positionAnchor: watchAnchor }}
                  popover="auto"
                  role="menu"
                  aria-label="标记观看状态"
                >
                  {playTarget && playTarget.id !== detail.id && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeWatchMenu()
                        void togglePlayed(playTarget.id, playTarget.played)
                      }}
                    >
                      <Check size={15} />
                      <span>{playTarget.played ? '标为未看' : '标为已看'} · 当前集</span>
                      <small>{epCode(playTarget) || playTarget.title}</small>
                    </button>
                  )}
                  {season && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeWatchMenu()
                        void togglePlayed(season.id, season.unplayedCount === 0)
                      }}
                    >
                      <Check size={15} />
                      <span>{season.unplayedCount === 0 ? '标为未看' : '标为已看'} · {season.name}</span>
                      {season.unplayedCount > 0 && <small>{season.unplayedCount} 集未看</small>}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      closeWatchMenu()
                      void togglePlayed(detail.id, detail.played)
                    }}
                  >
                    <Check size={15} />
                    <span>{detail.played ? '标为未看' : '标为已看'} · 整部剧集</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                className={`pill detail-watch ${detail.played ? 'is-played' : ''}`}
                disabled={toggling}
                aria-pressed={detail.played}
                onClick={() => void togglePlayed(detail.id, detail.played)}
              >
                <Check size={15} strokeWidth={2.5} />
                {detail.played ? '已看过' : '标为已看'}
              </button>
            )}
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

      {(isEpisode || isSeries) && (
        <MediaDetails media={isSeries ? detail.mediaInfo : media} created={detail.dateCreated} />
      )}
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
          {season.overview && <p className="season-overview" aria-label="本季简介">{season.overview}</p>}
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

      {people.length > 0 && (
        <section className="detail-section">
          <h2>演职人员</h2>
          <div className="detail-cast" key={revision}>
            {people.map((person, i) => (
              <CastMember
                key={[person.id ?? person.name, person.imageTag, i].join('-')}
                server={server}
                person={person}
              />
            ))}
          </div>
        </section>
      )}
      {!isSeries && !isEpisode && <MediaDetails media={media} created={detail.dateCreated} />}
    </div>
  )
}

function SceneImage({ src }: { src: string }) {
  const [current, setCurrent] = useState('')
  return (
    <>
      {current && <img alt="" src={current} />}
      {current !== src && (
        <img key={src} alt="" src={src} className="scene-incoming"
          onLoad={event => {
            const image = event.currentTarget
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) setCurrent(src)
            else image.classList.add('ready')
          }}
          onAnimationEnd={() => setCurrent(src)}
        />
      )}
    </>
  )
}
