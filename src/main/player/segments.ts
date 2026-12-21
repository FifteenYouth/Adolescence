import type { Preferences, Segment } from '../../shared/preferences'

export type Chapter = { time: number; name: string; marker: string }
export function chapters(raw: unknown): Chapter[] {
  if (!Array.isArray(raw)) return []
  const entries: Chapter[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const time =
      typeof entry.StartPositionTicks === 'number' ? entry.StartPositionTicks / 10_000_000 : entry.time
    if (!Number.isFinite(time) || time < 0) continue
    const name = entry.Name ?? entry.title
    entries.push({
      time,
      name: typeof name === 'string' ? name.trim() : '',
      marker: typeof entry.MarkerType === 'string' ? entry.MarkerType.toLowerCase() : '',
    })
  }
  return entries.sort((a, b) => a.time - b.time)
}

const markerNames: Record<string, string> = {
  introstart: '片头', introend: '正片', creditsstart: '片尾', creditsend: '片尾后',
}

// Merge near-identical server/file chapter boundaries only for display. Keep exact skip ranges.
export function timelineChapters(list: Chapter[], duration: number) {
  const points: { time: number; title: string }[] = []
  for (const c of list) {
    if (c.time >= duration || points.length >= 1000) break
    const name = /https?:|api_key|token=/i.test(c.name) ? '' : c.name.slice(0, 120)
    const marker = Object.hasOwn(markerNames, c.marker) ? markerNames[c.marker] : ''
    const last = points.at(-1)
    if (last && c.time - last.time < 0.25) {
      if (name) last.title = name
      continue
    }
    points.push({ time: c.time, title: name || marker || '章节 ' + (points.length + 1) })
  }
  return points
}

// Prefer server markers. A named OP/ED ends at the next chapter, preserving post-credit scenes.
export function segments(
  list: Chapter[],
  duration: number,
  episode: boolean,
  p: Preferences,
): Segment[] {
  if (!Number.isFinite(duration) || duration <= 0) return []
  const valid = list.filter((c) => c.time <= duration)
  const first = (marker: string) => valid.find((c) => c.marker === marker)
  const next = (c: Chapter) => valid.find((n) => n.time > c.time)
  const intro = first('introstart')
  const introEnd = first('introend')
  const op = valid.find((c) =>
    /^(?:op\d*|opening(?: theme)?|intro|片头(?:曲)?|片頭(?:曲)?|オープニング)(?:$|[\s:：-])/i.test(
      c.name,
    ),
  )
  const credits = first('creditsstart')
  const ed = valid.find((c) =>
    /^(?:ed\d*|ending(?: theme)?|(?:end )?credits|片尾(?:曲)?|エンディング)(?:$|[\s:：-])/i.test(c.name),
  )
  const result: Segment[] = []
  const add = (kind: Segment['kind'], start: number, end: number) => {
    if (p[kind] === 'off' || end - start < 1 || start < 0 || end > duration || end - start >= duration)
      return
    if (kind === 'intro' && end === duration) return
    if (result.some((s) => s.end > start)) return
    result.push({ kind, start, end })
  }
  if (intro && introEnd) add('intro', intro.time, introEnd.time)
  else if (op) {
    // Some files only name OP and ED. Never treat the entire story between them as an opening.
    const end = next(op)?.time
    if (end !== undefined && end - op.time < duration / 2) add('intro', op.time, end)
  } else if (!intro && !introEnd && episode && p.introSeconds < duration / 2)
    add('intro', 0, p.introSeconds)
  if (credits) add('credits', credits.time, first('creditsend')?.time ?? next(credits)?.time ?? duration)
  else if (ed) add('credits', ed.time, next(ed)?.time ?? duration)
  else if (episode && p.creditsSeconds < duration / 2)
    add('credits', duration - p.creditsSeconds, duration)
  return result
}
