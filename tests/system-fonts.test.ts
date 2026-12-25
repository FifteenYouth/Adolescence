import { afterEach, describe, expect, it } from 'vitest'
import {
  isSafeFontFamily,
  listSystemFonts,
  normalizeSystemFonts,
  setFontEnumeratorForTest,
} from '../src/main/fonts'

afterEach(() => {
  setFontEnumeratorForTest(null)
})

describe('system fonts', () => {
  it('validates font family names and rejects option injection or delimiters', () => {
    expect(isSafeFontFamily('Microsoft YaHei')).toBe(true)
    expect(isSafeFontFamily('Noto Sans SC')).toBe(true)
    expect(isSafeFontFamily('Adobe 黑体 Std R')).toBe(true)
    expect(isSafeFontFamily('')).toBe(false)
    expect(isSafeFontFamily('   ')).toBe(false)
    expect(isSafeFontFamily('--load-scripts')).toBe(false)
    expect(isSafeFontFamily("Arial';evil")).toBe(false)
    expect(isSafeFontFamily('Arial\n--vo=null')).toBe(false)
    expect(isSafeFontFamily('A'.repeat(121))).toBe(false)
  })

  it('deduplicates, filters symbol fonts, preserves localized labels, and sorts CJK first', () => {
    const result = normalizeSystemFonts([
      { family: 'Consolas', label: 'Consolas' },
      { family: 'Arial', label: 'Arial' },
      { family: 'arial', label: 'Arial Dup' },
      { family: 'Segoe Fluent Icons', label: 'Segoe Fluent Icons' },
      { family: 'Wingdings', label: 'Wingdings' },
      { family: '--bad-font', label: '--bad-font' },
      { family: 'Microsoft YaHei', label: '微软雅黑' },
      { family: 'Source Han Sans SC', label: '思源黑体' },
      { family: 'SimHei', label: '黑体' },
      { family: 'FZDengXian-H-GBK', label: '方正粗等线_GBK' },
      { family: 'Broken', label: 'bad"label' },
    ])
    expect(result.some((f) => f.family === 'Segoe Fluent Icons')).toBe(false)
    expect(result.some((f) => f.family === 'Wingdings')).toBe(false)
    expect(result.some((f) => f.family === '--bad-font')).toBe(false)
    expect(result.filter((f) => f.family.toLowerCase() === 'arial')).toHaveLength(1)
    expect(result.find((f) => f.family === 'Broken')).toEqual({
      family: 'Broken',
      label: 'Broken',
      cjk: false,
    })
    // CJK entries come before Latin entries
    const firstNonCjk = result.findIndex((f) => !f.cjk)
    expect(firstNonCjk).toBe(4)
    expect(result.slice(0, 4).every((f) => f.cjk)).toBe(true)
    expect(result.slice(4).map((f) => f.family)).toEqual(['Arial', 'Broken', 'Consolas'])
    expect(result.find((f) => f.family === 'Microsoft YaHei')?.label).toBe('微软雅黑')
  })

  it('caches detected fonts until explicit refresh', async () => {
    let calls = 0
    setFontEnumeratorForTest(async () => {
      calls++
      return [{ family: calls === 1 ? 'Alpha Font' : 'Beta Font', label: calls === 1 ? 'Alpha Font' : 'Beta Font' }]
    })
    const first = await listSystemFonts()
    const second = await listSystemFonts()
    expect(calls).toBe(1)
    expect(first[0].family).toBe('Alpha Font')
    expect(second[0].family).toBe('Alpha Font')

    const refreshed = await listSystemFonts(true)
    expect(calls).toBe(2)
    expect(refreshed[0].family).toBe('Beta Font')
  })
})
