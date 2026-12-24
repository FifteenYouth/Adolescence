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
    const makeFolder = (id, displayName, libraryId) => ({ id, displayName, libraryId, absolutePath: 'D:/media/very long path with Chinese 字幕/' + '长路径'.repeat(20) + '/' + displayName,
      storageKind: 'fixed', contentKind: 'Movie', isOnline: true, itemCount: 2 })
    let libraries = [{id:'lib1',name:'动画合集'}]
    let folders = [makeFolder('a','动画A','lib1'), makeFolder('b','动画B'), makeFolder('c','电影C')]
    let calls = []
    const scan = { added:0,updated:0,removed:0,errors:0,skippedOffline:0 }
    window.fixture = { get: () => ({ libraries,folders,calls }) }
    window.desktop = {
      session: async () => ({ activeServerId: 'local', servers: [{ id:'local',name:'本地媒体库',host:'local',username:'local' }] }),
      preferences: async () => structuredClone(defaults), onPreferencesChanged: () => () => {},
      onPlayerAppDialog: () => () => {}, subscribe: () => () => {}, theme: async () => {},
      browse: async (request) => {
        calls.push(['browse',request.library,request.subPath])
        const root = f => ({id:f.id,name:f.displayName,itemCount:2,children:[{id:f.id,name:'同名目录',subPath:'same',itemCount:2}]})
        const views=[...libraries.map(l=>({id:l.id,name:l.name,children:folders.filter(f=>f.libraryId===l.id).map(root)})), ...folders.filter(f=>!f.libraryId).map(root)]
        return {items:[],resume:[],views,total:0}
      },
      image: async () => '', adminStatus: async () => ({isAdmin:false}),
      localLibraries: async () => structuredClone(libraries), localFolders: async () => structuredClone(folders),
      localLibraryCreate: async ({ name }) => { const lib={id:'new',name};libraries.push(lib);return lib },
      localLibraryRename: async ({ id,name }) => { const lib=libraries.find(l=>l.id===id);lib.name=name;return lib },
      localLibraryRemove: async id => { libraries=libraries.filter(l=>l.id!==id);folders=folders.map(f=>f.libraryId===id?{...f,libraryId:undefined}:f) },
      localLibraryScan: async id => { calls.push(['group',id]);return scan },
      localFolderScan: async id => { calls.push(['folder',id]);return { ...scan, errors: 1 } },
      localFolderRemove: async id => { calls.push(['remove',id]);folders=folders.filter(f=>f.id!==id) },
      pickLocalFolder: async () => 'D:/Fixture4',
      localFolderAdd: async ({path,libraryId}) => { calls.push(['add',path,libraryId]);const folder=makeFolder('d','Fixture4',libraryId);folders.push(folder);return {folder,scan} },
      localFolderUpdate: async ({id,libraryId,...patch}) => { const f=folders.find(f=>f.id===id);Object.assign(f,patch);if(libraryId!==undefined)f.libraryId=libraryId;return {...f} },
    }
  }, defaults)
  const page = await ctx.newPage(); page.setDefaultTimeout(7000)
  await page.goto('http://app.test/')
  await page.waitForTimeout(350)
  await page.keyboard.press('Control+,')
  const dialog=page.locator('.pref-dialog')
  await dialog.getByRole('button',{name:'文件夹',exact:true}).click()
  const card = name => dialog.locator('.local-library-card').filter({has:page.getByRole('heading',{name:new RegExp('^'+name)})})
  await card('动画合集').waitFor()
  await card('动画合集').getByRole('button',{name:'添加文件夹',exact:true}).click()
  await card('动画合集').getByText('Fixture4',{exact:true}).waitFor()
  await card('动画合集').getByRole('button',{name:'扫描媒体库'}).click()
  await page.waitForFunction(()=>fixture.get().calls.some(c=>c[0]==='group'&&c[1]==='lib1'))
  await card('独立文件夹').getByRole('button',{name:'所属媒体库 动画B'}).click()
  await page.getByRole('menuitemradio',{name:'动画合集'}).click()
  await card('动画合集').getByText('动画B',{exact:true}).waitFor()
  await card('动画合集').getByRole('button',{name:'重命名'}).click()
  await dialog.getByLabel('重命名媒体库').fill('动画收藏')
  await dialog.getByRole('button',{name:'确定',exact:true}).click()
  await card('动画收藏').waitFor()
  await dialog.getByRole('button',{name:'新建媒体库'}).click()
  await dialog.getByLabel('新建媒体库').fill('电影收藏')
  await dialog.getByRole('button',{name:'确定',exact:true}).click()
  await card('电影收藏').waitFor()
  await dialog.getByRole('button',{name:'关闭设置'}).click()
  await page.locator('.folder-nav-item').filter({hasText:'动画收藏'}).click()
  await page.waitForFunction(()=>fixture.get().calls.some(c=>c[0]==='browse'&&c[1]==='lib1'))
  await page.locator('.folder-chips').getByRole('button',{name:/动画B/}).click()
  await page.waitForFunction(()=>fixture.get().calls.some(c=>c[0]==='browse'&&c[1]==='b'))
  await page.locator('.folder-chips').getByRole('button',{name:/同名目录/}).click()
  await page.waitForFunction(()=>fixture.get().calls.some(c=>c[0]==='browse'&&c[1]==='b'&&c[2]==='same'))
  await page.keyboard.press('Control+,')
  await dialog.getByRole('button',{name:'文件夹',exact:true}).click()
  await card('动画收藏').waitFor()
  await page.setViewportSize({ width: 740, height: 660 })
  const overflow = await dialog.locator('.local-libraries-settings').evaluate(el => {
    const r=el.getBoundingClientRect()
    const overflow=Array.from(el.querySelectorAll('.local-folder-fields, .local-folder-controls, .local-library-toolbar')).some(node => node.scrollWidth > node.clientWidth+1 || node.getBoundingClientRect().right > r.right+1)
    return overflow
  })
  assert.equal(overflow,false,'long paths and all folder controls fit the narrow settings body')
  await card('动画收藏').getByRole('button',{name:'解散分组'}).click()
  await card('独立文件夹').getByText('动画A',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>fixture.get().folders.length),4)
  await card('独立文件夹').getByRole('button',{name:'扫描 电影C',exact:true}).click()
  await dialog.getByText(/扫描存在 1 项错误/).waitFor()
  const remove = card('独立文件夹').getByRole('button',{name:'移除文件夹 电影C'})
  await remove.click()
  const confirm = dialog.getByRole('group',{name:'确认移除 电影C'})
  await confirm.getByText(/观看记录和收藏/).waitFor()
  await confirm.getByRole('button',{name:'取消'}).click()
  await confirm.waitFor({state:'detached'})
  assert.equal(await page.evaluate(()=>fixture.get().calls.filter(c=>c[0]==='remove').length),0)
  await remove.click()
  await confirm.getByRole('button',{name:'确认移除索引'}).click()
  await remove.waitFor({state:'detached'})
  assert.deepEqual(await page.evaluate(()=>fixture.get().calls.filter(c=>c[0]==='remove')),[['remove','c']])
  assert.equal(await dialog.isVisible(),true)
  console.log('PASS production named local library grouping, add, rename, per-group scan, dissolve and narrow settings layout')
} finally { await browser.close() }
