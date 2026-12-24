// Windows native regression. Run pnpm build, scripts/setup.ps1 and ffmpeg.exe first.
// No real files or normal application profile are touched.
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { spawn, execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import executablePath from '../scripts/runtime.cjs'

if (process.platform !== 'win32') throw new Error('This test requires the embedded Windows mpv host.')
const dir = mkdtempSync(join(tmpdir(), 'adolescence-shell-smoke-'))
const first = join(dir, 'opened-first.mp4')
const second = join(dir, 'opened-second.mp4')
const ignored = join(dir, 'not-opened.mp4')
const runId = crypto.randomUUID()
const env = { ...process.env, ADOLESCENCE_TEST: runId }
let app
const launch = async (...files) => _electron.launch({ executablePath, args: ['.', ...files], env, timeout: 30000 })
async function until(fn, desc) {
  const end = Date.now() + 30000
  do {
    if (await fn()) return
    await delay(100)
  } while (Date.now() < end)
  throw new Error('Timed out: ' + desc)
}
const isHud = (w) => !w.isClosed() && w.url().includes('mode=player')
async function hud() {
  await until(() => app.windows().some(isHud), 'native HUD')
  return app.windows().find(isHud)
}
const hiddenMain = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
  .filter(w => /^(file|https?):/.test(w.webContents.getURL()) && !w.webContents.getURL().includes('mode=player'))
  .every(w => !w.isVisible()))
const mediaRows = (path) => {
  const db = new DatabaseSync(path, { readOnly: true })
  try { return db.prepare("SELECT rel_path FROM items WHERE item_type!='Series' ORDER BY rel_path").all().map(r => r.rel_path.split(/[\\/]/).at(-1)) }
  finally { db.close() }
}
try {
  execFileSync('ffmpeg.exe', ['-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-t','60','-c:v','libx264','-preset','ultrafast', first], { timeout: 120000 })
  copyFileSync(first, second)
  copyFileSync(first, ignored)
  app = await launch(first)
  const path = join(await app.evaluate(({ app }) => app.getPath('userData')), 'local-library', 'library.db')
  const player = await hud()
  await player.locator('.hud-root[data-state="playing"]').waitFor({ timeout: 25000 })
  assert.equal(await hiddenMain(), true, 'cold shell open shows player only')
  assert.deepEqual(mediaRows(path), ['opened-first.mp4'])
  assert.equal((await player.evaluate(() => window.desktop.queue())).length, 1)

  // Use the same executable, profile and argv dispatch route as Explorer's
  // "Open with"; the primary process must receive second-instance.
  const child = spawn(executablePath, ['.', second], { env, windowsHide: true, stdio: 'ignore' })
  const exit = once(child, 'exit')
  await until(() => mediaRows(path).includes('opened-second.mp4'), 'second-instance imported file')
  await exit
  await until(async () => {
    const current = app.windows().find(isHud)
    return current && (await current.evaluate(() => window.desktop.queue())).some(s => s.includes('opened-second'))
  }, 'selected second video became current lineup')
  assert.deepEqual(mediaRows(path), ['opened-first.mp4','opened-second.mp4'])
  assert.equal(await hiddenMain(), true)
  const standaloneProc = app.process()
  await (await hud()).evaluate(() => window.desktop.playerWindow({ action: 'close' })).catch(() => {})
  await until(() => standaloneProc.exitCode !== null, 'standalone player exits without showing library')
  app = undefined
  app = await launch()
  const main = await app.firstWindow()
  await until(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some(w => w.isVisible())), 'normal library visible')
  const warm = spawn(executablePath, ['.', ignored], { env, windowsHide: true, stdio: 'ignore' })
  const warmExit = once(warm, 'exit')
  const warmHud = await hud()
  await warmHud.locator('.hud-root[data-state="playing"]').waitFor({ timeout: 25000 })
  await warmExit
  assert.equal((await warmHud.evaluate(() => window.desktop.queue())).length, 1)
  await warmHud.evaluate(() => window.desktop.playerWindow({ action: 'close' })).catch(() => {})
  assert.equal(await main.isClosed(), false, 'warm association preserves existing library')
  assert.deepEqual(mediaRows(path), ['not-opened.mp4','opened-first.mp4','opened-second.mp4'])
  console.log('PASS: cold/warm shell launch, exact-file-only database, no library flash, standalone close and prior instance preservation')
} finally {
  if (app) await app.close().catch(() => {})
  rmSync(dir, { recursive:true, force:true })
  rmSync(resolve('.cache/test-' + runId), { recursive:true, force:true })
}
