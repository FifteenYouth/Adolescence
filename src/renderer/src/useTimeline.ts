import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import type { Playback } from '../../shared/types'

// Preview locally while scrubbing. Only the release position reaches the decoder.
export function useTimeline(p: Playback) {
  const [preview, setPreview] = useState<number>()
  const revision = useRef(0)
  const cancel = () => {
    revision.current++
    setPreview(undefined)
  }
  useEffect(cancel, [p.queueIndex, p.itemId, p.variant, p.status === 'loading'])
  const commit = (time: number, scrub: boolean) => {
    const request = ++revision.current
    setPreview(time)
    void window.desktop.control({ action: 'seek', time, scrub }).finally(() => {
      if (request === revision.current) setPreview(undefined)
    })
  }
  const position = preview ?? p.seekTarget ?? p.time
  const slider: InputHTMLAttributes<HTMLInputElement> = {
    type: 'range',
    'aria-label': '进度',
    min: 0,
    max: p.duration || 1,
    step: 0.1,
    disabled: !p.duration || p.status === 'loading',
    value: Math.min(position, p.duration || 1),
    onChange: (e) => {
      revision.current++
      setPreview(+e.currentTarget.value)
    },
    onPointerDown: (e) => {
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerUp: (e) => commit(+e.currentTarget.value, !e.shiftKey),
    onPointerCancel: cancel,
    onKeyUp: (e) => {
      if (preview !== undefined && /^(Arrow(Left|Right|Up|Down)|PageUp|PageDown|Home|End)$/.test(e.key))
        commit(+e.currentTarget.value, false)
    },
  }
  return { slider, position, dragging: preview !== undefined }
}
