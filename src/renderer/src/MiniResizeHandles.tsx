import { useEffect, useRef, type PointerEvent } from 'react'
import { resizeEdges, type ResizeEdge } from '../../shared/miniWindow'
import type { PlayerWindowCommand } from '../../shared/types'

const send = (cmd: Extract<PlayerWindowCommand, { action: 'miniResize' }>) => {
  void window.desktop.playerWindow(cmd).catch(() => {})
}

/** Windows hit-tests the top HUD child, not the native mpv host behind it.
 * Capture the pointer here; only the host changes size and drives HUD bounds. */
export function MiniResizeHandles() {
  const tracking = useRef<{ id: number; x: number; y: number; dx: number; dy: number; frame?: number } | null>(null)
  const cancel = () => {
    const drag = tracking.current
    if (!drag) return
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame)
    tracking.current = null
    send({ action: 'miniResize', phase: 'end' })
  }
  useEffect(() => {
    window.addEventListener('blur', cancel)
    return () => { window.removeEventListener('blur', cancel); cancel() }
  }, [])
  function start(e: PointerEvent<HTMLSpanElement>, edge: ResizeEdge) {
    if (e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    e.stopPropagation()
    cancel()
    e.currentTarget.setPointerCapture(e.pointerId)
    tracking.current = { id: e.pointerId, x: e.screenX, y: e.screenY, dx: 0, dy: 0 }
    send({ action: 'miniResize', phase: 'start', edge })
  }
  function move(e: PointerEvent<HTMLSpanElement>) {
    const drag = tracking.current
    if (!drag || drag.id !== e.pointerId) return
    e.stopPropagation()
    drag.dx = e.screenX - drag.x
    drag.dy = e.screenY - drag.y
    if (drag.frame !== undefined) return
    drag.frame = requestAnimationFrame(() => {
      drag.frame = undefined
      if (tracking.current === drag) send({ action: 'miniResize', phase: 'move', dx: drag.dx, dy: drag.dy })
    })
  }
  function end(e: PointerEvent<HTMLSpanElement>) {
    const drag = tracking.current
    if (!drag || drag.id !== e.pointerId) return
    e.stopPropagation()
    if (e.type === 'pointerup') send({ action: 'miniResize', phase: 'move', dx: e.screenX - drag.x, dy: e.screenY - drag.y })
    cancel()
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  return <div className="mini-resize-layer">
    {resizeEdges.map((edge) => <span
      key={edge} data-resize-edge={edge} className="mini-resize-handle"
      tabIndex={edge === 'se' ? 0 : undefined}
      role={edge === 'se' ? 'group' : undefined}
      aria-label={edge === 'se' ? '调整小窗大小（方向键缩放）' : undefined}
      aria-hidden={edge === 'se' ? undefined : true}
      onPointerDown={(e) => start(e, edge)} onPointerMove={move}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (edge !== 'se' || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault(); e.stopPropagation()
        const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
        const delta = (e.shiftKey ? 48 : 16) * (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1)
        send({ action: 'miniResize', phase: 'start', edge: horizontal ? 'e' : 's' })
        send({ action: 'miniResize', phase: 'move', dx: horizontal ? delta : 0, dy: horizontal ? 0 : delta })
        send({ action: 'miniResize', phase: 'end' })
      }}
    />)}
  </div>
}
