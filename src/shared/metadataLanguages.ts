/** User-visible locale preferences. 'original' uses the TMDB original language;
 * 'inherit' is represented by an absent override field. */
export const metadataKinds = ['movie', 'series', 'season', 'episode'] as const
export type MetadataKind = typeof metadataKinds[number]
export type MetadataField = 'title' | 'overview'
export type MetadataLanguage = string
export type FieldLanguages = Record<MetadataField, MetadataLanguage>
export type MetadataLanguages = FieldLanguages & Partial<Record<MetadataKind, Partial<FieldLanguages>>>

export const metadataLanguageOptions = [
  { value: 'original', label: '原始语言' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'ja-JP', label: '日本語' },
  { value: 'ko-KR', label: '한국어' },
  { value: 'fr-FR', label: 'Français' },
  { value: 'de-DE', label: 'Deutsch' },
  { value: 'es-ES', label: 'Español' },
  { value: 'it-IT', label: 'Italiano' },
  { value: 'pt-BR', label: 'Português (Brasil)' },
  { value: 'ru-RU', label: 'Русский' },
  { value: 'ar', label: 'العربية' },
  { value: 'th-TH', label: 'ไทย' },
  { value: 'vi-VN', label: 'Tiếng Việt' },
  { value: 'id-ID', label: 'Bahasa Indonesia' },
  { value: 'hi-IN', label: 'हिन्दी' },
] as const

export function normalizeMetadataLanguage(value: string): string | undefined {
  const [language, region, ...rest] = value.trim().split('-')
  if (language.toLowerCase() === 'original' && region === undefined) return 'original'
  if (!/^[a-z]{2}$/i.test(language) || (region !== undefined && !/^[a-z]{2}$/i.test(region)) || rest.length) return undefined
  return language.toLowerCase() + (region ? '-' + region.toUpperCase() : '')
}
export function isMetadataLanguage(value: string) {
  return normalizeMetadataLanguage(value) === value
}

export function defaultMetadataLanguages(language = 'zh-CN'): MetadataLanguages {
  const chosen = normalizeMetadataLanguage(language) ?? 'zh-CN'
  return { title: chosen, overview: chosen }
}

export function fieldLanguage(languages: MetadataLanguages, kind: MetadataKind, field: MetadataField) {
  return languages[kind]?.[field] ?? languages[field]
}

/** Resolve a two-letter original language to a request locale, not a
 * statement about region. Unknown regions remain language-only. */
export function originalRequestLocale(language?: string): string | undefined {
  const original = language?.trim()
  if (!original || original === 'original') return undefined
  if (/^[a-z]{2}-[A-Z]{2}$/.test(original)) return original
  if (!/^[a-z]{2}$/.test(original)) return undefined
  const conventional: Record<string, string> = { en: 'en-US', ja: 'ja-JP', ko: 'ko-KR', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', it: 'it-IT' }
  return conventional[original] ?? original
}
