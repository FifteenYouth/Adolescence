import { _electron } from 'playwright-core'
import executablePath from '../scripts/runtime.cjs'
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

mkdirSync('.cache', { recursive: true })
const hdr = process.env.TEST_HDR === '1'
const clip = hdr ? '.cache/pq.mp4' : '.cache/fixture.mp4'
if (!existsSync(clip))
  execFileSync(
    'ffmpeg.exe',
    [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      hdr ? 'smptebars=size=3840x2160:rate=24' : 'testsrc2=size=480x270:rate=24',
      '-t',
      '32',
      ...(hdr
        ? [
            '-pix_fmt',
            'yuv420p10le',
            '-c:v',
            'libx265',
            '-x265-params',
            'pools=3:log-level=error',
            '-color_primaries',
            'bt2020',
            '-color_trc',
            'smpte2084',
            '-colorspace',
            'bt2020nc',
          ]
        : ['-c:v', 'libx264']),
      '-preset',
      'ultrafast',
      '-movflags',
      'faststart',
      clip,
    ],
    { timeout: 150000 },
  )
const video = readFileSync(clip)
const image = readFileSync('prototype/assets/still-orbit.jpg')
const sub =
  '[Script Info]\nScriptType: v4.00+\nPlayResX: 640\nPlayResY: 360\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,24,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,18,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:31.00,Default,,0,0,0,,Adolescence ASS\n'

const movieItem = {
  Id: '9',
  Name: '测试影片',
  Type: 'Movie',
  ProductionYear: 2026,
  CommunityRating: 8.9,
  Overview: '这是一部用于验证详情页、续播进度与内嵌玻璃播放器的测试影片。',
  Genres: ['科幻', '冒险'],
  People: [{ Name: '林屿', Role: '主角' }],
  RunTimeTicks: 320000000,
  UserData: { PlaybackPositionTicks: 30000000, Played: false },
  BackdropImageTags: ['tag'],
  MediaSources: [
    {
      Id: 'file',
      Container: 'mp4',
      Size: video.length,
      Bitrate: 4500000,
      MediaStreams: [
        { Type: 'Video', Index: 0, Codec: 'h264', Width: 1920, Height: 1080 },
        { Type: 'Audio', Index: 1, Codec: 'aac', Channels: 2 },
      ],
    },
  ],
}
const seriesItem = {
  Id: '20',
  Name: '苍穹观测窗',
  Type: 'Series',
  ProductionYear: 2025,
  CommunityRating: 9.2,
  Overview: '近地轨道观测站失联后的科幻剧集，用于验证系列聚合与分季分集。',
  Genres: ['科幻', '悬疑'],
  UserData: { Played: false, UnplayedItemCount: 2 },
  BackdropImageTags: ['stag'],
}
const episodeItem = {
  Id: '21',
  Name: '晨昏线',
  Type: 'Episode',
  SeriesId: '20',
  SeriesName: '苍穹观测窗',
  ParentIndexNumber: 1,
  IndexNumber: 1,
  Overview: '补给舱提前抵达外轨，保持完全静默。',
  RunTimeTicks: 320000000,
  UserData: { PlaybackPositionTicks: 0, Played: false },
  ImageTags: { Primary: 'ep1' },
}
const playedOps = []
const favoriteOps = []
const stills = [
  'alpine',
  'noir',
  'lighthouse',
  'train',
  'dune',
  'concert',
  'nordic',
  'kyoto',
  'neon',
  'orbit',
].map((name) => readFileSync('prototype/assets/still-' + name + '.jpg'))
const films = [
  '孤峰黎明',
  '雨窗暗影',
  '寒雾灯塔',
  '晚钟小站',
  '日蚀沙原',
  '最后的乐章',
  '北境',
  '旧京之夏',
  '霓虹之夜',
  '星海',
].map((Name, i) => ({
  ...movieItem,
  Id: String(100 + i),
  Name,
  OriginalTitle: i === 0 ? 'Alpine Dawn' : undefined,
  ProductionYear: 2025 - i,
  Overview:
    i === 0 ? '历时三年跟拍高海拔无氧攀登小队，记录暴风雪散去后花岗岩刀锋山脊上的第一缕日照金山。' : '',
  RunTimeTicks: (89 + i * 6) * 600000000,
  UserData: { PlaybackPositionTicks: 0, Played: false },
}))
const large = Array.from({ length: 2048 }, (_, i) => ({
  ...films[i % 10],
  Id: String(1000 + i),
  Name: '影片 ' + (i + 1),
}))
const queries = []
const events = [],
  requests = [],
  errors = []
