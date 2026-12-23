import { useEffect, useRef, useState, type InputHTMLAttributes, type PointerEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { Bookmark, Playback } from '../../shared/types'

export function clock(n: number) {
  if (!Number.isFinite(n) || n < 0) return '00:00'
  const h = Math.floor(n / 3600)
  const m = Math.floor(n / 60) % 60
  const s = Math.floor(n % 60)
  if (h > 0) return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':')
  return [m, s].map((x) => String(x).padStart(2, '0')).join(':')
}

function nearestCached(cache: Map<number, string>, second: number, radius: number) {
  let best = ''
  let bestDist = radius + 1
  for (const [k, url] of cache) {
    const dist = Math.abs(k - second)
    if (dist < bestDist) {
      bestDist = dist
      best = url
    }
  }
  return best
}

function Thumbnail({
  timelineId,
  second,
  remote,
  duration,
  cache,
}: {
  timelineId: string
  second: number
  remote: boolean
  duration: number
  cache: Map<number, string>
}) {
  const [image, setImage] = useState<{ url: string; empty?: boolean }>(() => {
    const hit = cache.get(second)
    if (hit) return { url: hit, empty: false }
    if (!remote) {
      const placeholder = nearestCached(cache, second, Math.max(4, Math.ceil(duration / 32)))
      if (placeholder) return { url: placeholder, empty: false }
    }
    return { url: '' }
  })
  const activeRef = useRef(true)
  const inFlightRef = useRef(false)
  const queuedRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    activeRef.current = true
    inFlightRef.current = false
    queuedRef.current = undefined
    return () => {
      activeRef.current = false
      queuedRef.current = undefined
      void window.desktop.preview({ timelineId, time: null }).catch(() => {})
    }
  }, [timelineId])

  useEffect(() => {
    const hit = cache.get(second)
    if (hit) {
      queuedRef.current = undefined
      setImage({ url: hit, empty: false })
      return
    }
    if (!remote) {
      // Keep the previous image visible; only pick a nearby cached frame if none is shown yet.
      setImage((prev) => {
        if (prev.url) return prev
        const placeholder = nearestCached(cache, second, Math.max(4, Math.ceil(duration / 32)))
        return placeholder ? { url: placeholder, empty: false } : prev
      })
      queuedRef.current = second
      if (inFlightRef.current) return
      const pump = async () => {
        while (activeRef.current && queuedRef.current !== undefined) {
          const target = queuedRef.current
          queuedRef.current = undefined
          const cached = cache.get(target)
          if (cached) {
            setImage({ url: cached, empty: false })
            continue
          }
          inFlightRef.current = true
          const url = await window.desktop.preview({ timelineId, time: target }).catch(() => '')
          inFlightRef.current = false
          if (!activeRef.current) return
          if (url) {
            cache.set(target, url)
            setImage({ url, empty: false })
          } else if (queuedRef.current === undefined) {
            setImage((prev) => (prev.url ? prev : { url: '', empty: true }))
          }
        }
      }
      void pump()
      return
    }
    // Remote streams keep a short settle debounce so sweeping doesn't spawn excess decoders.
    let active = true
    const timer = setTimeout(() => {
      window.desktop
        .preview({ timelineId, time: second })
        .catch(() => '')
        .then((url) => {
          if (!active || !activeRef.current) return
          if (url) {
            cache.set(second, url)
            setImage({ url, empty: false })
          } else {
            setImage((prev) => (prev.url ? prev : { url: '', empty: true }))
          }
        })
    }, 16)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [timelineId, second, remote, duration, cache])

  if (image.empty && !image.url) return null
  return (
    <div className="seek-frame">
      {image.url ? (
        <img src={image.url} alt="" onError={() => setImage({ url: '', empty: true })} />
      ) : (
        <LoaderCircle aria-label="正在读取预览" size={18} />
      )}
    </div>
  )
}

