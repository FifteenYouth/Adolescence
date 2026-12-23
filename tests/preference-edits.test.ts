import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { PreferenceStore } from '../src/main/preferences'
import { PreferenceEdits } from '../src/renderer/src/preferenceEdits'
import { defaults, type Preferences } from '../src/shared/preferences'

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const turn = async () => { await Promise.resolve(); await Promise.resolve() }

it('merges sparse edits at the disk boundary, rejects invalid fields, and survives reopening', () => {
  const dir = mkdtempSync(join(tmpdir(), 'adolescence-preferences-'))
  try {
    const path = join(dir, 'preferences.json')
    writeFileSync(path, JSON.stringify({ ...defaults, hudOpacity: 12, size: 46, liftSubtitlesWithHud: true }))
    const store = new PreferenceStore(path)
    expect(store.value).toMatchObject({
      hudOpacity: 62,
      hudPanelOpacity: 86,
      hudTheme: 'follow',
      hudScrim: false,
      size: 46,
      liftSubtitlesWithHud: true,
    })
    store.patch({ theme: 'dark', hudTheme: 'light', hudPanelOpacity: 92, hudScrim: true })
    store.patch({ tmdbLanguage: 'ja-JP' })
    store.patch({ holdSpeed: 3, creditsSeconds: 95 })
    const file = readFileSync(path, 'utf8')
    expect(() => store.patch({ introSeconds: 900, theme: 'light' })).toThrow()
    expect(() => store.patch({ hudOpacity: 5 })).toThrow()
    expect(() => store.patch({ hudPanelOpacity: 20 })).toThrow()
    expect(() => store.patch({ apiKey: 'not-a-real-key' })).toThrow()
    expect(readFileSync(path, 'utf8')).toBe(file)
    expect(file).not.toContain('not-a-real-key')
    expect(new PreferenceStore(path).value).toMatchObject({
      theme: 'dark',
      hudTheme: 'light',
      hudOpacity: 62,
      hudPanelOpacity: 92,
      hudScrim: true,
      size: 46,
      liftSubtitlesWithHud: true,
      tmdbLanguage: 'ja-JP',
      holdSpeed: 3,
      creditsSeconds: 95,
    })

    const legacyPath = join(dir, 'legacy.json')
    writeFileSync(legacyPath, JSON.stringify({ ...defaults, hudOpacity: 66 }))
    expect(new PreferenceStore(legacyPath).value.hudOpacity).toBe(66)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

it('coalesces rapid edits, updates optimistically, and never reverts a newer committed broadcast', async () => {
  const one = deferred<Preferences>(), two = deferred<Preferences>()
  const write = vi.fn().mockReturnValueOnce(one.promise).mockReturnValueOnce(two.promise)
  const notify = vi.fn(), fail = vi.fn()
  const edits = new PreferenceEdits(defaults, write, notify, fail)
  const edit = (p: Partial<Preferences>) => edits.edit(old => ({ ...old, ...p }))
  edit({ speed: 2 }); edit({ speed: 2.5 }); edit({ theme: 'dark' })
  expect(edits.value).toMatchObject({ speed: 2.5, theme: 'dark' })
  await turn()
  expect(write.mock.calls).toEqual([[{ speed: 2.5, theme: 'dark' }]])
  edit({ speed: 3 }); edit({ volumeMax: 150 })
  const first = { ...defaults, speed: 2.5, theme: 'dark' } as Preferences
  edits.receive(first)
  edits.receive({ ...first, tmdbLanguage: 'ja-JP' })
  one.resolve(first); await turn()
  expect(edits.value).toMatchObject({ speed: 3, volumeMax: 150, tmdbLanguage: 'ja-JP' })
  expect(write.mock.calls[1]).toEqual([{ speed: 3, volumeMax: 150 }])
  const end = edits.flush()
  two.resolve(edits.value)
  await expect(end).resolves.toBe(true)
  expect(notify.mock.lastCall).toEqual([edits.value, false])
  expect(fail).not.toHaveBeenCalled()
})

it('rolls back only a failed write and still persists edits queued after it', async () => {
  const one = deferred<Preferences>(), two = deferred<Preferences>()
  const write = vi.fn().mockReturnValueOnce(one.promise).mockReturnValueOnce(two.promise)
  const fail = vi.fn()
  const edits = new PreferenceEdits(defaults, write, vi.fn(), fail)
  edits.edit(v => ({ ...v, theme: 'light', speed: 2 }))
  await turn()
  edits.edit(v => ({ ...v, speed: 4 }))
  const closing = edits.flush()
  one.reject(new Error('fixture disk full')); await turn()
  expect(edits.value).toMatchObject({ theme: defaults.theme, speed: 4 })
  two.resolve({ ...defaults, speed: 4 })
  await expect(closing).resolves.toBe(false)
  expect(fail).toHaveBeenCalledWith('fixture disk full')
  expect(write.mock.calls[1]).toEqual([{ speed: 4 }])
  await expect(edits.flush()).resolves.toBe(true)
})
