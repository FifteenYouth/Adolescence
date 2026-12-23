export function clock(n: number) {
  if (!Number.isFinite(n) || n < 0) return '00:00'
  const h = Math.floor(n / 3600)
  const m = Math.floor(n / 60) % 60
  const s = Math.floor(n % 60)
  if (h > 0) return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':')
  return [m, s].map((x) => String(x).padStart(2, '0')).join(':')
}

// A known end position is not resumable. Some providers save progress before
// they know the duration, so elapsed time must not depend on a total being present.
export function resumeElapsed(resume: number, duration: number) {
  if (!Number.isFinite(resume) || resume < 1 || (duration > 0 && resume >= duration))
    return undefined
  return clock(resume)
}
