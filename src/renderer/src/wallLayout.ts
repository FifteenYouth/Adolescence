import { pageSize } from '../../shared/types'

export function wallLayout(width: number, height: number, scrollTop: number, total: number) {
  const gap = 20
  const columns = Math.max(2, Math.floor((width + gap) / 228))
  const stride = Math.ceil((((width - gap * (columns - 1)) / columns) * 9) / 16) + 78
  const rows = Math.ceil(total / columns)
  const first = Math.max(0, Math.floor(scrollTop / stride) - 2)
  const last = Math.min(rows, Math.ceil((scrollTop + height) / stride) + 2)
  const start = first * columns,
    end = Math.min(total, last * columns)
  const offsets: number[] = []
  for (let n = Math.floor(start / pageSize) * pageSize; n < end; n += pageSize) offsets.push(n)
  return { columns, stride, rows, start, end, offsets }
}