export function SeekBar({
  p,
  slider,
  current,
  menuOpen,
  bookmarks,
}: {
  p: Playback
  slider: InputHTMLAttributes<HTMLInputElement>
  current: number
  menuOpen: boolean
  bookmarks?: Bookmark[]
}) {
  const [showTotal, setTotal] = useState(() => localStorage.getItem('timeline-clock') === 'total')
  const [fraction, hover] = useState<number>()
  const { duration, chapters = [], timelineId, cacheRanges, remote } = p
  const cacheRef = useRef(new Map<number, string>())
  useEffect(() => {
    cacheRef.current.clear()
  }, [timelineId])
  const disabled = !!slider.disabled || menuOpen || p.controlsHidden || p.boostSpeed !== undefined
  useEffect(() => {
    hover(undefined)
  }, [timelineId, disabled])
  function point(e: PointerEvent<HTMLInputElement>) {
    if (disabled) return
    const bounds = e.currentTarget.getBoundingClientRect()
    // The range thumb travels between two half-thumb insets.
    hover(Math.max(0, Math.min(1, (e.clientX - bounds.left - 5.5) / (bounds.width - 11))))
  }
  const target = fraction === undefined || disabled ? undefined : fraction * duration
  const title = target == null ? '' : chapters.findLast((c) => c.time <= target)?.title
  const clockAction = showTotal ? '显示剩余时间' : '显示总时长'
  return (
    <div className="hud-seek-row">
      <time>{clock(current)}</time>
      <div className="seek-area">
        <div className="seek-track" aria-hidden="true">
          {duration > 0 &&
            cacheRanges?.map((range, index) => {
              const start = Math.max(0, Math.min(duration, range.start))
              const end = Math.max(0, Math.min(duration, range.end))
              if (end <= start) return null
              return (
                <i
                  className="seek-buffered"
                  key={`${index}-${start}`}
                  style={{
                    left: (start / duration) * 100 + '%',
                    width: ((end - start) / duration) * 100 + '%',
                  }}
                />
              )
            })}
          <div
            className="seek-fill"
            style={{ width: (duration ? (current / duration) * 100 : 0) + '%' }}
          />
          {chapters.map(
            (chapter) =>
              chapter.time > 0 &&
              chapter.time < duration && (
                <i
                  className="seek-mark"
                  key={chapter.time}
                  style={{ left: (chapter.time / duration) * 100 + '%' }}
                />
              ),
          )}
          {duration > 0 &&
            bookmarks?.map((b) => {
              if (!Number.isFinite(b.time) || b.time < 0 || b.time > duration) return null
              return (
                <i
                  className="seek-bookmark"
                  key={b.id}
                  title={b.note || clock(b.time)}
                  style={{ left: (b.time / duration) * 100 + '%' }}
                />
              )
            })}
          {fraction != null && (
            <i className="seek-pointer" style={{ left: fraction * 100 + '%' }} />
          )}
        </div>
        <input
          {...slider}
          className="hud-slider hud-seek"
          aria-valuetext={clock(current) + ' / ' + clock(duration)}
          onPointerEnter={point}
          onPointerMove={point}
          onPointerLeave={() => hover(undefined)}
          onPointerCancel={(e) => {
            hover(undefined)
            slider.onPointerCancel?.(e)
          }}
        />
        {target != null && (
          <div
            className="seek-preview"
            style={{
              left: `clamp(96px, calc(5.5px + (100% - 11px) * ${fraction}), calc(100% - 96px))`,
            }}
          >
            {timelineId && !p.buffering && !p.seeking && (
              <Thumbnail
                key={timelineId}
                timelineId={timelineId}
                second={Math.floor(target)}
                remote={!!remote}
                duration={duration}
                cache={cacheRef.current}
              />
            )}
            <div className="seek-caption">
              <time>{clock(target)}</time>
              {title && <span className="truncate">{title}</span>}
            </div>
          </div>
        )}
      </div>
      <button
        className="seek-clock"
        aria-label={clockAction}
        title={clockAction}
        onClick={() => {
          localStorage.setItem('timeline-clock', showTotal ? 'remaining' : 'total')
          setTotal(!showTotal)
        }}
      >
        {showTotal ? clock(duration) : '-' + clock(Math.max(0, duration - current))}
      </button>
    </div>
  )
}
