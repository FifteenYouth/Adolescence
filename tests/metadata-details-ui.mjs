// Build first. This exercises the real detail/season/episode queries and menu,
// replacing only local IPC + its data store; no external credentials are used.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { defaults } from '../src/shared/preferences.ts'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--disable-dev-shm-usage', '--disable-gpu'] })
try {
  const ctx = await browser.newContext({ viewport: { width: 1190, height: 780 } })
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://app.test') return route.abort()
    const path = decodeURIComponent(url.pathname.slice(1) || 'index.html')
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' }
    try { await route.fulfill({ body: await readFile(join(process.cwd(), 'out/renderer', path)), contentType: types[extname(path)] }) }
    catch { await route.fulfill({ status: 404 }) }
  })
  await ctx.addInitScript(defaults => {
    let refreshed = false
    const calls = []
    const movie = { id: 'series', type: 'Series', image: 'Backdrop', played: false, favorite: true, duration: 0, resume: 0, genres: [] }
    const episode = n => ({ ...movie, id: 'ep'+n, type: 'Episode', seriesId: 'series', seasonNumber: n, episodeNumber: 1, title: refreshed ? '日本語の集名'+n : '旧集名'+n, overview: refreshed ? '中文分集简介'+n : '旧分集简介'+n, duration: 1800 })
    const series = () => ({ ...movie, title: refreshed ? '中文剧名' : '旧剧名', overview: refreshed ? '日本語の全体あらすじ' : '旧全剧简介', people: [], seasons: [1,0].map(n => ({ id: 's'+n, name: n === 0 ? '特别篇' : '第一季', indexNumber: n, unplayedCount: 1, overview: refreshed ? '日本語の季あらすじ'+n : '旧季简介'+n })), nextEpisode: episode(1) })
    const id = location.search.includes('remote') ? 'emby' : 'local'
    window.fixture = { calls }
    window.desktop = {
      session: async () => ({ activeServerId: id, servers: [{ id, name: id, username: 'fixture', host: 'local' }] }),
      preferences: async () => structuredClone(defaults), theme: async () => {},
      image: async () => '', adminStatus: async () => ({ isAdmin: false }), subscribe: () => () => {},
      localFolders: async () => [], localDetectVolumes: async () => ({ onlineFolders: 0, offlineFolders: 0, remapped: [] }),
      browse: async () => ({ items: [series()], resume: [], views: [], total: 1 }),
      detail: async id => id === 'series' ? series() : { ...episode(Number(id.slice(2))), people: [], seasons: [] },
      episodes: async ({seasonId}) => [episode(Number(seasonId.slice(1)))],
      refreshItem: async patch => { calls.push(patch); refreshed = true },
    }
  }, defaults)
  const page = await ctx.newPage()
  page.setDefaultTimeout(5500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('http://app.test/')
  await page.getByRole('button', { name: '查看精选详情' }).click()
  await page.getByLabel('本季简介').filter({ hasText: '旧季简介1' }).waitFor()
  await page.locator('.ep-overview').filter({ hasText: '旧分集简介1' }).waitFor()
  await page.getByRole('button', { name: '影片管理', exact: true }).click()
  await page.getByRole('menuitem', { name: '按刮削语言刷新文字' }).click()
  await page.locator('.detail-overview').filter({ hasText: '日本語の全体あらすじ' }).waitFor()
  await page.getByLabel('本季简介').filter({ hasText: '日本語の季あらすじ1' }).waitFor()
  await page.locator('.ep-overview').filter({ hasText: '中文分集简介1' }).waitFor()
  const episodeButton = page.getByRole('button', { name: /查看分集详情.*日本語の集名1/ })
  await episodeButton.click()
  await page.locator('.detail-overview').filter({ hasText: '中文分集简介1' }).waitFor()
  await page.getByRole('button', { name: '返回剧集', exact: true }).click()
  await page.getByRole('button', { name: '选择季' }).click()
  await page.getByRole('menuitemradio', { name: /特别篇/ }).click()
  await page.getByLabel('本季简介').filter({ hasText: '日本語の季あらすじ0' }).waitFor()
  await page.locator('.ep-overview').filter({ hasText: '中文分集简介0' }).waitFor()
  assert.deepEqual(await page.evaluate(() => fixture.calls), [{ id: 'series', mode: 'language', replaceImages: false }])
  await page.goto('http://app.test/?remote')
  await page.getByRole('button', { name: '查看精选详情' }).click()
  await page.getByRole('button', { name: '影片管理', exact: true }).click()
  assert.equal(await page.getByRole('menuitem', { name: '按刮削语言刷新文字' }).count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS production metadata details, per-field refresh in place, correct season/episode text, specials and Emby isolation')
} finally { await browser.close() }
