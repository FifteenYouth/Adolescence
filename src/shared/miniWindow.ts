/** All coordinates/sizes are Electron device-independent pixels, not desktop physical pixels. */
export const resizeEdges = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const
export type ResizeEdge = (typeof resizeEdges)[number]
type Rect = { x: number; y: number; width: number; height: number }
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

export function miniRatio(displayAspect?: number, override?: string, rotation = 0) {
  const [w, h] = (override ?? '').split(':').map(Number)
  let ratio = w > 0 && h > 0 ? w / h : displayAspect
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0) ratio = 16 / 9
  if (rotation === 90 || rotation === 270) ratio = 1 / ratio
  return clamp(ratio, 1 / 4, 4)
}
export function miniLimits(work: Rect, ratio: number) {
  const maxWidth = Math.max(1, Math.floor(Math.min(work.width, work.height * ratio)))
  const minWidth = Math.min(maxWidth, Math.max(320, Math.ceil(180 * ratio)))
  return { minWidth, minHeight: Math.min(work.height, Math.round(minWidth / ratio)), maxWidth }
}
function miniBounds(x: number, y: number, width: number, work: Rect, ratio: number): Rect {
  const height = Math.max(1, Math.round(width / ratio))
  return {
    x: Math.round(clamp(x, work.x, work.x + work.width - width)),
    y: Math.round(clamp(y, work.y, work.y + work.height - height)), width, height,
  }
}
export function initialMiniBounds(work: Rect, ratio: number) {
  const { minWidth, maxWidth } = miniLimits(work, ratio)
  const width = clamp(Math.round(Math.min(640, 380 * ratio)), minWidth, maxWidth)
  return miniBounds(work.x + work.width - width - 20, work.y + work.height - width / ratio - 20, width, work, ratio)
}
export function resizeMiniBounds(start: Rect, work: Rect, ratio: number, edge: ResizeEdge, dx: number, dy: number): Rect {
  const left = edge.includes('w'), right = edge.includes('e'), top = edge.includes('n'), bottom = edge.includes('s')
  const dw = left ? -dx : dx, dh = top ? -dy : dy
  // Project a corner drag onto the aspect diagonal; an edge uses just its axis.
  const delta = (left || right) && (top || bottom)
    ? (dw * ratio * ratio + dh * ratio) / (ratio * ratio + 1)
    : (left || right) ? dw : dh * ratio
  const { minWidth, maxWidth } = miniLimits(work, ratio)
  const width = clamp(Math.round(start.width + delta), minWidth, maxWidth)
  const height = Math.round(width / ratio)
  const x = start.x + (left ? start.width - width : right ? 0 : (start.width - width) / 2)
  const y = start.y + (top ? start.height - height : bottom ? 0 : (start.height - height) / 2)
  return miniBounds(x, y, width, work, ratio)
}
