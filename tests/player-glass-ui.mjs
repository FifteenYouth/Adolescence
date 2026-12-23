import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join, extname} from 'node:path'
import {chromium} from 'playwright-core'
import {defaults} from '../src/shared/preferences.ts'
import {idle} from '../src/shared/types.ts'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu']})
try {
const ctx=await browser.newContext({viewport:{width:1100,height:720},colorScheme:'light',reducedMotion:'reduce'})
await ctx.route('**/*',async route=>{
 const u=new URL(route.request().url());if(u.origin!=='http://app.test')return route.abort()
 const path=decodeURIComponent(u.pathname.slice(1)||'index.html')
 try {await route.fulfill({body:await readFile(join(process.cwd(),'out/renderer',path)),contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml'})[extname(path)]})}catch{await route.fulfill({status:404})}
})
await ctx.addInitScript(({defaults,idle})=>{
 let listener;let p={...defaults};let state={...idle,title:'Fixture',status:'playing',videoReady:true,duration:120,time:8,controlsHidden:true}
 let pending; const cmds=[]; const wake=[]; const subs=new Set()
 function publish(){subs.forEach(fn=>fn(structuredClone(state)))}
 window.fixture={cmds,wake,state,patch:data=>{Object.assign(state,data);publish()},change:data=>{Object.assign(p,data);listener?.(structuredClone(p))},finishPrefs:()=>pending?.(structuredClone(defaults))}
 window.desktop={preferences:()=>new Promise(r=>{pending=r}),onPreferencesChanged:fn=>{listener=fn;return ()=>listener=null},bookmarks:async()=>[],queue:async()=>[],subscribe:fn=>{subs.add(fn);fn(structuredClone(state));return ()=>subs.delete(fn)},control:async c=>cmds.push(c),playerWindow:async c=>{wake.push(c);if(c.action==='wake'||(c.action==='pin'&&c.pinned)){state.controlsHidden=false;publish()}},preview:async()=>''}
},{defaults,idle})
const page=await ctx.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message))
await page.goto('http://app.test/?mode=player')
const root=page.locator('.hud-root');const dock=page.locator('.hud-dock')
const computed=loc=>loc.evaluate(el=>{let s=getComputedStyle(el);return {background:s.backgroundColor,blur:s.backdropFilter,color:s.color}})
await root.waitFor()
await page.evaluate(()=>fixture.change({theme:'dark'}))
await page.waitForFunction(()=>document.querySelector('.hud-root').dataset.hudTheme==='dark')
await page.evaluate(()=>fixture.finishPrefs())
await page.waitForTimeout(100)
assert.equal(await root.getAttribute('data-hud-theme'),'dark','stale preference reply must not override committed push')
assert(await dock.isHidden())
assert.equal((await computed(root)).background,'rgba(0, 0, 0, 0.004)')
assert.equal(await page.locator('.hud-scrim').evaluate(el=>getComputedStyle(el).backgroundImage),'none')
await page.mouse.move(320,250);await page.mouse.move(370,252);await dock.waitFor()
assert.deepEqual(await computed(dock),{background:'rgba(8, 10, 15, 0.12)',blur:'blur(3px) saturate(1.1)',color:'rgb(255, 255, 255)'})
const button=page.getByRole('button',{name:'播放速度',exact:true})
await button.click();const menu=page.locator('.hud-menu');await menu.waitFor()
assert.equal((await computed(menu)).background,'rgba(8, 10, 15, 0.12)')
await page.evaluate(()=>fixture.change({theme:'light'}))
await page.waitForFunction(()=>document.querySelector('.hud-root').dataset.hudTheme==='light')
assert.deepEqual(await computed(menu),{background:'rgba(248, 251, 255, 0.12)',blur:'blur(3px) saturate(1.1)',color:'rgb(16, 19, 25)'})
assert.equal((await computed(dock)).background,'rgba(248, 251, 255, 0.12)')
assert.equal((await computed(button)).color,'rgb(16, 19, 25)')
await button.click();await page.mouse.click(370,260,{button:'right'})
const context=page.locator('.hud-context');await context.waitFor()
assert.equal((await computed(context)).background,'rgba(248, 251, 255, 0.12)')
await page.keyboard.press('Escape')
await page.evaluate(()=>fixture.patch({toast:{id:1,text:'Fixture message'},boostSpeed:2.5}))
assert.equal((await computed(page.locator('.hud-toast'))).background,'rgba(248, 251, 255, 0.12)')
assert.equal((await computed(page.locator('.hud-boost'))).background,'rgba(248, 251, 255, 0.12)')
await page.evaluate(()=>fixture.change({theme:'system'}));await page.emulateMedia({colorScheme:'dark'})
await page.waitForFunction(()=>document.querySelector('.hud-root').dataset.hudTheme==='dark')
await page.evaluate(()=>fixture.patch({status:'loading',videoReady:false,boostSpeed:undefined}))
await page.waitForFunction(()=>document.querySelector('.hud-root').classList.contains('hud-black'))
assert.equal((await computed(root)).background,'rgb(0, 0, 0)')
assert(!await page.evaluate(()=>fixture.cmds.some(c=>c.action==='hudLift'&&c.active)))
assert.deepEqual(errors,[])
console.log('PASS production HUD transparency 12%, dark/light menu/dock/context/toast/boost, system media theme changed live, stale IPC suppressed, no subtitle lift, nonobstructive video root/opaque loading mask, Chromium',browser.version())
}finally{await browser.close()}
