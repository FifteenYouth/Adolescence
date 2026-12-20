import type { Track } from '../../shared/types'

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
