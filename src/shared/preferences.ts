export type SkipMode = 'off' | 'ask' | 'auto'
export type Preferences = {
  autoplay: boolean
  speed: number
  hwdec: 'auto-safe' | 'd3d11va' | 'no'
  intro: SkipMode
  credits: SkipMode
  introSeconds: number
  creditsSeconds: number
  font: string
  size: number
  color: string
  outline: number
  position: number
  overrideAss: boolean
  cacheMB: number
  cacheSeconds: number
}
export const defaults: Preferences = {
  autoplay: true,
  speed: 1,
  hwdec: 'auto-safe',
  intro: 'ask',
  credits: 'ask',
  introSeconds: 0,
  creditsSeconds: 0,
  font: 'Microsoft YaHei',
  size: 38,
  color: '#FFFFFF',
  outline: 1.5,
  position: 100,
  overrideAss: false,
  cacheMB: 150,
  cacheSeconds: 120,
}
export const fonts = ['Microsoft YaHei', 'SimHei', 'SimSun', 'Arial', 'sans-serif']
export const colors = ['#FFFFFF', '#FFE48C', '#A7E6FF', '#B4F5CC', '#FFBBC3']
export type Segment = { kind: 'intro' | 'credits'; start: number; end: number }
