// Run after production build; CHROMIUM_PATH can point to local Chromium.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { defaults } from '../src/shared/preferences.ts'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH, args: ['--disable-dev-shm-usage', '--disable-gpu'],
})
try {
  const ctx = await browser.newContext({ viewport: { width: 1050, height: 710 } })
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://app.test') return route.abort()
    const path = decodeURIComponent(url.pathname.slice(1) || 'index.html')
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' }
    try { await route.fulfill({ body: await readFile(join(process.cwd(), 'out/renderer', path)), contentType: types[extname(path)] }) }
    catch { await route.fulfill({ status: 404 }) }
  })
  await ctx.addInitScript(defaults => {
    const calls = []
    const status = { serverId: 'emby', serverName: '测试片库', username: 'fixture', isAdmin: true }
    const folder = (id, name, itemId) => ({
      id, name, itemId, collectionType: 'movies', locations: ['C:/Media/' + id],
      enableRealtimeMonitor: true, enableChapterImageExtraction: false, metadataFetchers: [],
      disabledMetadataFetchers: [], imageFetchers: [], disabledImageFetchers: [],
    })
    const folders = [folder('movies', '电影', 'movie-parent'), folder('shows', '剧集', 'tv-parent'), folder('unsupported', '旧版媒体库')]
    let result = 'accepted'
    window.fixture = { calls, setResult: value => { result = value } }
    window.desktop = {
      session: async () => ({ activeServerId: 'emby', servers: [{ id: 'emby', name: '测试片库', username: 'fixture', host: 'fixture' }] }),
      preferences: async () => structuredClone(defaults),
      theme: async () => {}, image: async () => '', subscribe: () => () => {},
      browse: async () => ({ items: [], resume: [], views: [], total: 0 }),
      adminStatus: async () => status,
      adminOverview: async () => ({ status, folders, tasks: [], availableOptions: [] }),
      adminRefreshSingleLibrary: async input => {
        calls.push(input)
        await new Promise(resolve => setTimeout(resolve, 100))
        if (result === 'error') throw new Error('服务器管理请求失败（HTTP 500）。')
        if (result === 'forbidden') throw new Error('当前账号无管理员权限（HTTP 403）。')
        return { accepted: result === 'accepted', alreadyRunning: result === 'busy' }
      },
      adminRefreshLibrary: async id => {
        calls.push({ all: id })
        return { accepted: true, alreadyRunning: false }
      },
      adminTasks: async () => [],
    }
  }, defaults)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(6000)
  await page.goto('http://app.test/')
  await page.getByRole('button', { name: '媒体库管理', exact: true }).click()
  const movie = page.getByRole('button', { name: '扫描媒体库 电影', exact: true })
  const show = page.getByRole('button', { name: '扫描媒体库 剧集', exact: true })
  await movie.waitFor()
  assert(await page.getByRole('button', { name: '扫描媒体库 旧版媒体库', exact: true }).isDisabled())
  await movie.click()
  await page.getByText('「电影」单库扫描请求已受理，仅刷新此媒体库；扫描由服务器执行。').waitFor()
  await page.evaluate(() => fixture.setResult('busy'))
  await show.click()
  await page.getByText('「剧集」已有扫描任务，请等待服务器处理。').waitFor()
  await page.evaluate(() => fixture.setResult('error'))
  await page.getByRole('tab', { name: '媒体库配置' }).click()
  await movie.click()
  await page.getByText(/「电影」单库扫描失败/).waitFor()
  assert.deepEqual(await page.evaluate(() => fixture.calls), [
    { id: 'movies', name: '电影', serverId: 'emby' },
    { id: 'shows', name: '剧集', serverId: 'emby' },
    { id: 'movies', name: '电影', serverId: 'emby' },
  ])
  await page.evaluate(() => fixture.setResult('forbidden'))
  await movie.click()
  await page.getByRole('alert').filter({ hasText: /权限已变更或不足/ }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS per-library scan from management overview and settings, target isolation, busy/no-ID, error, permissions')
} finally {
  await browser.close()
}
