import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { basename, dirname, resolve, sep } from 'node:path'
import type { ReleaseAssetInfo, UpdateInstallMode, UpdateState } from '../shared/types'
import { UserError } from './utils'

export const GITHUB_OWNER = 'FifteenYouth'
export const GITHUB_REPO = 'Adolescence'
export const RELEASES_LATEST_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`

type ParsedSemver = {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

export function parseSemver(raw: string): ParsedSemver | undefined {
  const cleaned = raw.trim().replace(/^v/i, '')
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned)
  if (!match) return undefined
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.').filter(Boolean) : [],
  }
}

export function compareVersions(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return 0
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0
  if (pa.prerelease.length === 0) return 1
  if (pb.prerelease.length === 0) return -1
  const len = Math.max(pa.prerelease.length, pb.prerelease.length)
  for (let i = 0; i < len; i++) {
    const ai = pa.prerelease[i]
    const bi = pb.prerelease[i]
    if (ai === undefined) return -1
    if (bi === undefined) return 1
    if (ai === bi) continue
    const an = /^\d+$/.test(ai)
    const bn = /^\d+$/.test(bi)
    if (an && bn) return Number(ai) > Number(bi) ? 1 : -1
    if (an) return -1
    if (bn) return 1
    return ai > bi ? 1 : -1
  }
  return 0
}

export function isTrustedDownloadUrl(rawUrl: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  if (url.username || url.password) return false
  const host = url.hostname.toLowerCase()
  return (
    host === 'github.com' ||
    host === 'api.github.com' ||
    host.endsWith('.githubusercontent.com')
  )
}

export type GithubReleaseAsset = {
  name?: unknown
  browser_download_url?: unknown
  size?: unknown
  digest?: unknown
}

export function selectWindowsInstallerAsset(
  assets: GithubReleaseAsset[],
): ReleaseAssetInfo | undefined {
  const candidates = assets
    .map((item) => {
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      const url =
        typeof item.browser_download_url === 'string' ? item.browser_download_url.trim() : ''
      const size = typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0
        ? item.size
        : 0
      const digestRaw = typeof item.digest === 'string' ? item.digest.trim() : ''
      const sha256Match = /^sha256:([0-9a-f]{64})$/i.exec(digestRaw)
      return {
        name,
        downloadUrl: url,
        size,
        sha256: sha256Match ? sha256Match[1].toLowerCase() : undefined,
      }
    })
    .filter((a) => a.name && isTrustedDownloadUrl(a.downloadUrl) && /\.exe$/i.test(a.name))

  return (
    candidates.find((a) => /^Adolescence-Setup-.*\.exe$/i.test(a.name)) ?? candidates[0]
  )
}

export function parseLatestYmlSha512(
  ymlText: string,
  expectedFileName: string,
): string | undefined {
  const normalizedTarget = expectedFileName.trim().toLowerCase()
  const lines = ymlText.split(/\r?\n/)
  let matchedFile = false
  let fallbackSha512: string | undefined
  let topPath: string | undefined

  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const urlMatch = /^(?:-\s*)?url:\s*['"]?([^'"]+)['"]?$/i.exec(line)
    if (urlMatch) {
      matchedFile = basename(urlMatch[1].trim()).toLowerCase() === normalizedTarget
      continue
    }
    const pathMatch = /^path:\s*['"]?([^'"]+)['"]?$/i.exec(line)
    if (pathMatch) {
      topPath = basename(pathMatch[1].trim()).toLowerCase()
      matchedFile = topPath === normalizedTarget
      continue
    }
    const shaMatch = /^sha512:\s*['"]?([A-Za-z0-9+/=]{64,})['"]?$/i.exec(line)
    if (shaMatch) {
      if (matchedFile) return shaMatch[1]
      fallbackSha512 = shaMatch[1]
    }
  }
  return topPath === normalizedTarget ? fallbackSha512 : undefined
}

export function detectInstallMode({
  development,
  execPath,
  existsFn = existsSync,
}: {
  development: boolean
  execPath: string
  existsFn?: (p: string) => boolean
}): UpdateInstallMode {
  if (development) return 'dev'
  const uninstaller = resolve(dirname(execPath), 'Uninstall Adolescence.exe')
  return existsFn(uninstaller) ? 'nsis' : 'portable'
}

export function buildInstallerArgs(mode: 'nsis' | 'portable'): string[] {
  return mode === 'nsis' ? ['/S', '--updated', '--force-run'] : ['--updated']
}

function sanitizeFileName(name: string): string {
  const base = basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
  if (!base || base === '.' || base === '..') throw new UserError('无效的安装包文件名。')
  return base
}

function extractVersionFromFileName(name: string): string | undefined {
  const match = /Adolescence-Setup-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.exe$/i.exec(name)
  return match?.[1]
}

async function hashFile(
  path: string,
  algorithm: 'sha256' | 'sha512',
): Promise<{ hex: string; base64: string }> {
  return new Promise((done, fail) => {
    const hash = createHash(algorithm)
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.once('error', fail)
    stream.once('end', () => {
      const digest = hash.digest()
      done({ hex: digest.toString('hex'), base64: digest.toString('base64') })
    })
  })
}

export type AppUpdaterOptions = {
  currentVersion: string
  updatesDir: string
  installMode: UpdateInstallMode
  fetchFn: (url: string, init?: RequestInit) => Promise<Response>
  onChange: (state: UpdateState) => void
  onBeforeInstall: () => Promise<void>
  onQuit: () => void
  canInstallNow?: () => boolean
  openExternalFn?: (url: string) => Promise<void>
  showItemInFolderFn?: (path: string) => void
  spawnFn?: typeof spawn
}

export class AppUpdater {
  private state: UpdateState
  private controller?: AbortController
  private activeDownload?: Promise<UpdateState>
  private cancelled = false

  constructor(private options: AppUpdaterOptions) {
    this.state = {
      phase: 'idle',
      currentVersion: options.currentVersion,
      installMode: options.installMode,
      canAutoInstall: options.installMode === 'nsis',
    }
  }

  getState(): UpdateState {
    return { ...this.state }
  }

  private setState(next: UpdateState) {
    this.state = next
    this.options.onChange({ ...next })
    return { ...next }
  }

  private patchState(patch: Partial<UpdateState>) {
    return this.setState({ ...this.state, ...patch })
  }

  private safeAssetPath(fileName: string): string {
    const root = resolve(this.options.updatesDir)
    const target = resolve(root, sanitizeFileName(fileName))
    if (!target.startsWith(root + sep)) {
      throw new UserError('更新文件目标路径无效。')
    }
    return target
  }

  cleanupOldUpdates() {
    const dir = this.options.updatesDir
    if (!existsSync(dir)) return
    try {
      for (const name of readdirSync(dir)) {
        const full = resolve(dir, name)
        if (name.endsWith('.part')) {
          rmSync(full, { force: true })
          continue
        }
        const ver = extractVersionFromFileName(name)
        if (ver && compareVersions(ver, this.options.currentVersion) <= 0) {
          rmSync(full, { force: true })
        }
      }
    } catch {
      /* Ignore cleanup failures so startup is never blocked. */
    }
  }

  private async verifyFile(path: string, asset: ReleaseAssetInfo): Promise<boolean> {
    if (!existsSync(path)) return false
    try {
      const size = statSync(path).size
      if (asset.size > 0 && size !== asset.size) return false
      if (asset.sha256) {
        const digest = await hashFile(path, 'sha256')
        return digest.hex.toLowerCase() === asset.sha256.toLowerCase()
      }
      if (asset.sha512) {
        const digest = await hashFile(path, 'sha512')
        return digest.base64 === asset.sha512
      }
      return size > 0
    } catch {
      return false
    }
  }

  async check(): Promise<UpdateState> {
    if (this.state.phase === 'downloading' || this.state.phase === 'verifying' || this.state.phase === 'installing') {
      return this.getState()
    }
    this.patchState({
      phase: 'checking',
      error: undefined,
      downloadedBytes: undefined,
      totalBytes: undefined,
      percent: undefined,
      bytesPerSecond: undefined,
    })

    const checkedAt = new Date().toISOString()
    try {
      const res = await this.options.fetchFn(RELEASES_LATEST_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Adolescence/${this.options.currentVersion}`,
        },
        signal: AbortSignal.timeout(15_000),
      })

      if (res.status === 404) {
        return this.setState({
          phase: 'up-to-date',
          currentVersion: this.options.currentVersion,
          latestVersion: this.options.currentVersion,
          installMode: this.options.installMode,
          canAutoInstall: this.options.installMode === 'nsis',
          releaseUrl: RELEASES_PAGE_URL,
          checkedAt,
        })
      }
      if (res.status === 403 || res.status === 429) {
        throw new UserError('GitHub API 请求频率受限，请稍后再试。')
      }
      if (!res.ok) {
        throw new UserError(`检查更新失败（HTTP ${res.status}）。`)
      }

      const data = (await res.json()) as {
        tag_name?: unknown
        name?: unknown
        body?: unknown
        published_at?: unknown
        html_url?: unknown
        assets?: unknown
      }
      const tag = typeof data.tag_name === 'string' ? data.tag_name.trim() : ''
      const latestVersion = tag.replace(/^v/i, '')
      if (!parseSemver(latestVersion)) {
        throw new UserError('无法解析远端版本号。')
      }
      const releaseUrl =
        typeof data.html_url === 'string' && data.html_url.startsWith(`https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`)
          ? data.html_url
          : RELEASES_PAGE_URL
      const releaseName = typeof data.name === 'string' ? data.name.trim() : tag
      const releaseNotes = typeof data.body === 'string' ? data.body.trim() : ''
      const publishedAt = typeof data.published_at === 'string' ? data.published_at : undefined

      if (compareVersions(latestVersion, this.options.currentVersion) <= 0) {
        return this.setState({
          phase: 'up-to-date',
          currentVersion: this.options.currentVersion,
          latestVersion,
          releaseName,
          releaseNotes,
          publishedAt,
          releaseUrl,
          installMode: this.options.installMode,
          canAutoInstall: this.options.installMode === 'nsis',
          checkedAt,
        })
      }

      const rawAssets = Array.isArray(data.assets) ? (data.assets as GithubReleaseAsset[]) : []
      const asset = selectWindowsInstallerAsset(rawAssets)
      if (!asset) {
        throw new UserError(`发现新版本 v${latestVersion}，但尚未找到 Windows 安装包。`)
      }

      if (!asset.sha256) {
        const ymlAsset = rawAssets.find(
          (item) =>
            typeof item.name === 'string' &&
            item.name.toLowerCase() === 'latest.yml' &&
            typeof item.browser_download_url === 'string' &&
            isTrustedDownloadUrl(item.browser_download_url),
        )
        if (ymlAsset && typeof ymlAsset.browser_download_url === 'string') {
          try {
            const ymlRes = await this.options.fetchFn(ymlAsset.browser_download_url, {
              headers: { 'User-Agent': `Adolescence/${this.options.currentVersion}` },
              signal: AbortSignal.timeout(10_000),
            })
            if (ymlRes.ok) {
              const sha512 = parseLatestYmlSha512(await ymlRes.text(), asset.name)
              if (sha512) asset.sha512 = sha512
            }
          } catch {
            /* Keep size verification if latest.yml cannot be retrieved. */
          }
        }
      }

      const targetPath = this.safeAssetPath(asset.name)
      const alreadyReady = await this.verifyFile(targetPath, asset)
      return this.setState({
        phase: alreadyReady ? 'ready' : 'available',
        currentVersion: this.options.currentVersion,
        latestVersion,
        releaseName,
        releaseNotes,
        publishedAt,
        releaseUrl,
        asset,
        installerPath: alreadyReady ? targetPath : undefined,
        downloadedBytes: alreadyReady ? asset.size : undefined,
        totalBytes: asset.size || undefined,
        percent: alreadyReady ? 100 : undefined,
        installMode: this.options.installMode,
        canAutoInstall: this.options.installMode === 'nsis',
        checkedAt,
      })
    } catch (error) {
      const message =
        error instanceof UserError
          ? error.message
          : error instanceof Error && error.name === 'TimeoutError'
            ? '检查更新超时，请检查网络连接或系统代理。'
            : '无法连接 GitHub 检查更新，请检查网络或系统代理。'
      return this.patchState({
        phase: 'error',
        error: message,
        checkedAt,
      })
    }
  }

  async download(autoInstall = false): Promise<UpdateState> {
    if (this.activeDownload) return this.activeDownload
    const asset = this.state.asset
    if (!asset) throw new UserError('当前没有可下载的更新，请先检查更新。')
    if (this.state.phase === 'ready' && this.state.installerPath && existsSync(this.state.installerPath)) {
      if (autoInstall && this.state.canAutoInstall && (this.options.canInstallNow?.() ?? true)) {
        await this.install()
      }
      return this.getState()
    }
    if (!isTrustedDownloadUrl(asset.downloadUrl)) {
      throw new UserError('更新下载地址不受信任，已拦截。')
    }

    mkdirSync(this.options.updatesDir, { recursive: true })
    const finalPath = this.safeAssetPath(asset.name)
    const partPath = finalPath + '.part'
    rmSync(partPath, { force: true })

    this.cancelled = false
    const controller = new AbortController()
    this.controller = controller

    const work = (async (): Promise<UpdateState> => {
      this.patchState({
        phase: 'downloading',
        error: undefined,
        downloadedBytes: 0,
        totalBytes: asset.size || undefined,
        percent: 0,
        bytesPerSecond: 0,
      })

      try {
        const res = await this.options.fetchFn(asset.downloadUrl, {
          headers: { 'User-Agent': `Adolescence/${this.options.currentVersion}` },
          signal: controller.signal,
        })
        if (res.url && !isTrustedDownloadUrl(res.url)) {
          throw new UserError('更新下载重定向地址不受信任，已拦截。')
        }
        if (!res.ok || !res.body) {
          throw new UserError(`下载更新失败（HTTP ${res.status}）。`)
        }

        const headerLen = Number(res.headers.get('content-length') || '0')
        const totalBytes = asset.size || (Number.isFinite(headerLen) && headerLen > 0 ? headerLen : 0)
        const sha256 = asset.sha256 ? createHash('sha256') : undefined
        const sha512 = !sha256 && asset.sha512 ? createHash('sha512') : undefined
        const writer = createWriteStream(partPath)
        const reader = res.body.getReader()
        let downloaded = 0
        let lastEmit = 0
        let speedStart = Date.now()
        let speedBytes = 0
        let bytesPerSecond = 0

        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            if (!value || value.byteLength === 0) continue
            const chunk = Buffer.from(value)
            sha256?.update(chunk)
            sha512?.update(chunk)
            if (!writer.write(chunk)) {
              await new Promise<void>((resolveWrite, rejectWrite) => {
                writer.once('drain', resolveWrite)
                writer.once('error', rejectWrite)
              })
            }
            downloaded += chunk.byteLength
            speedBytes += chunk.byteLength
            const now = Date.now()
            if (now - speedStart >= 400) {
              bytesPerSecond = Math.round((speedBytes * 1000) / (now - speedStart))
              speedStart = now
              speedBytes = 0
            }
            if (now - lastEmit >= 150) {
              lastEmit = now
              this.patchState({
                downloadedBytes: downloaded,
                totalBytes: totalBytes || undefined,
                percent: totalBytes > 0 ? Math.min(99, Math.floor((downloaded / totalBytes) * 100)) : undefined,
                bytesPerSecond,
              })
            }
          }
          await new Promise<void>((resolveEnd, rejectEnd) => {
            writer.end((err?: Error | null) => (err ? rejectEnd(err) : resolveEnd()))
          })
        } catch (err) {
          writer.destroy()
          throw err
        }

        if (this.cancelled) {
          rmSync(partPath, { force: true })
          return this.patchState({
            phase: 'available',
            downloadedBytes: undefined,
            totalBytes: asset.size || undefined,
            percent: undefined,
            bytesPerSecond: undefined,
            error: undefined,
          })
        }

        this.patchState({
          phase: 'verifying',
          downloadedBytes: downloaded,
          totalBytes: totalBytes || downloaded,
          percent: 100,
          bytesPerSecond: 0,
        })

        if (asset.size > 0 && downloaded !== asset.size) {
          throw new UserError('下载文件大小不匹配，请重试。')
        }
        if (sha256 && asset.sha256) {
          const actual = sha256.digest('hex').toLowerCase()
          if (actual !== asset.sha256.toLowerCase()) {
            throw new UserError('安装包 SHA-256 校验失败，已自动丢弃。')
          }
        } else if (sha512 && asset.sha512) {
          const actual = sha512.digest('base64')
          if (actual !== asset.sha512) {
            throw new UserError('安装包 SHA-512 校验失败，已自动丢弃。')
          }
        }

        renameSync(partPath, finalPath)
        const readyState = this.patchState({
          phase: 'ready',
          installerPath: finalPath,
          downloadedBytes: downloaded,
          totalBytes: totalBytes || downloaded,
          percent: 100,
          bytesPerSecond: undefined,
          error: undefined,
        })

        if (autoInstall && this.state.canAutoInstall && (this.options.canInstallNow?.() ?? true)) {
          setTimeout(() => {
            if (this.state.phase === 'ready' && this.state.installerPath === finalPath) {
              void this.install().catch(() => {})
            }
          }, 600)
        }
        return readyState
      } catch (error) {
        rmSync(partPath, { force: true })
        if (this.cancelled || (error instanceof Error && error.name === 'AbortError')) {
          return this.patchState({
            phase: 'available',
            downloadedBytes: undefined,
            totalBytes: asset.size || undefined,
            percent: undefined,
            bytesPerSecond: undefined,
            error: undefined,
          })
        }
        const message =
          error instanceof UserError
            ? error.message
            : '下载更新失败，请检查网络连接或稍后重试。'
        return this.patchState({
          phase: 'error',
          error: message,
          bytesPerSecond: undefined,
        })
      } finally {
        if (this.controller === controller) this.controller = undefined
        this.activeDownload = undefined
      }
    })()

    this.activeDownload = work
    return work
  }

  cancel(): UpdateState {
    if (!this.controller) return this.getState()
    this.cancelled = true
    this.controller.abort()
    return this.getState()
  }

  async install(): Promise<void> {
    const installerPath = this.state.installerPath
    if (!installerPath || !existsSync(installerPath)) {
      throw new UserError('未找到已下载的安装包，请重新下载。')
    }
    const root = resolve(this.options.updatesDir)
    const resolved = resolve(installerPath)
    if (!resolved.startsWith(root + sep)) {
      throw new UserError('安装包路径超出更新目录。')
    }
    if (this.options.installMode === 'dev') {
      this.options.showItemInFolderFn?.(resolved)
      throw new UserError('开发模式不自动覆盖安装，已在文件资源管理器中定位已下载安装包。')
    }
    this.patchState({ phase: 'installing', error: undefined })
    try {
      await this.options.onBeforeInstall()
      const args = buildInstallerArgs(this.options.installMode)
      const spawnFn = this.options.spawnFn ?? spawn
      const child = spawnFn(resolved, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: this.options.installMode === 'nsis',
      })
      child.unref()
      this.options.onQuit()
    } catch (error) {
      const msg = error instanceof UserError ? error.message : '启动更新程序失败。'
      this.patchState({ phase: 'error', error: msg })
      throw new UserError(msg)
    }
  }

  async openReleasePage(): Promise<void> {
    const url =
      this.state.releaseUrl &&
      this.state.releaseUrl.startsWith(`https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`)
        ? this.state.releaseUrl
        : RELEASES_PAGE_URL
    if (this.options.openExternalFn) {
      await this.options.openExternalFn(url)
    }
  }
}
