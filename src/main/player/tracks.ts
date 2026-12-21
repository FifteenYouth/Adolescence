import type { Track } from '../../shared/types'
import type { TrackHint } from './queue'

// Emby indexes all streams together. mpv uses separate IDs for each track type.
export function initialTrack(hint: TrackHint, type: Track['type'], tracks: Track[]) {
  const candidates = tracks.filter((t) => t.type === type && !!t.external === hint.external)
  if (hint.external)
    return candidates.find((t) => t.title?.split(' · ')[0] === '外挂字幕 ' + (hint.ordinal + 1))
  return candidates.find((t) => t.streamIndex === hint.index) ?? candidates[hint.ordinal]
}

// mpv assigns new track IDs for every file. Match the selected language and
// track description instead of blindly reusing the previous file's ID.
export function matchTrack(preferred: Track, tracks: Track[]) {
  const candidates = tracks.filter(
    (t) =>
      t.type === preferred.type &&
      (!preferred.lang || preferred.lang.toLowerCase() === t.lang?.toLowerCase()),
  )
  const exact = candidates.find(
    (t) => t.title && t.title === preferred.title && t.external === preferred.external,
  )
  if (exact) return exact
  if (!preferred.lang)
    return candidates.find(
      (t) =>
        t.id === preferred.id &&
        t.codec === preferred.codec &&
        t.external === preferred.external &&
        t.title === preferred.title,
    )
  return (
    candidates.find((t) => t.external === preferred.external && t.codec === preferred.codec) ??
    candidates[0]
  )
}
