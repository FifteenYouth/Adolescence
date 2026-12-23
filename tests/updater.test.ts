import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AppUpdater,
  buildInstallerArgs,
  compareVersions,
  detectInstallMode,
  isTrustedDownloadUrl,
  parseLatestYmlSha512,
  parseSemver,
  selectWindowsInstallerAsset,
} from '../src/main/updater'

const temps: string[] = []
function makeTemp() {
  const dir = mkdtempSync(join(tmpdir(), 'adol-updater-'))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length > 0) {
    rmSync(temps.pop()!, { recursive: true, force: true })
  }
})

function streamResponse(bytes: Buffer, opts?: { url?: string; status?: number; signal?: AbortSignal }) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const mid = Math.ceil(bytes.length / 2)
      if (mid > 0) controller.enqueue(bytes.subarray(0, mid))
      if (opts?.signal?.aborted) {
        controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        return
      }
      if (bytes.length > mid) controller.enqueue(bytes.subarray(mid))
      controller.close()
    },
  })
  const res = new Response(body, {
    status: opts?.status ?? 200,
    headers: { 'content-length': String(bytes.length) },
  })
  if (opts?.url) Object.defineProperty(res, 'url', { value: opts.url })
  return res
}

describe('updater pure helpers', () => {
  it('parses and compares semver strings including v prefix and prereleases', () => {
    expect(parseSemver('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] })
    expect(parseSemver('bad')).toBeUndefined()
    expect(compareVersions('0.2.0', '0.1.0')).toBe(1)
    expect(compareVersions('v0.2.0', '0.2.0')).toBe(0)
    expect(compareVersions('0.1.9', '0.2.0')).toBe(-1)
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBe(1)
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1)
  })

  it('allows only HTTPS GitHub download URLs without userinfo', () => {
    expect(
      isTrustedDownloadUrl('https://github.com/FifteenYouth/Adolescence/releases/download/v0.2.0/Adolescence-Setup-0.2.0.exe'),
    ).toBe(true)
    expect(isTrustedDownloadUrl('https://objects.githubusercontent.com/some/file.exe')).toBe(true)
    expect(isTrustedDownloadUrl('http://github.com/FifteenYouth/Adolescence/releases')).toBe(false)
    expect(isTrustedDownloadUrl('https://evil.example.com/Adolescence-Setup-0.2.0.exe')).toBe(false)
    expect(isTrustedDownloadUrl('https://user:pass@github.com/a/b.exe')).toBe(false)
  })

  it('selects preferred NSIS setup asset and parses digest and latest.yml sha512', () => {
    const hash = 'a'.repeat(64)
    const asset = selectWindowsInstallerAsset([
      {
        name: 'Adolescence-0.2.0-win-x64-portable.zip',
        browser_download_url: 'https://github.com/FifteenYouth/Adolescence/releases/download/v0.2.0/p.zip',
        size: 100,
      },
      {
        name: 'Adolescence-Setup-0.2.0.exe',
        browser_download_url: 'https://github.com/FifteenYouth/Adolescence/releases/download/v0.2.0/Adolescence-Setup-0.2.0.exe',
        size: 200,
        digest: `sha256:${hash.toUpperCase()}`,
      },
    ])
    expect(asset).toMatchObject({
      name: 'Adolescence-Setup-0.2.0.exe',
      size: 200,
      sha256: hash,
    })

    const sha512 = 'B'.repeat(88)
    const yml = [
      'version: 0.2.0',
      'files:',
      '  - url: Adolescence-Setup-0.2.0.exe',
      `    sha512: ${sha512}`,
      '    size: 200',
      'path: Adolescence-Setup-0.2.0.exe',
      `sha512: ${sha512}`,
    ].join('\n')
    expect(parseLatestYmlSha512(yml, 'Adolescence-Setup-0.2.0.exe')).toBe(sha512)
    expect(parseLatestYmlSha512(yml, 'other.exe')).toBeUndefined()
  })

  it('detects install mode and builds silent NSIS args', () => {
    expect(detectInstallMode({ development: true, execPath: 'D:\\a\\Adolescence.exe', existsFn: () => true })).toBe('dev')
    expect(detectInstallMode({ development: false, execPath: 'D:\\a\\Adolescence.exe', existsFn: () => true })).toBe('nsis')
    expect(detectInstallMode({ development: false, execPath: 'D:\\a\\Adolescence.exe', existsFn: () => false })).toBe('portable')
    expect(buildInstallerArgs('nsis')).toEqual(['/S', '--updated', '--force-run'])
    expect(buildInstallerArgs('portable')).toEqual(['--updated'])
  })
})

describe('AppUpdater lifecycle', () => {
  it('reports up-to-date when remote version matches or is older', async () => {
    const dir = makeTemp()
    const updater = new AppUpdater({
      currentVersion: '0.2.0',
      updatesDir: dir,
      installMode: 'nsis',
      fetchFn: async () =>
        new Response(JSON.stringify({ tag_name: 'v0.1.0', assets: [] }), { status: 200 }),
      onChange: vi.fn(),
      onBeforeInstall: async () => {},
      onQuit: vi.fn(),
    })
    const state = await updater.check()
    expect(state.phase).toBe('up-to-date')
    expect(state.latestVersion).toBe('0.1.0')
  })

  it('downloads, verifies sha256, and spawns NSIS silently on install', async () => {
    const dir = makeTemp()
    const payload = Buffer.from('fake-nsis-installer-payload-0.3.0')
    const sha256 = createHash('sha256').update(payload).digest('hex')
    const onChange = vi.fn()
    const onBeforeInstall = vi.fn(async () => {})
    const onQuit = vi.fn()
    const unref = vi.fn()
    const spawnFn = vi.fn(() => Object.assign(new EventEmitter(), { unref }) as never)

    const updater = new AppUpdater({
      currentVersion: '0.2.0',
      updatesDir: dir,
      installMode: 'nsis',
      fetchFn: async (url) => {
        if (url.includes('api.github.com')) {
          return new Response(
            JSON.stringify({
              tag_name: 'v0.3.0',
              name: 'Adolescence v0.3.0',
              body: 'New features',
              html_url: 'https://github.com/FifteenYouth/Adolescence/releases/tag/v0.3.0',
              assets: [
                {
                  name: 'Adolescence-Setup-0.3.0.exe',
                  browser_download_url:
                    'https://github.com/FifteenYouth/Adolescence/releases/download/v0.3.0/Adolescence-Setup-0.3.0.exe',
                  size: payload.length,
                  digest: `sha256:${sha256}`,
                },
              ],
            }),
            { status: 200 },
          )
        }
        return streamResponse(payload, {
          url: 'https://release-assets.githubusercontent.com/Adolescence-Setup-0.3.0.exe',
        })
      },
      onChange,
      onBeforeInstall,
      onQuit,
      spawnFn,
    })

    const checked = await updater.check()
    expect(checked.phase).toBe('available')
    const ready = await updater.download(false)
    expect(ready.phase).toBe('ready')
    expect(ready.installerPath && existsSync(ready.installerPath)).toBe(true)

    await updater.install()
    expect(onBeforeInstall).toHaveBeenCalledTimes(1)
    expect(spawnFn).toHaveBeenCalledWith(
      join(dir, 'Adolescence-Setup-0.3.0.exe'),
      ['/S', '--updated', '--force-run'],
      expect.objectContaining({ detached: true, windowsHide: true }),
    )
    expect(unref).toHaveBeenCalledTimes(1)
    expect(onQuit).toHaveBeenCalledTimes(1)
  })

  it('rejects SHA-256 mismatch and removes temporary .part file', async () => {
    const dir = makeTemp()
    const payload = Buffer.from('corrupted-payload')
    const updater = new AppUpdater({
      currentVersion: '0.2.0',
      updatesDir: dir,
      installMode: 'nsis',
      fetchFn: async (url) => {
        if (url.includes('api.github.com')) {
          return new Response(
            JSON.stringify({
              tag_name: 'v0.3.0',
              assets: [
                {
                  name: 'Adolescence-Setup-0.3.0.exe',
                  browser_download_url:
                    'https://github.com/FifteenYouth/Adolescence/releases/download/v0.3.0/Adolescence-Setup-0.3.0.exe',
                  size: payload.length,
                  digest: `sha256:${'0'.repeat(64)}`,
                },
              ],
            }),
            { status: 200 },
          )
        }
        return streamResponse(payload)
      },
      onChange: vi.fn(),
      onBeforeInstall: async () => {},
      onQuit: vi.fn(),
    })

    await updater.check()
    const failed = await updater.download(false)
    expect(failed.phase).toBe('error')
    expect(failed.error).toContain('SHA-256')
    expect(existsSync(join(dir, 'Adolescence-Setup-0.3.0.exe'))).toBe(false)
    expect(existsSync(join(dir, 'Adolescence-Setup-0.3.0.exe.part'))).toBe(false)
  })

  it('cleans up stale installers and .part files on startup', () => {
    const dir = makeTemp()
    writeFileSync(join(dir, 'Adolescence-Setup-0.1.0.exe'), 'old')
    writeFileSync(join(dir, 'Adolescence-Setup-0.2.0.exe'), 'same')
    writeFileSync(join(dir, 'Adolescence-Setup-0.3.0.exe'), 'newer')
    writeFileSync(join(dir, 'Adolescence-Setup-0.3.0.exe.part'), 'partial')

    const updater = new AppUpdater({
      currentVersion: '0.2.0',
      updatesDir: dir,
      installMode: 'nsis',
      fetchFn: async () => new Response('', { status: 404 }),
      onChange: vi.fn(),
      onBeforeInstall: async () => {},
      onQuit: vi.fn(),
    })
    updater.cleanupOldUpdates()

    expect(existsSync(join(dir, 'Adolescence-Setup-0.1.0.exe'))).toBe(false)
    expect(existsSync(join(dir, 'Adolescence-Setup-0.2.0.exe'))).toBe(false)
    expect(existsSync(join(dir, 'Adolescence-Setup-0.3.0.exe.part'))).toBe(false)
    expect(existsSync(join(dir, 'Adolescence-Setup-0.3.0.exe'))).toBe(true)
  })
})