const ua = 'Adolescence-Test/1',
  ref = 'https://example.invalid/'
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const path = url.pathname.replace(/^\/proxy\/emby/, '')
  requests.push(path)
  const json = (data) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  const fail = (reason) => {
    errors.push([path, reason])
    res.writeHead(403)
    res.end()
  }
  if (req.headers['user-agent'] !== ua || req.headers.referer !== ref) return fail('headers')
  if (path === '/media') {
    if (req.headers['x-emby-token']) return fail('leaked token')
    const start = Number(req.headers.range?.match(/bytes=(\d+)/)?.[1] ?? 0)
    const head = {
      'content-type': 'video/mp4',
      'content-length': video.length - start,
      'accept-ranges': 'bytes',
    }
    if (req.headers.range)
      head['content-range'] = 'bytes ' + start + '-' + (video.length - 1) + '/' + video.length
    res.writeHead(req.headers.range ? 206 : 200, head)
    return res.end(video.subarray(start))
  }
  if (path.startsWith('/Videos/')) {
    if (url.searchParams.get('api_key') !== 'fixture-token') return fail('media token')
    if (path.endsWith('.ass')) {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      return res.end(sub)
    }
    res.writeHead(302, { Location: '/media' })
    return res.end()
  }
  if (!req.headers['x-emby-authorization']?.includes('Adolescence')) return fail('client')
  if (path === '/System/Info/Public') return json({ ServerName: '测试片库' })
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null
  if (path === '/Users/AuthenticateByName' && body?.Pw === 'fixture-password')
    return json({ User: { Id: 'u', Name: 'Test' }, AccessToken: 'fixture-token' })
  if (req.headers['x-emby-token'] !== 'fixture-token') return fail('token')
  if (path === '/Users/u/Views')
    return json({
      Items: [
        { Id: '2', Name: '电影' },
        { Id: '3', Name: '剧集' },
      ],
    })
  if (path === '/Users/u/Items/9') return json(movieItem)
  if (path === '/Users/u/Items/20') return json(seriesItem)
  if (path === '/Users/u/Items/21') return json(episodeItem)
  if (path === '/Users/u/Items') {
    const p = Object.fromEntries(url.searchParams)
    queries.push(p)
    let list =
      p.ParentId === '2'
        ? large
        : p.ParentId === '3'
          ? [seriesItem]
          : [{ ...seriesItem, OriginalTitle: 'Orbital Window' }, ...films, movieItem]
    if (p.SearchTerm) list = list.filter((m) => m.Name.includes(p.SearchTerm))
    if (p.Filters === 'IsFavorite') list = list.filter((m) => m.UserData.IsFavorite)
    if (p.IsPlayed) list = list.filter((m) => Boolean(m.UserData.Played) === (p.IsPlayed === 'true'))
    if (p.Years) list = list.filter((m) => m.ProductionYear === Number(p.Years))
    list = list.filter((m) => p.IncludeItemTypes.split(',').includes(m.Type))
    return json({
      Items: list.slice(+p.StartIndex, +p.StartIndex + +p.Limit),
      TotalRecordCount: list.length,
    })
  }
  if (path === '/Users/u/Items/Resume')
    return json({
      Items: [
        movieItem,
        ...films
          .slice(2, 6)
          .map((m, i) => ({ ...m, UserData: { PlaybackPositionTicks: (35 + i * 11) * 600000000 } })),
      ],
      TotalRecordCount: 5,
    })
  if (path.startsWith('/Users/u/FavoriteItems/')) {
    const match = [movieItem, seriesItem, ...films].find((m) => m.Id === path.split('/').pop())
    if (!match) return fail('favorite')
    match.UserData.IsFavorite = req.method === 'POST'
    favoriteOps.push(req.method)
    return json({})
  }
  if (path === '/Shows/20/Seasons')
    return json({
      Items: [{ Id: 's1', Name: '第 1 季', IndexNumber: 1, UserData: { UnplayedItemCount: 2 } }],
    })
  if (path === '/Shows/20/Episodes') return json({ Items: [episodeItem] })
  if (path === '/Shows/NextUp') return json({ Items: [episodeItem] })
  if (path.startsWith('/Users/u/PlayedItems/')) {
    const targetId = path.split('/').pop()
    const isPlayed = req.method === 'POST'
    playedOps.push({ method: req.method, id: targetId })
    if (targetId === '9') movieItem.UserData.Played = isPlayed
    if (targetId === '21') episodeItem.UserData.Played = isPlayed
    return json({})
  }
  if (path.startsWith('/Items/') && path.includes('/Images/')) {
    res.writeHead(200, { 'content-type': 'image/jpeg' })
    const id = Number(path.split('/')[2])
    return res.end(id === 20 ? image : stills[id === 9 ? 1 : id % 10])
  }
  if (path === '/Items/9/PlaybackInfo')
    return json({
      PlaySessionId: 'play',
      MediaSources: [
        { Id: 'file', MediaStreams: [{ Type: 'Subtitle', IsExternal: true, Index: 1, Codec: 'ass' }] },
      ],
    })
  if (path.startsWith('/Sessions/Playing')) {
    events.push({ ...body, path })
    return json({})
  }
  fail('route')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
