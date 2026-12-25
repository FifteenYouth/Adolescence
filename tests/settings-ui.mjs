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
    let stored = { hasKey: false, baseUrl: defaults.tmdbBaseUrl, imageBaseUrl: defaults.tmdbImageBaseUrl, language: defaults.tmdbLanguage, metadataLanguages: structuredClone(defaults.tmdbMetadataLanguages), readNfo: defaults.tmdbReadNfo, writeNfo: defaults.tmdbWriteNfo, cacheBytes: 0, status: { active: false, paused: false, queued: 0, running: 0, done: 0, failed: 0 } }
    const subs = new Set(), events = [], dialogRequests = new Set(), returned = []
    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    let failure = false, generalFailure = false
    const publish = () => subs.forEach((fn) => fn(structuredClone(prefs)))
    window.fixture = {
      events, prefs: () => prefs, stored: () => stored, returned,
      requestDialog: (kind, id, section) => dialogRequests.forEach((fn) => fn({ kind, id, section })),
      fail: () => { failure = true }, failGeneral: () => { generalFailure = true },
    }
    const mode = new URLSearchParams(location.search).get('test') || 'local'
    const servers = [{ id: 'local', name: '本地媒体库', username: 'fixture', host: 'local' }, { id: 'emby', name: 'Fixture', username: 'fixture', host: 'test' }]
    window.desktop = {
      session: async () => ({ activeServerId: mode === 'connect' ? null : mode, servers }),
      preferences: async () => structuredClone(prefs),
      savePreferences: async (patch) => { const fail = generalFailure; generalFailure = false; events.push(['general', structuredClone(patch)]); await delay(150); if (fail) throw Error('fixture general save failure'); Object.assign(prefs,patch); publish(); return structuredClone(prefs) },
      onPreferencesChanged: (fn) => { subs.add(fn); return () => subs.delete(fn) },
      onPlayerAppDialog: (fn) => { dialogRequests.add(fn); return () => dialogRequests.delete(fn) },
      finishPlayerAppDialog: async (id) => { returned.push(id) },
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
      systemFonts: async () => [
        { family: 'Microsoft YaHei', label: '微软雅黑', cjk: true },
        { family: 'Noto Sans SC', label: '思源黑体', cjk: true },
        { family: 'FZDengXian-H-GBK', label: '方正粗等线_GBK', cjk: true },
        { family: 'Cascadia Code', label: 'Cascadia Code', cjk: false },
      ],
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
  // Regression: a check is absolutely positioned over the middle row if
  // the broad .pref-choice svg rule accidentally applies inside the popup.
  // Verify actual rendered geometry, not just an accurate aria-checked value.
  const verifyChoice = async (label, selectedLabel) => {
    const dropdown = dialog.getByRole('button', { name: label, exact: true })
    assert.equal((await dropdown.innerText()).trim(), selectedLabel)
    await dropdown.click()
    const menu = page.getByRole('menu', { name: label, exact: true })
    const selection = menu.getByRole('menuitemradio', { checked: true })
    assert.equal(await selection.count(), 1)
    assert.equal((await selection.innerText()).trim(), selectedLabel)
    assert.equal(await menu.locator('.choice-check').count(), 1)
    assert(await selection.evaluate((row) => {
      const tick = row.querySelector('.choice-check')
      if (!tick || getComputedStyle(tick).position === 'absolute') return false
      const a = tick.getBoundingClientRect(), b = row.getBoundingClientRect()
      return a.width > 0 && a.height > 0 &&
        a.top >= b.top && a.bottom <= b.bottom &&
        a.left >= b.left && a.right <= b.right
    }), 'check icon must render inside only the actually checked row')
    return { dropdown, menu, selection }
  }
  await tab('字幕').click()
  const eventsBeforeFont = await records()
  const font = await verifyChoice('字体', '微软雅黑')
  await font.menu.getByRole('menuitemradio', { name: '宋体', exact: true }).hover()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  assert.equal((await font.selection.innerText()).trim(), '微软雅黑')
  assert.equal(await page.evaluate(() => fixture.prefs().font), 'Microsoft YaHei')
  assert.deepEqual(await records(), eventsBeforeFont)
  await page.keyboard.press('Escape')
  await font.dropdown.click()
  await font.menu.getByRole('menuitemradio', { name: '宋体', exact: true }).click()
  const changedFont = await verifyChoice('字体', '宋体')
  await changedFont.menu.getByRole('menuitemradio', { name: 'Arial', exact: true }).hover()
  assert.equal((await changedFont.selection.innerText()).trim(), '宋体')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => fixture.prefs().font === 'SimSun')
  // Search and select an installed system font detected by the main process
  await changedFont.dropdown.click()
  const fontSearch = page.getByRole('searchbox', { name: '搜索字体' })
  await fontSearch.fill('方正')
  await page.getByRole('menuitemradio', { name: '方正粗等线_GBK', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().font === 'FZDengXian-H-GBK')
  assert.equal((await changedFont.dropdown.innerText()).trim(), '方正粗等线_GBK')
  // Style presets, rich typography controls, and one-click reset
  await dialog.getByRole('button', { name: '暖黄胶片', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().color === '#FFE48C' && fixture.prefs().subBold === true && fixture.prefs().subShadow === 2)
  await dialog.getByRole('switch', { name: '斜体' }).click()
  await page.waitForFunction(() => fixture.prefs().subItalic === true)
  await verifyChoice('背景框样式', '无背景框')
  await page.getByRole('menuitemradio', { name: '整块柔和底框', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().subBorderStyle === 'background-box')
  await verifyChoice('水平对齐', '居中')
  await page.getByRole('menuitemradio', { name: '左对齐', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().subAlignX === 'left')
  await dialog.getByRole('button', { name: '恢复默认', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().font === 'Microsoft YaHei' && fixture.prefs().subBold === false && fixture.prefs().subAlignX === 'center' && fixture.prefs().subBorderStyle === 'outline-and-shadow')
  const defaultEncoding = await verifyChoice('字幕编码', '自动探测')
  await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitemradio')
  await page.keyboard.press('End')
  assert.equal((await defaultEncoding.selection.innerText()).trim(), '自动探测')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => fixture.prefs().subCodepage === 'shift_jis')
  await verifyChoice('字幕编码', 'Shift_JIS（日文）')
  await page.keyboard.press('Escape')
  await tab('播放与操作').click()
  const autoplay = dialog.getByRole('switch', { name: '默认自动连播' })
  const firstAutoplay = await autoplay.getAttribute('aria-checked')
  await autoplay.click(); await autoplay.click(); await autoplay.click()
  await page.waitForFunction((value) => fixture.prefs().autoplay !== value, firstAutoplay === 'true')
  const speed = dialog.getByRole('button', { name: '默认倍速' })
  await verifyChoice('默认倍速', defaults.speed + '×')
  await page.getByRole('menuitemradio', { name: '2.5×', exact: true }).click()
  await page.waitForFunction(() => fixture.prefs().speed === 2.5)
  await verifyChoice('默认倍速', '2.5×')
  await page.keyboard.press('Escape')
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
  await verifyChoice('首选元数据语言', '日本語')
  await page.keyboard.press('Escape')
  const url = dialog.getByRole('textbox', { name: 'API 基地址（反代域名）' })
  await url.fill('https://fixture.invalid/3'); await url.press('Enter')
  await page.waitForFunction(() => fixture.stored().baseUrl === 'https://fixture.invalid/3')
  assert(!(await records()).some(([, p]) => p.hasKeyInput))
  const chooseLocale = async (label, locale) => {
    await dialog.getByRole('button', { name: label, exact: true }).click()
    await page.getByRole('menuitemradio', { name: locale, exact: true }).click()
  }
  await chooseLocale('全局默认标题语言', '原始语言')
  await chooseLocale('全局默认剧情简介语言', '繁體中文')
  await chooseLocale('单集标题语言', '日本語')
  await chooseLocale('单集剧情简介语言', 'English (US)')
  await page.waitForFunction(() => {
    const m = fixture.stored().metadataLanguages
    return m.title === 'original' && m.overview === 'zh-TW' && m.episode?.title === 'ja-JP' && m.episode?.overview === 'en-US'
  })
  await chooseLocale('单集标题语言', '跟随全局默认')
  await page.waitForFunction(() => !fixture.stored().metadataLanguages.episode?.title)
  await chooseLocale('电影标题语言', '自定义语言代码…')
  const custom = dialog.getByRole('textbox', { name: '电影标题语言自定义代码' })
  await custom.fill(' NL-nl '); await custom.press('Enter')
  await page.waitForFunction(() => fixture.stored().metadataLanguages.movie?.title === 'nl-NL')
  await verifyChoice('电影标题语言', 'nl-NL')
  await page.keyboard.press('Escape')
  await chooseLocale('电影标题语言', '自定义语言代码…')
  await custom.fill('invalid-locale'); await custom.press('Enter')
  await dialog.getByText('语言代码格式应为两位字母，或语言-地区（如 nl-NL、ar）。').waitFor()
  assert.equal(await page.evaluate(() => fixture.stored().metadataLanguages.movie.title), 'nl-NL')
  await chooseLocale('电影剧情简介语言', 'العربية')
  await page.waitForFunction(() => fixture.stored().metadataLanguages.movie?.overview === 'ar')
  assert.equal(await password.inputValue(), 'fixture-secret-not-a-real-key')
  assert(!(await records()).some(([, p]) => p.hasKeyInput), 'language autosave must not persist key draft')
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
  await tab('关闭设置').click()
  await page.evaluate(() => fixture.requestDialog('settings', 105))
  await dialog.waitFor()
  await tab('关闭设置').click()
  await dialog.waitFor({ state: 'detached' })
  await page.evaluate(() => fixture.requestDialog('openUrl', 107))
  const urlDialog = page.getByRole('dialog', { name: '打开网络直链' })
  await urlDialog.waitFor()
  await urlDialog.getByRole('button', { name: '取消', exact: true }).click()
  await urlDialog.waitFor({ state: 'detached' })
  assert.deepEqual(await page.evaluate(() => fixture.returned), [105, 107])
  // Menu settings targets share the existing modal and focus the exact row.
  const targets = [
    ['shaders', '添加着色器'], ['hdr', '色调映射算法'],
    ['decoder', '硬件解码'], ['deinterlace', '反交错'],
  ]
  const jump = async (section, label, id) => {
    await page.evaluate(({ section, id }) => fixture.requestDialog('settings', id, section), { section, id })
    await dialog.waitFor()
    await page.waitForFunction(({section,label}) => {
      const row = document.querySelector('[data-settings-section="' + section + '"]')
      const active = document.activeElement
      return row?.contains(active) && (active.getAttribute('aria-label') || active.textContent.trim()) === label
    }, {section,label})
    assert.equal(await dialog.locator('.pref-panel header h1').innerText(), '视频与性能')
    assert(await dialog.locator('[data-settings-section="' + section + '"]').evaluate((row) => {
      const a = row.getBoundingClientRect(), b = row.closest('.pref-content').getBoundingClientRect()
      return a.top >= b.top - 1 && a.bottom <= b.bottom + 1
    }), 'setting must be in the visible scroll region')
  }
  await jump(...targets[0], 110)
  const originalModal = await dialog.elementHandle()
  for (let i = 1; i < targets.length; i++) await jump(...targets[i], 110+i)
  assert(await originalModal.evaluate((el) => el === document.querySelector('.pref-dialog')), 'navigation must reuse the open modal')
  await tab('外观').click()
  assert(await dialog.locator('.pref-panel header h1').innerText() === '外观', 'a consumed jump must not force the old tab')
  await jump(...targets[3], 114)
  await tab('关闭设置').click()
  await dialog.waitFor({ state:'detached' })
  assert.deepEqual(await page.evaluate(() => fixture.returned), [105,107,114])
  await jump(...targets[1], 115)
  await tab('关闭设置').click()
  await dialog.waitFor({ state:'detached' })
  assert.deepEqual(await page.evaluate(() => fixture.returned), [105,107,114,115])
  assert.deepEqual(errors, [])
  console.log('PASS production settings auto-save, sparse changes and persistence, no modal dismissal, isolated TMDB key, rollback, local-only scrape tab')
} finally { await browser.close() }
