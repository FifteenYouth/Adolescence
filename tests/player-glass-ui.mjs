import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { chromium } from 'playwright-core'
import { defaults } from '../src/shared/preferences.ts'
import { idle } from '../src/shared/types.ts'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-dev-shm-usage', '--disable-gpu'],
})
try {
  const ctx = await browser.newContext({
    viewport: { width: 1100, height: 720 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
  })
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url())
    if (u.origin !== 'http://app.test') return route.abort()
    const path = decodeURIComponent(u.pathname.slice(1) || 'index.html')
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
  await ctx.addInitScript(({ defaults, idle }) => {
    let listener
    let p = { ...defaults }
    let state = {
      ...idle,
      title: 'Fixture',
      status: 'playing',
      videoReady: true,
      duration: 120,
      time: 8,
      controlsHidden: true,
    }
    let pending
    const cmds = []
    const wake = []
    const subs = new Set()
    function publish() {
      subs.forEach((fn) => fn(structuredClone(state)))
    }
    window.fixture = {
      cmds,
      wake,
      state,
      patch: (data) => {
        Object.assign(state, data)
        publish()
      },
      change: (data) => {
        Object.assign(p, data)
        listener?.(structuredClone(p))
      },
      finishPrefs: () => pending?.(structuredClone(defaults)),
    }
    window.desktop = {
      preferences: () => new Promise((r) => { pending = r }),
      onPreferencesChanged: (fn) => {
        listener = fn
        return () => (listener = null)
      },
      bookmarks: async () => [],
      queue: async () => [],
      subscribe: (fn) => {
        subs.add(fn)
        fn(structuredClone(state))
        return () => subs.delete(fn)
      },
      control: async (c) => cmds.push(c),
      playerWindow: async (c) => {
        wake.push(c)
        if (c.action === 'wake' || (c.action === 'pin' && c.pinned)) {
          state.controlsHidden = false
          publish()
        }
      },
      preview: async () => '',
    }
  }, { defaults, idle })

  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://app.test/?mode=player')

  const root = page.locator('.hud-root')
  const dock = page.locator('.hud-dock')
  const scrim = page.locator('.hud-scrim')
  const computed = (loc) =>
    loc.evaluate((el) => {
      const s = getComputedStyle(el)
      return {
        background: s.backgroundColor,
        color: s.color,
        textShadow: s.textShadow,
        filter: s.filter,
      }
    })

  await root.waitFor()
  await page.evaluate(() => fixture.change({ theme: 'dark', hudTheme: 'follow' }))
  await page.waitForFunction(() => document.querySelector('.hud-root').dataset.hudTheme === 'dark')
  await page.evaluate(() => fixture.finishPrefs())
  await page.waitForTimeout(100)
  assert.equal(await root.getAttribute('data-hud-theme'), 'dark', 'stale preference reply must not override committed push')
  assert(await dock.isHidden())
  assert.equal((await computed(root)).background, 'rgba(0, 0, 0, 0.004)')
  assert.equal(await scrim.evaluate((el) => getComputedStyle(el).backgroundImage), 'none')

  await page.mouse.move(320, 250)
  await page.mouse.move(370, 252)
  await dock.waitFor()

  // Dark default: bar 62%, panel 86%, zero harsh text-shadow outlines.
  assert.equal((await computed(dock)).background, 'rgba(16, 19, 26, 0.62)')
  assert.equal((await computed(dock)).textShadow, 'none')
  const speedBtn = page.getByRole('button', { name: '播放速度', exact: true })
  await speedBtn.click()
  const menu = page.locator('.hud-menu')
  await menu.waitFor()
  assert.equal((await computed(menu)).background, 'rgba(18, 22, 30, 0.86)')
  assert.equal((await computed(menu)).textShadow, 'none')

  // Independent light HUD theme even when app theme is dark: zero white text outlines or SVG white halos!
  await page.evaluate(() => fixture.change({ theme: 'dark', hudTheme: 'light' }))
  await page.waitForFunction(() => document.querySelector('.hud-root').dataset.hudTheme === 'light')
  assert.equal((await computed(dock)).background, 'rgba(248, 250, 254, 0.62)')
  assert.equal((await computed(dock)).color, 'rgb(22, 27, 36)')
  assert.equal((await computed(dock)).textShadow, 'none')
  assert.equal((await computed(menu)).background, 'rgba(250, 251, 255, 0.86)')
  assert.equal((await computed(menu)).textShadow, 'none')
  assert.equal((await computed(speedBtn)).color, 'rgb(22, 27, 36)')
  assert.equal((await computed(speedBtn)).textShadow, 'none')
  const iconFilter = await page.locator('.hud-dock svg').first().evaluate((el) => getComputedStyle(el).filter)
  assert.equal(iconFilter, 'none', 'SVG icons must not have white drop-shadow halo')

  // Independent bar/panel opacities update live.
  await page.evaluate(() => fixture.change({ hudOpacity: 40, hudPanelOpacity: 95 }))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.hud-dock')).backgroundColor === 'rgba(248, 250, 254, 0.4)')
  assert.equal((await computed(menu)).background, 'rgba(250, 251, 255, 0.95)')

  // Context menu, stats/details, toast & boost inherit appropriate surfaces without text-shadow.
  await speedBtn.click()
  await page.mouse.click(370, 260, { button: 'right' })
  const context = page.locator('.hud-context')
  await context.waitFor()
  assert.equal((await computed(context)).background, 'rgba(250, 251, 255, 0.95)')
  assert.equal((await computed(context)).textShadow, 'none')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '播放信息', exact: true }).click()
  const stats = page.locator('.hud-stats')
  await stats.waitFor()
  assert.equal((await computed(stats)).background, 'rgba(250, 251, 255, 0.95)')
  assert.equal((await computed(stats)).textShadow, 'none')

  // Scrim toggle works live.
  await page.evaluate(() => fixture.change({ hudScrim: true }))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.hud-scrim')).backgroundImage.includes('linear-gradient'))
  await page.evaluate(() => fixture.change({ hudScrim: false }))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.hud-scrim')).backgroundImage === 'none')

  // Independent dark HUD theme when app theme is light.
  await page.evaluate(() => fixture.change({ theme: 'light', hudTheme: 'dark', hudOpacity: 62, hudPanelOpacity: 86 }))
  await page.waitForFunction(() => document.querySelector('.hud-root').dataset.hudTheme === 'dark')

  // Follow app -> follow system media dark mode.
  await page.evaluate(() => fixture.change({ theme: 'system', hudTheme: 'follow' }))
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForFunction(() => document.querySelector('.hud-root').dataset.hudTheme === 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.querySelector('.hud-root').dataset.hudTheme === 'dark')

  await page.evaluate(() => fixture.patch({ status: 'loading', videoReady: false }))
  await page.waitForFunction(() => document.querySelector('.hud-root').classList.contains('hud-black'))
  assert.equal((await computed(root)).background, 'rgb(0, 0, 0)')
  assert(!await page.evaluate(() => fixture.cmds.some((c) => c.action === 'hudLift' && c.active)))
  assert.deepEqual(errors, [])

  console.log(
    'PASS production HUD clean light/dark glass (62%/86%), zero white text-shadow/SVG halos, independent hudTheme, separate bar/panel opacity, optional scrim, Chromium',
    browser.version(),
  )
} finally {
  await browser.close()
}