let app, page
const runId = crypto.randomUUID()
async function launch() {
  app = await _electron.launch({
    executablePath,
    args: ['.'],
    env: { ...process.env, ADOLESCENCE_TEST: runId },
    timeout: 18000,
  })
  assert.equal(await app.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox')), false)
  page = await app.firstWindow({ timeout: 12000 })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => console.log(e.message))
}
try {
  await launch()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = (name) => page.getByLabel(name, { exact: true })
  await button('登录').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.cache/login.png' })
  await input('服务器地址').fill('http://127.0.0.1:' + server.address().port + '/proxy/emby/')
  await input('用户名').fill('Test')
  await input('密码').fill('fixture-password')
  await page.locator('summary').click()
  await input('User-Agent').fill(ua)
  await input('Referer').fill(ref)
  await button('测试连接').click()
  await page.getByText('已连接到 测试片库').waitFor()
  await button('登录').click()
  await page.locator('.card img').first().waitFor()
  const account = await page.evaluate(() => window.desktop.session())
  assert.deepEqual(Object.keys(account.servers[0]).sort(), ['id', 'name', 'username'])
  const file = await app.evaluate(({ app }) => app.getPath('userData'))
  const saved = readFileSync(file + '/servers.bin')
  for (const value of ['fixture-token', 'fixture-password']) assert(!saved.includes(value))
  await app.close()
  await launch()
  assert.deepEqual(await page.evaluate(() => window.desktop.session()), account)
  await page.locator('.card img').first().waitFor()
  await page.locator('.scene').waitFor()
  await sleep(650)
  await page.screenshot({ path: '.cache/catalog.png', scale: 'css' })
  await input('首页布局').selectOption('split')
  await button('下一张').click()
  await page.locator('.feature h1').filter({ hasText: '孤峰黎明' }).waitFor()
  await sleep(600)
  await page.screenshot({ path: '.cache/split.png', scale: 'css' })
  await button('收藏精选影片').click()
  await page.locator('.feature [aria-pressed="true"]').waitFor()
  await button('我的收藏').click()
  await page.locator('.wall-rows .card-main').first().hover()
  await button('取消收藏').click()
  await page.getByText(/还没有收藏/).waitFor()
  assert.deepEqual(favoriteOps, ['POST', 'DELETE'])
  await button('电影').click()
  await page.locator('.wall-scroll .card img').first().waitFor()
  await page.locator('.wall-scroll').evaluate((e) => {
    e.scrollTop = e.scrollHeight
  })
  await page.locator('.wall-rows .card-main[aria-label="影片 2048"]').waitFor()
  assert((await page.locator('.wall-rows .card').count()) < 80)
  assert(queries.some((q) => Number(q.StartIndex) > 2000))
  await input('年份').selectOption('2025')
  await input('观看状态').selectOption('false')
  await input('类型').selectOption('Movie')
  await input('排序').selectOption('CommunityRating')
  await button('切换升序').click()
  await page.locator('.wall-rows .card img').first().waitFor()
  assert(
    queries.some(
      (q) =>
        q.SortBy === 'CommunityRating' &&
        q.SortOrder === 'Ascending' &&
        q.IsPlayed === 'false' &&
        q.Years === '2025' &&
        q.IncludeItemTypes === 'Movie',
    ),
  )
  await sleep(400)
  await page.screenshot({ path: '.cache/wall.png', scale: 'css' })
  await page.keyboard.press('Control+k')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '搜索')
  await page.keyboard.insertText('苍穹')
  await page.keyboard.press('Enter')
  await page.locator('.toolbar h1').filter({ hasText: '搜索结果' }).waitFor()
  await page.locator('.card-main[aria-label="苍穹观测窗"]').waitFor()
  assert(queries.some((q) => q.SearchTerm === '苍穹' && !q.ParentId))
  await button('首页').click()
  await button('播放记录').click()
  await button('继续观看').click()
  await page.locator('.wall-rows .card-main[aria-label="测试影片"]').waitFor()
  await button('首页').click()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(920, 620))
  await button('下一张').click()
  await sleep(550)
  await page.screenshot({ path: '.cache/narrow.png', scale: 'css' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1240, 800))
  await input('首页布局').selectOption('wide')
  await button('最近添加向右').click()
  await page.waitForFunction(() => document.querySelectorAll('.rail')[1].scrollLeft > 900)
  await page.locator('.rail').nth(0).locator('.card-main').first().click()
  await button('返回').click()
  assert(
    await page
      .locator('.rail')
      .nth(1)
      .evaluate((el) => el.scrollLeft > 900),
  )
  await button('最近添加向左').click()
  await page.waitForFunction(() => document.querySelectorAll('.rail')[1].scrollLeft < 3)

  // Verify Series grouping + Detail view + Seasons/Episodes
  await page.locator('.card').filter({ hasText: '苍穹观测窗' }).first().locator('.card-main').click()
  await page.getByText('第 1 集 · 晨昏线').waitFor()
  await page.screenshot({ path: '.cache/series.png' })
  await button('返回').click()

  // Open Movie Detail view + verify Watched/Unwatched toggle (POST & DELETE)
  await page.locator('.card').filter({ hasText: '测试影片' }).first().locator('.card-main').click()
  await page.getByText('标为已看').waitFor()
  await page.screenshot({ path: '.cache/detail.png' })
  await button('标为已看').click()
  await button('已看过').waitFor()
  await button('已看过').click()
  await button('标为已看').waitFor()
  assert.deepEqual(playedOps, [
    { method: 'POST', id: '9' },
    { method: 'DELETE', id: '9' },
  ])

  // Play from detail page -> embedded PlayerWindow + glass HUD
  await button('继续播放').click()
  await page.locator('[data-state="playing"]').waitFor({ timeout: 22000 })
  await page.getByText(/外挂字幕/).waitFor()
  await sleep(1200)

  // Inspect Player HUD window & verify NO api_key leak
  const windows = app.windows()
  const hudPage = windows.find((w) => w.url().includes('mode=player'))
  assert(hudPage, 'Expected transparent Player HUD window')
  await hudPage.locator('[data-state="playing"]').waitFor()
  const hudText = await hudPage.locator('body').innerText()
  assert(!hudText.includes('api_key'), 'api_key leaked in player HUD')
  assert(!hudText.includes('fixture-token'), 'token leaked in player HUD')
  assert(hudText.includes('测试影片'), 'title missing in player HUD')
  await hudPage.screenshot({ path: '.cache/player-hud.png' })

  // Capture real composited desktop pixels (mpv --wid video + transparent glass HUD) and assert non-black video!
  await hudPage.evaluate(() => window.desktop.playerWindow({ action: 'wake' }))
  await sleep(300)
  const hostRect = await app.evaluate(({ BrowserWindow, screen }) => {
    const wins = BrowserWindow.getAllWindows()
    const host = wins.find((w) => w.getURL().startsWith('data:text/html'))
    if (!host) return null
    const b = host.getContentBounds()
    const sf = screen.getDisplayMatching(b).scaleFactor || 1
    return {
      x: Math.round(b.x * sf),
      y: Math.round(b.y * sf),
      w: Math.round(b.width * sf),
      h: Math.round(b.height * sf),
      bounds: b,
    }
  })
  assert(hostRect && hostRect.w > 200 && hostRect.h > 200, 'Expected visible player host window')
  const pixelOut = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinCap {
  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] public static extern bool BitBlt(IntPtr dst, int x, int y, int w, int h, IntPtr src, int sx, int sy, int rop);
}
"@
$w = ${hostRect.w}; $h = ${hostRect.h}
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdcDst = $g.GetHdc()
$hdcSrc = [WinCap]::GetDC([IntPtr]::Zero)
[WinCap]::BitBlt($hdcDst, 0, 0, $w, $h, $hdcSrc, ${hostRect.x}, ${hostRect.y}, 0x40CC0020) | Out-Null
$g.ReleaseHdc($hdcDst)
[WinCap]::ReleaseDC([IntPtr]::Zero, $hdcSrc) | Out-Null
$bmp.Save('${resolve('.cache/player-real-video.png').replace(/\\/g, '/')}')
$pts = @(@(0.2,0.5),@(0.35,0.5),@(0.5,0.5),@(0.65,0.5),@(0.8,0.5))
$sums = foreach ($p in $pts) { $c = $bmp.GetPixel([int]($w*$p[0]), [int]($h*$p[1])); $c.R + $c.G + $c.B }
Write-Output ($sums -join ',')
`,
    ],
    { encoding: 'utf8' },
  ).trim()
  const lumas = pixelOut.split(',').map(Number)
  console.log('Real video luminance samples:', lumas)
  assert(
    lumas.some((v) => v > 40),
    `Player window appears black! luminance=${pixelOut}`,
  )

  // Verify fullscreen toggle ON and OFF restores bounds cleanly on transparent host
  await hudPage.evaluate(() => window.desktop.playerWindow({ action: 'fullscreen' }))
  await sleep(400)
  const fsState = await app.evaluate(({ BrowserWindow }) => {
    const host = BrowserWindow.getAllWindows().find((w) => w.getURL().startsWith('data:text/html'))
    return host ? host.getContentBounds() : null
  })
  assert(fsState && fsState.width >= hostRect.bounds.width, 'Fullscreen did not expand host')
  await hudPage.evaluate(() => window.desktop.playerWindow({ action: 'fullscreen' }))
  await sleep(400)
  const restored = await app.evaluate(({ BrowserWindow }) => {
    const host = BrowserWindow.getAllWindows().find((w) => w.getURL().startsWith('data:text/html'))
    return host ? host.getContentBounds() : null
  })
  assert(
    restored && Math.abs(restored.width - hostRect.bounds.width) <= 40,
    `Fullscreen exit did not restore bounds: ${JSON.stringify(restored)} vs ${JSON.stringify(hostRect.bounds)}`,
  )

  await button('暂停').click()
  await button('继续').waitFor()
  console.log('Playback:', await page.locator('.track').innerText())
  await input('进度').press('ArrowRight')
  await page.evaluate(() => window.desktop.control({ action: 'seek', time: 12 }))
  await page.getByText(/00:00:12/).waitFor()
  await button('继续').click()
  await button('暂停').waitFor()
  await sleep(500)
  await button('停止').click()
  for (let i = 0; i < 50 && !events.some((e) => e.EventName === 'stop'); i++) await sleep(100)
  assert.equal(events[0].PositionTicks, 30000000)
  for (const ev of events) {
    assert(
      ev.PositionTicks >= 30000000,
      `Unexpected backward progress drop on ${ev.EventName}: ${ev.PositionTicks}`,
    )
  }
  for (const name of ['start', 'pause', 'unpause', 'stop'])
    assert(
      events.some((e) => e.EventName === name),
      name,
    )
  assert(events.at(-1).PositionTicks >= 120000000)
  assert(requests.includes('/media'))
  assert(requests.some((p) => p.endsWith('.ass')))
  assert.deepEqual(errors, [])

  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ filePaths: [path], canceled: false })
  }, resolve(clip))
  await button('打开本地视频').click()
  await page.locator('[data-state="playing"]').waitFor()
  await button('停止').click()
  await button('移除账号').click()
  await button('确认移除此本地账号').click()
  await button('登录').waitFor()
  assert.equal((await page.evaluate(() => window.desktop.session())).servers.length, 0)
  console.log(
    'PASS: layouts, shelves, favorites, history, 2048-item wall, filters, search, series, detail, watched toggle, embedded HUD, resume, 302, UA, Referer, ASS, seek, pause, stop',
    events.map((e) => e.EventName),
  )
} catch (error) {
  console.log({ requests, errors, events, playedOps })
  if (page && !page.isClosed()) {
    console.log(await page.locator('body').innerText({ timeout: 1500 }))
    await page.screenshot({ path: '.cache/problem.png' })
  }
  throw error
} finally {
  await app?.close()
  server.closeAllConnections()
  server.close()
}
