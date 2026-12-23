// Production-renderer integration check. Build first; point CHROMIUM_PATH at an installed Chromium.
// Tests replace only the Electron preload bridge; no real server or credentials are used.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { chromium } from 'playwright-core'
import { defaults } from '../src/shared/preferences.ts'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--disable-dev-shm-usage', '--disable-gpu'] })
try {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 720 }, reducedMotion: 'reduce' })
  await ctx.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://app.test') return route.abort()
    const path = decodeURIComponent(url.pathname.slice(1) || 'index.html')
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' }
    try {
      await route.fulfill({ body: await readFile(join(process.cwd(), 'out/renderer', path)), contentType: types[extname(path)] })
    } catch { await route.fulfill({ status: 404 }) }
  })
  await ctx.addInitScript((defaults) => {
    let prefs = { ...defaults }
    let stored = { hasKey: false, baseUrl: defaults.tmdbBaseUrl, imageBaseUrl: defaults.tmdbImageBaseUrl, language: defaults.tmdbLanguage, readNfo: defaults.tmdbReadNfo, writeNfo: defaults.tmdbWriteNfo, cacheBytes: 0, status: { active: false, paused: false, queued: 0, running: 0, done: 0, failed: 0 } }
    const subs = new Set(), events = []
    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    let failure = false, generalFailure = false
    const publish = () => subs.forEach((fn) => fn(structuredClone(prefs)))
    window.fixture = {
      events, prefs: () => prefs, stored: () => stored,
      fail: () => { failure = true }, failGeneral: () => { generalFailure = true },
    }
    const mode = new URLSearchParams(location.search).get('test') || 'local'
    const servers = [{ id: 'local', name: '本地媒体库', username: 'fixture', host: 'local' }, { id: 'emby', name: 'Fixture', username: 'fixture', host: 'test' }]
    window.desktop = {
      session: async () => ({ activeServerId: mode === 'connect' ? null : mode, servers }),
      preferences: async () => structuredClone(prefs),
      savePreferences: async (patch) => { const fail = generalFailure; generalFailure = false; events.push(['general', structuredClone(patch)]); await delay(150); if (fail) throw Error('fixture general save failure'); Object.assign(prefs,patch); publish(); return structuredClone(prefs) },
      onPreferencesChanged: (fn) => { subs.add(fn); return () => subs.delete(fn) },
      browse: async () => ({ items: [], resume: [], views: [], total: 0 }),
      adminStatus: async () => ({ isAdmin: false }), image: async () => '', subscribe: () => () => {}, theme: async () => {},
      localScrapeConfig: async () => structuredClone(stored),
      localSaveScrapeConfig: async (patch) => {
        const fail = failure; failure = false
        // Store only the shape of the write; never record any key text.
        const { apiKey, ...publicPatch } = patch
        events.push(['scrape', { ...publicPatch, ...(apiKey ? { hasKeyInput: true } : {}) }])
        await delay(150)
        if (fail) throw Error('simulated save error')
        const { clearKey, ...settings } = publicPatch
        if (apiKey || clearKey) stored.hasKey = !!apiKey
        Object.assign(stored,settings)
        for (const [k, v] of Object.entries(settings)) prefs['tmdb' + k[0].toUpperCase() + k.slice(1)] = v
        publish()
        return structuredClone(stored)
      },
      localTestTmdb: async () => true,
    }
  }, defaults)
  const page = await ctx.newPage(); page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const dialog = page.locator('.pref-dialog')
  const open = async () => { await page.keyboard.press('Control+,'); await dialog.waitFor(); await dialog.locator('.pref-content').waitFor() }
  const tab = (name) => dialog.getByRole('button', { name, exact: true })
  const records = () => page.evaluate(() => fixture.events)
  await page.goto('http://app.test/')
  await page.locator('body').waitFor()
  await page.waitForTimeout(350)
  await open()
  await dialog.getByRole('group', { name: '外观主题' }).getByRole('button', { name: '深色', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  assert.equal(await dialog.isVisible(), true)
  await page.waitForFunction(() => fixture.prefs().theme === 'dark')
  await dialog.getByRole('group', { name: '播放器主题' }).getByRole('button', { name: '浅色', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().hudTheme === 'light')
  await dialog.getByLabel('控制栏不透明度').fill('48')
  await page.waitForFunction(() => fixture.prefs().hudOpacity === 48)
  await dialog.getByLabel('菜单与详情不透明度').fill('92')
  await page.waitForFunction(() => fixture.prefs().hudPanelOpacity === 92)
  await dialog.getByRole('switch', { name: '边缘柔和暗幕' }).click()
  await page.waitForFunction(() => fixture.prefs().hudScrim === true)
  await tab('播放与操作').click()
  const autoplay = dialog.getByRole('switch', { name: '默认自动连播' })
  const firstAutoplay = await autoplay.getAttribute('aria-checked')
  await autoplay.click(); await autoplay.click(); await autoplay.click()
  await page.waitForFunction((value) => fixture.prefs().autoplay !== value, firstAutoplay === 'true')
  const speed = dialog.getByRole('button', { name: '默认倍速' })
  await speed.click()
  await page.getByRole('menuitemradio', { name: '2.5×', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().speed === 2.5)
  assert(await dialog.isVisible())
  assert(await dialog.locator('.pref-panel header h1').innerText() === '播放与操作')
  await tab('关闭设置').click(); await dialog.waitFor({ state: 'detached' })
  await open(); await tab('播放与操作').click()
  assert(await speed.innerText().then((s) => s.includes('2.5')))
  assert.equal(await autoplay.getAttribute('aria-checked'), firstAutoplay === 'true' ? 'false' : 'true')
  assert.equal(await dialog.getByRole('button', { name: '保存', exact: true }).count(), 0)
  // Save a lower-row switch without replacing the fieldset or resetting scroll.
  const lower = dialog.getByRole('switch', { name: '暂停时自动隐藏控制栏' })
  await lower.scrollIntoViewIfNeeded()
  const scroll = dialog.locator('.pref-content')
  const oldScroll = await scroll.evaluate((el) => el.scrollTop)
  assert(oldScroll > 0)
  const previous = await lower.getAttribute('aria-checked')
  await lower.click()
  await page.waitForFunction((value) => fixture.prefs().hideControlsOnPause !== value, previous === 'true')
  assert(Math.abs(await scroll.evaluate((el) => el.scrollTop) - oldScroll) < 4)
  assert.equal(await dialog.locator('.pref-panel header h1').innerText(), '播放与操作')
  // Simulated write error should restore the persisted general preference.
  await page.evaluate(() => fixture.failGeneral())
  await lower.click()
  await dialog.getByText('fixture general save failure', { exact: true }).waitFor()
  assert.equal(await lower.getAttribute('aria-checked'), previous === 'true' ? 'false' : 'true')

  await tab('元数据刮削').click()
  const password = dialog.locator('input[type="password"]')
  await password.fill('fixture-secret-not-a-real-key')
  const readNfo = dialog.getByRole('switch', { name: '自动读取已有 .nfo 与本地海报' })
  await readNfo.click(); await readNfo.click(); await readNfo.click()
  await page.waitForFunction(() => fixture.stored().readNfo === false)
  const lang = dialog.getByRole('button', { name: '首选元数据语言' })
  await lang.click(); await page.getByRole('menuitemradio', { name: '日本語' }).click()
  await page.waitForFunction(() => fixture.stored().language === 'ja-JP')
  const url = dialog.getByRole('textbox', { name: 'API 基地址（反代域名）' })
  await url.fill('https://fixture.invalid/3'); await url.press('Enter')
  await page.waitForFunction(() => fixture.stored().baseUrl === 'https://fixture.invalid/3')
  assert(!(await records()).some(([, p]) => p.hasKeyInput))
  await tab('播放与操作').click(); await tab('元数据刮削').click()
  assert.equal(await password.inputValue(), '')
  await password.fill('fixture-secret-not-a-real-key')
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  assert.equal(await save.count(), 1)
  assert.equal(await dialog.getByText('保存刮削设置', { exact: true }).count(), 0)
  await save.click()
  await page.waitForFunction(() => fixture.stored().hasKey)
  assert.deepEqual((await records()).filter(([, p]) => p.hasKeyInput), [['scrape', { hasKeyInput: true }]])
  await page.evaluate(() => fixture.fail())
  await readNfo.click()
  await dialog.getByText('刮削设置未保存，请重试。').waitFor()
  assert.equal(await readNfo.getAttribute('aria-checked'), 'false')
  await password.fill('second-unsaved-fixture-key')
  await tab('关闭设置').click(); await dialog.waitFor({ state: 'detached' })
  assert.equal((await records()).filter(([, p]) => p.hasKeyInput).length, 1)
  for (const mode of ['connect', 'emby']) {
    await page.goto('http://app.test/?test=' + mode); await page.waitForTimeout(350); await open()
    assert.equal(await tab('元数据刮削').count(), 0)
  }
  assert.deepEqual(errors, [])
  console.log('PASS production settings auto-save, sparse changes and persistence, no modal dismissal, isolated TMDB key, rollback, local-only scrape tab')
} finally { await browser.close() }
