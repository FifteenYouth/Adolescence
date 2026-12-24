// Browser regression for the actual built renderer. Run pnpm build first.
// Set CHROMIUM_PATH to a local Chromium executable; no server or real media is required.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { chromium } from 'playwright-core'
import { defaults } from '../src/shared/preferences.ts'

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--disable-dev-shm-usage', '--disable-gpu'],
})
try {
  const ctx = await browser.newContext({
    viewport: { width: 960, height: 620 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
  })
  await ctx.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://app.test') return route.abort()
    const path = decodeURIComponent(url.pathname.slice(1) || 'index.html')
    try {
      await route.fulfill({
        body: await readFile(join(process.cwd(), 'out/renderer', path)),
        contentType: {
          '.html': 'text/html',
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.woff2': 'font/woff2',
          '.svg': 'image/svg+xml',
        }[extname(path)],
      })
    } catch {
      await route.fulfill({ status: 404 })
    }
  })
  const fixture = {
    prefs: {
      ...defaults,
      theme: 'light',
      glslShaders: ['C:/fixture.hook', 'C:/fixture2.glsl'],
      hdrPassthrough: false,
      toneMapping: 'spline',
      hwdec: 'd3d11va-copy',
      deinterlace: 'auto',
      hudTheme: 'follow',
      hudOpacity: 62,
      hudPanelOpacity: 86,
      hudHideDelayMs: 1000,
      seekBackwardSeconds: 15,
      seekForwardSeconds: 20,
      singleClick: 'pause',
      liftSubtitlesWithHud: false,
      showTopTitle: true,
      doubleClick: 'fullscreen',
      volumeMax: 100,
      wheelAction: 'volume',
    },
    state: {
      status: 'playing',
      sourceKind: 'local',
      title: 'Fixture',
      timelineId: '123',
      itemId: 'ep',
      videoReady: true,
      time: 10,
      duration: 120,
      speed: 2.5,
      volume: 70,
      mute: false,
      fullscreen: false,
      controlsHidden: true,
      queueIndex: 0,
      queueSize: 2,
      queueRevision: 1,
      autoplay: true,
      variants: ['1080p', '720p'],
      variant: 1,
      eq: { brightness: 2, contrast: 0, saturation: 0, gamma: 0 },
      audioDevices: [{ name: 'auto', description: 'Auto output' }],
      audioDevice: 'auto',
      tracks: [
        { id: 1, type: 'audio', title: '英语', selected: true },
        { id: 2, type: 'audio', title: '日语', selected: false },
        { id: 5, type: 'sub', title: '简体字幕', selected: true },
      ],
    },
  }
  await ctx.addInitScript(({ prefs, state }) => {
    const cmds = [],
      windows = [],
      hosts = [],
      subs = new Set(),
      prefSubs = new Set(),
      nativeContext = new Set()
    const publish = () => subs.forEach((fn) => fn(structuredClone(state)))
    window.fixture = {
      cmds,
      windows,
      hosts,
      state,
      switchSource: (sourceKind) => { state.sourceKind = sourceKind; publish() },
      openNative: (coords) => nativeContext.forEach((fn) => fn(coords)),
      change: (next) => {
        Object.assign(prefs, next)
        prefSubs.forEach((fn) => fn({ ...prefs }))
      },
    }
    window.desktop = {
      onPlayerContextMenu: (fn) => {
        nativeContext.add(fn)
        return () => nativeContext.delete(fn)
      },
      preferences: async () => ({ ...prefs }),
      savePreferences: async (patch) => {
        Object.assign(prefs, patch)
        prefSubs.forEach((fn) => fn({ ...prefs }))
        return { ...prefs }
      },
      updateState: async () => ({ phase: 'idle', currentVersion: '0.2.0', canAutoInstall: true, installMode: 'nsis' }),
      subscribeUpdate: () => () => {},
      onPreferencesChanged: (fn) => {
        prefSubs.add(fn)
        return () => prefSubs.delete(fn)
      },
      subscribe: (fn) => {
        subs.add(fn)
        fn(structuredClone(state))
        return () => subs.delete(fn)
      },
      queue: async () => ['本集', '下一集'],
      playerMenuFolders: async () => [
        { id: 'root-a', label: '动画', online: true },
        { id: 'root-b', label: '电影（离线）', online: false },
      ],
      bookmarks: async () => [{ id: 'b1', itemKey: 'ep', time: 42, note: '高光' }],
      addBookmark: async (input) => {
        cmds.push({ action: 'bookmark', ...input })
        return { id: 'x', ...input }
      },
      preview: async () => '',
      checkConnection: async () => true,
      selectSubtitleFile: async () => 'C:/fixture.srt',
      control: async (c) => cmds.push(c),
      playerMenuAction: async (c) => hosts.push(c),
      playerWindow: async (c) => {
        windows.push(c)
        if (c.action === 'pin') {
          state.controlsHidden = !c.pinned
          publish()
        } else if (c.action === 'wake') {
          state.controlsHidden = false
          publish()
        }
      },
    }
  }, fixture)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://app.test/?mode=player')
  const root = page.locator('.hud-root')
  await root.waitFor()
  const panel = (label) => page.getByRole('menu', { name: label, exact: true })
  const level = (depth, id) =>
    page.locator('[data-menu-depth="' + depth + '"] [data-entry="' + id + '"]')
  const controls = () => page.evaluate(() => fixture.cmds)
  const open = async (x = 450, y = 250) => {
    await page.mouse.click(x, y, { button: 'right' })
    await panel('播放器菜单').waitFor()
  }
  const closed = () => page.locator('.hud-context-layer').waitFor({ state: 'detached' })
  const hover = async (depth, id, label) => {
    await level(depth, id).hover()
    await panel(label).waitFor()
  }
  const computed = (loc) =>
    loc.evaluate((el) => {
      const s = getComputedStyle(el)
      return [s.backgroundColor, s.color]
    })
  await open()
  assert.deepEqual(await computed(panel('播放器菜单')), [
    'rgba(250, 251, 255, 0.86)',
    'rgb(22, 27, 36)',
  ])
  const openingRows = await panel('播放器菜单').locator('button').evaluateAll((nodes) =>
    nodes.map((el) => el.getBoundingClientRect().toJSON()))
  assert(openingRows.slice(1).every((r, i) => r.left === openingRows[0].left && r.top >= openingRows[i].bottom),
    'menu remains a single vertical list even at the legacy two-column breakpoint')
  await hover(0, 'playback', '播放控制')
  await hover(1, 'speed', '播放速度')
  assert.deepEqual(await computed(panel('播放速度')), await computed(panel('播放器菜单')), 'all flyouts share the chosen panel theme')
  assert.equal(await level(2, 'rate-2.5').getAttribute('aria-checked'), 'true')
  await level(2, 'rate-4').click()
  await closed()
  assert.deepEqual((await controls()).at(-1), { action: 'speed', value: 4 })

  await open(925, 595)
  await hover(0, 'audio', '音频')
  const rootBox = await panel('播放器菜单').boundingBox(),
    audioBox = await panel('音频').boundingBox()
  assert(audioBox.x + audioBox.width <= rootBox.x + 1, 'flyout flips left near right edge')
  assert(audioBox.y + audioBox.height <= 620, 'flyout fits bottom edge')
  await hover(1, 'audio-track', '音轨')
  const trackBox = await panel('音轨').boundingBox()
  assert(trackBox.x + trackBox.width <= audioBox.x + 1, 'third level preserves the left-opening direction')
  assert.equal(await level(2, 'audio-1').getAttribute('aria-checked'), 'true')
  await level(2, 'audio-2').click()
  await closed()
  assert.deepEqual((await controls()).at(-1), { action: 'setAudio', id: 2 })

  await open()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await panel('打开').waitFor()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await closed()
  assert.deepEqual(await page.evaluate(() => fixture.hosts), [{ action: 'openUrl' }])
  // All submenu-navigation arrow keys and activation are isolated from transport.
  assert.equal(
    await page.evaluate(() => fixture.windows.filter((c) => c.action === 'arrow').length),
    0,
  )

  await page.evaluate(() => fixture.openNative({ x: 90, y: 120 }))
  await panel('播放器菜单').waitFor()
  await hover(0, 'open-folder', '本地文件夹')
  await level(1, 'folder-root-a').waitFor()
  assert(await level(1, 'folder-root-b').isDisabled())
  await level(1, 'folder-root-a').click()
  await closed()
  assert.deepEqual(await page.evaluate(() => fixture.hosts.at(-1)), { action: 'openLibraryFolder', folderId: 'root-a' })

  await open()
  await hover(0, 'open-folder', '本地文件夹')
  await level(1, 'folder-browse').click()
  await closed()
  assert.deepEqual(await page.evaluate(() => fixture.hosts.at(-1)), { action: 'openFolder' })

  await open()
  await hover(0, 'open', '打开')
  await page.evaluate(() => fixture.switchSource('emby'))
  await closed()
  await open()
  await hover(0, 'open', '打开')
  assert.equal(await level(1, 'open-file').count(), 0)
  assert.equal(await level(0, 'open-folder').count(), 0)
  assert.equal(await level(1, 'open-folder').count(), 0)
  assert.equal(await level(1, 'open-url').count(), 1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await closed()
  // Deliver both messages in one event turn: a newly opened local menu must
  // survive the source change, without waiting for a React effect.
  await page.evaluate(() => {
    fixture.switchSource('local')
    fixture.openNative({ x: 450, y: 260 })
  })
  await panel('播放器菜单').waitFor()
  await hover(0, 'bookmarks', '书签')
  await hover(1, 'bookmark-jump', '跳到书签')
  await panel('跳到书签').getByText('高光').click()
  await closed()
  assert.deepEqual((await controls()).at(-1), { action: 'seek', time: 42 })

  await open()
  await hover(0, 'capture', '截图')
  await level(1, 'shot-sub').click()
  await closed()
  assert.deepEqual((await controls()).at(-1), { action: 'screenshot', withSub: true })

  await open()
  const before = (await controls()).length
  await page.keyboard.press('Escape')
  await closed()
  assert.equal((await controls()).length, before)
  await open()
  await page.mouse.click(10, 10)
  await closed()
  assert.equal((await controls()).length, before, 'outside dismissal must not pause')

  for (const [id, section, configured] of [
    ['pixel-shaders', 'shaders', '2 个'],
    ['hdr-tone-mapping', 'hdr', 'Spline'],
    ['hardware-decode', 'decoder', '回拷'],
    ['deinterlace', 'deinterlace', '自动检测'],
  ]) {
    await open()
    await hover(0, 'video', '视频')
    const option = level(1, id)
    assert.match(await option.innerText(), new RegExp(configured + ' · 重新打开影片后生效'))
    assert(await option.locator('.cascade-label').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'full setting label remains readable next to the saved preference')
    const beforeSettings = (await controls()).length
    const beforeHosts = await page.evaluate(() => fixture.hosts.length)
    await option.click()
    await closed()
    assert.equal(await page.evaluate(() => fixture.hosts.length), beforeHosts, 'in-player settings must not delegate out to main window')
    await page.locator(`.pref-dialog[open] [data-settings-section="${section}"] :focus`).waitFor()
    await page.getByRole('button', { name: '关闭设置' }).click()
    await page.locator('.pref-dialog').waitFor({ state: 'detached' })
    assert.equal((await controls()).length, beforeSettings, 'settings link must not fabricate an active mpv change')
  }
  await open()
  await level(0, 'settings').click()
  await closed()
  await page.locator('.pref-dialog[open]').waitFor()
  await page.locator('.pref-dialog').getByRole('group', { name: '外观主题' }).getByRole('button', { name: '深色', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgba(0, 0, 0, 0)', 'player HUD root must stay transparent in dark mode')
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgba(0, 0, 0, 0)', 'player HUD body must stay transparent in dark mode')
  await page.getByRole('button', { name: '关闭设置' }).click()
  await page.locator('.pref-dialog').waitFor({ state: 'detached' })
  await page.evaluate(() => fixture.change({ theme: 'light' }))
  await open()
  await page.evaluate(() => fixture.change({ theme: 'light', hudTheme: 'dark', hudPanelOpacity: 48 }))
  await page.waitForFunction(() => document.querySelector('.hud-root').dataset.hudTheme === 'dark')
  assert.deepEqual(await computed(panel('播放器菜单')), [
    'rgba(18, 22, 30, 0.48)',
    'rgb(244, 247, 252)',
  ])
  await hover(0, 'video', '视频')
  await hover(1, 'eq', '画面调色')
  assert.deepEqual(await computed(panel('画面调色')), await computed(panel('播放器菜单')), 'deep levels follow independent panel opacity')
  assert.equal(await level(1, 'eq').locator('svg').last().evaluate((el) => getComputedStyle(el).filter), 'none')
  await page.setViewportSize({ width: 640, height: 380 })
  await page.waitForFunction(() => {
    const boxes = [...document.querySelectorAll('.hud-context')].map((el) => el.getBoundingClientRect())
    return boxes.length > 0 && boxes.every((b) => b.left >= 0 && b.top >= 0 && b.right <= 640 && b.bottom <= 380)
  }, undefined, { timeout: 2000 })
  for (const box of await page
    .locator('.hud-context')
    .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().toJSON()))) {
    assert(
      box.left >= 0 && box.top >= 0 && box.right <= 640 && box.bottom <= 380,
      'narrow/short window remains in viewport',
    )
  }
  // Escape dismisses one cascade level at a time (depth 2 -> 1 -> 0).
  await page.keyboard.press('Escape')
  await panel('画面调色').waitFor({ state: 'detached' })
  assert(await panel('视频').isVisible())
  await page.keyboard.press('Escape')
  await panel('视频').waitFor({ state: 'detached' })
  assert(await panel('播放器菜单').isVisible())
  await page.keyboard.press('Escape')
  await closed()
  const pins = await page.evaluate(() => fixture.windows.filter((c) => c.action === 'pin'))
  assert(pins.some((p) => p.pinned) && pins.at(-1).pinned === false)
  assert.deepEqual(errors, [])
  console.log(
    'PASS production cascades: hover/click/keyboard, real action dispatch, dynamic tracks/speed/marks, side-flip and resize, Esc/outside without pause, native-command isolation, themes and pin cleanup',
  )
} finally {
  await browser.close()
}
