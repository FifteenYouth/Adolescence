import { expect, it, vi } from 'vitest'
import { initialMiniBounds, miniLimits, miniRatio, resizeEdges, resizeMiniBounds } from '../src/shared/miniWindow'
import { playerWindowCommand } from '../src/main/utils'
import { PlayerWindow } from '../src/main/player/window'
import { idle } from '../src/shared/types'
import { defaults } from '../src/shared/preferences'

const work = { x: -1920, y: -40, width: 1920, height: 1040 }
vi.mock('electron', () => ({
  app: {}, BrowserWindow: class {},
  screen: { getDisplayMatching: () => ({ workArea: work }), getCursorScreenPoint: () => ({x: -600, y: 100}) },
}))

it('clamps eight proportional resize handles in monitor-relative DIPs for wide, portrait and tiny work areas', () => {
  expect(miniRatio(4 / 3, 'auto', 90)).toBe(3 / 4)
  expect(miniRatio(4 / 3, '21:9')).toBe(21 / 9)
  expect(miniRatio(Number.NaN)).toBe(16 / 9)
  for (const area of [work, { x: -220, y: 40, width: 220, height: 155 }]) {
    for (const ratio of [16/9, 9/16, 4/3, 21/9]) {
      const start = initialMiniBounds(area, ratio)
      const { minWidth, maxWidth } = miniLimits(area, ratio)
      for (const edge of resizeEdges) for (const dx of [-4000, 25, 4000]) for (const dy of [-4000, 44, 4000]) {
        const r = resizeMiniBounds(start, area, ratio, edge, dx, dy)
        expect(r.width).toBeGreaterThanOrEqual(minWidth)
        expect(r.width).toBeLessThanOrEqual(maxWidth)
        expect(Math.abs(r.width / ratio - r.height)).toBeLessThanOrEqual(0.5001)
        expect(r.x).toBeGreaterThanOrEqual(area.x); expect(r.y).toBeGreaterThanOrEqual(area.y)
        expect(r.x + r.width).toBeLessThanOrEqual(area.x + area.width)
        expect(r.y + r.height).toBeLessThanOrEqual(area.y + area.height)
      }
    }
  }
  expect(playerWindowCommand.safeParse({action:'miniResize',phase:'start',edge:'nw'}).success).toBe(true)
  expect(playerWindowCommand.safeParse({action:'miniResize',phase:'start',edge:'unknown'}).success).toBe(false)
  expect(playerWindowCommand.safeParse({action:'miniResize',phase:'move',dx:Infinity,dy:1}).success).toBe(false)
})

it('changes the native host, keeps overlay aligned, restores normal constraints and ignores stale/ordinary-window gestures', () => {
  vi.useFakeTimers()
  const normal = { x: -1400, y: 90, width: 1000, height: 650 }
  let bounds = { ...normal }
  const onClose = vi.fn(), view = new PlayerWindow('', { onClose, onArrow: vi.fn(), onFullscreenChange: vi.fn() }, defaults)
  const base = { isDestroyed:()=>false, isVisible:()=>true, isMaximized:()=>false, isMinimized:()=>false, destroy:vi.fn() }
  const host = { ...base, getBounds:()=>({...bounds}), getContentBounds:()=>({...bounds}), getNormalBounds:()=>({...normal}),
    setBounds:vi.fn((rect: typeof bounds) => { bounds = rect }), setMinimumSize:vi.fn(), setAspectRatio:vi.fn(), setAlwaysOnTop:vi.fn() }
  const hud = {...base, setBounds:vi.fn(), webContents:{send:vi.fn()}}
  Object.assign(view,{host,hud,hudReady:true})
  try {
    view.broadcast({...idle,status:'playing',videoReady:true,displayAspect:16/9})
    const input = (cmd: Parameters<typeof view.handleCommand>[0])=>view.handleCommand(cmd)
    input({action:'miniResize',phase:'start',edge:'nw'}); input({action:'miniResize',phase:'move',dx:30,dy:30})
    expect(host.setBounds).not.toHaveBeenCalled()
    input({action:'mini'})
    const initial = {...bounds}
    expect(host.setMinimumSize).toHaveBeenLastCalledWith(320,180); expect(host.setAlwaysOnTop).toHaveBeenLastCalledWith(true)
    input({action:'miniResize',phase:'start',edge:'nw'}); input({action:'miniResize',phase:'move',dx:160,dy:90})
    expect(bounds).toEqual({x:initial.x+160,y:initial.y+90,width:initial.width-160,height:initial.height-90})
    expect(hud.setBounds).toHaveBeenLastCalledWith(bounds)
    input({action:'miniResize',phase:'move',dx:160,dy:90})
    expect(bounds.width).toBe(initial.width-160) // no accumulating deltas
    input({action:'miniResize',phase:'end'})
    input({action:'miniResize',phase:'move',dx:-900,dy:-900})
    expect(bounds.width).toBe(initial.width-160)
    input({action:'mini'})
    expect(bounds).toEqual(normal); expect(hud.setBounds).toHaveBeenLastCalledWith(normal)
    expect(host.setAspectRatio).toHaveBeenLastCalledWith(0); expect(host.setMinimumSize).toHaveBeenLastCalledWith(640,380)
    expect(host.setAlwaysOnTop).toHaveBeenLastCalledWith(false); expect(onClose).not.toHaveBeenCalled()
  } finally { view.close(); vi.useRealTimers() }
})
