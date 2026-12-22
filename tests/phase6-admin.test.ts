import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EmbyAdmin, sanitizeOptions } from '../src/main/api/admin'
import { PreferenceStore } from '../src/main/preferences'
import type { Server } from '../src/main/storage'
import { UserError } from '../src/main/utils'
import { defaults } from '../src/shared/preferences'

const server: Server = {
  id: 'srv-1',
  name: 'Home Emby',
  url: 'https://emby.example.com',
  userAgent: 'Adolescence/0.1.0',
  referer: '',
  username: 'alice',
  token: 'tok-secret',
  userId: 'user-1',
  allowBadCert: false,
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function emptyResponse(status = 204) {
  return new Response(null, { status })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('EmbyAdmin', () => {
  it('checks administrator rights and revalidates the folder ID and name before removal', async () => {
    const target = { serverId: server.id, id: 'vf-5', name: '电影 & 剧集' }
    let isAdmin = false
    const removed: URL[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/Users/user-1')) return jsonResponse({ Policy: { IsAdministrator: isAdmin } })
      if (url.pathname.endsWith('/System/Info')) return jsonResponse({})
      if (url.pathname.endsWith('/VirtualFolders/Query'))
        return jsonResponse({ Items: [{ Id: target.id, ItemId: '5', Name: target.name }] })
      if (url.pathname.endsWith('/Library/VirtualFolders/Delete') && init?.method === 'POST') {
        removed.push(url)
        return emptyResponse()
      }
      throw new Error('Unexpected request')
    })
    const admin = new EmbyAdmin(server, 'test')
    await expect(admin.deleteLibrary(target)).rejects.toThrow('无管理员权限')
    isAdmin = true
    await expect(admin.deleteLibrary({ ...target, id: '5' })).rejects.toThrow('已变更')
    await expect(admin.deleteLibrary({ ...target, name: '旧名称' })).rejects.toThrow('已变更')
    expect(removed).toHaveLength(0)
    await admin.deleteLibrary(target)
    expect(removed).toHaveLength(1)
    expect(Object.fromEntries(removed[0].searchParams)).toEqual({ id: target.id, name: target.name })
  })

  it('returns isAdmin based on Policy.IsAdministrator and falls back to /System/Info/Public on 403', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/Users/user-1')) {
        return jsonResponse({ Policy: { IsAdministrator: true } })
      }
      if (url.endsWith('/System/Info')) {
        return jsonResponse({
          ServerName: 'Media Core',
          Version: '4.8.10',
          OperatingSystem: 'Linux',
        })
      }
      throw new Error('Unexpected URL: ' + url)
    })

    const admin = new EmbyAdmin(server, 'dev-1')
    expect(await admin.status()).toEqual({
      serverId: 'srv-1',
      serverName: 'Media Core',
      username: 'alice',
      isAdmin: true,
      version: '4.8.10',
      operatingSystem: 'Linux',
    })

    fetchSpy.mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/Users/user-1')) {
        return jsonResponse({ Policy: { IsAdministrator: false } })
      }
      if (url.endsWith('/System/Info')) {
        return emptyResponse(403)
      }
      if (url.endsWith('/System/Info/Public')) {
        return jsonResponse({ ServerName: 'Public Name', Version: '4.8.9' })
      }
      throw new Error('Unexpected URL: ' + url)
    })

    expect(await admin.status()).toEqual({
      serverId: 'srv-1',
      serverName: 'Public Name',
      username: 'alice',
      isAdmin: false,
      version: '4.8.9',
      operatingSystem: undefined,
    })
  })

  it('rejects non-admin users cleanly on overview()', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/Users/user-1')) {
        return jsonResponse({ Policy: { IsAdministrator: false } })
      }
      if (url.endsWith('/System/Info')) return emptyResponse(403)
      if (url.endsWith('/System/Info/Public')) return jsonResponse({ ServerName: 'Home Emby' })
      throw new Error('Unexpected URL: ' + url)
    })

    const admin = new EmbyAdmin(server, 'dev-1')
    await expect(admin.overview()).rejects.toThrow(UserError)
    await expect(admin.overview()).rejects.toThrow('当前账号无管理员权限。')
  })

  it('maps 401/403/404 responses to clear Chinese UserError messages', async () => {
    const admin = new EmbyAdmin(server, 'dev-1')

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(emptyResponse(401))
    await expect(admin.status()).rejects.toThrow('登录已失效，请重新添加此账号。')

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(emptyResponse(403))
    await expect(admin.status()).rejects.toThrow('当前账号无管理员权限（HTTP 403）。')

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(emptyResponse(404))
    await expect(admin.status()).rejects.toThrow('服务器不支持此管理接口（HTTP 404）。')
  })

  it('deduplicates refreshLibrary() when already running and posts when idle', async () => {
    const calls: string[] = []
    let taskState: 'Running' | 'Idle' = 'Running'

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push(`${method} ${url}`)
      if (url.endsWith('/Users/user-1')) return jsonResponse({ Policy: { IsAdministrator: true } })
      if (url.endsWith('/System/Info')) return jsonResponse({ ServerName: 'Home Emby' })
      if (url.endsWith('/ScheduledTasks')) {
        return jsonResponse([
          { Id: 't1', Name: 'Scan media library', Key: 'RefreshLibrary', State: taskState },
        ])
      }
      if (url.endsWith('/Library/Refresh') && method === 'POST') return emptyResponse(204)
      throw new Error('Unexpected request: ' + method + ' ' + url)
    })

    const admin = new EmbyAdmin(server, 'dev-1')
    expect(await admin.refreshLibrary()).toEqual({ accepted: false, alreadyRunning: true })
    expect(calls.some((c) => c.endsWith('/Library/Refresh'))).toBe(false)

    taskState = 'Idle'
    expect(await admin.refreshLibrary()).toEqual({ accepted: true, alreadyRunning: false })
    expect(calls.some((c) => c === 'POST https://emby.example.com/Library/Refresh')).toBe(true)
  })

  it('preserves untouched server LibraryOptions fields in updateLibraryOptions()', async () => {
    let postedBody: Record<string, unknown> | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/Users/user-1')) return jsonResponse({ Policy: { IsAdministrator: true } })
      if (url.endsWith('/System/Info')) return jsonResponse({ ServerName: 'Home Emby' })
      if (url.endsWith('/Library/VirtualFolders/Query')) {
        return jsonResponse({
          Items: [
            {
              ItemId: 'lib-1',
              Name: '电影',
              CollectionType: 'movies',
              LibraryOptions: {
                EnableRealtimeMonitor: false,
                EnableChapterImageExtraction: false,
                EnableAutomaticSeriesGrouping: true,
                CustomServerFlag: 'keep-me',
                PathInfos: [{ Path: '/media/movies', NetworkPath: 'smb://nas/movies' }],
                TypeOptions: [
                  {
                    Type: 'Movie',
                    MetadataFetchers: ['TheMovieDb'],
                    MetadataFetcherOrder: ['TheMovieDb'],
                    DisabledMetadataFetchers: [],
                    ImageFetchers: ['TheMovieDb'],
                    ImageFetcherOrder: ['TheMovieDb'],
                    DisabledImageFetchers: [],
                    CustomTypeFlag: 42,
                  },
                ],
              },
            },
          ],
        })
      }
      if (url.endsWith('/Library/VirtualFolders/LibraryOptions') && method === 'POST') {
        postedBody = JSON.parse(String(init?.body))
        return emptyResponse(204)
      }
      throw new Error('Unexpected request: ' + method + ' ' + url)
    })

    const admin = new EmbyAdmin(server, 'dev-1')
    await admin.updateLibraryOptions({
      serverId: 'srv-1',
      id: 'lib-1',
      enableRealtimeMonitor: true,
      enableChapterImageExtraction: true,
      metadataFetchers: ['OMDb', 'TheMovieDb'],
      disabledMetadataFetchers: ['OMDb'],
    })

    expect(postedBody).toEqual({
      Id: 'lib-1',
      LibraryOptions: {
        EnableRealtimeMonitor: true,
        EnableChapterImageExtraction: true,
        EnableAutomaticSeriesGrouping: true,
        CustomServerFlag: 'keep-me',
        PathInfos: [{ Path: '/media/movies', NetworkPath: 'smb://nas/movies' }],
        TypeOptions: [
          {
            Type: 'Movie',
            MetadataFetchers: ['OMDb', 'TheMovieDb'],
            MetadataFetcherOrder: ['OMDb', 'TheMovieDb'],
            DisabledMetadataFetchers: ['OMDb'],
            ImageFetchers: ['TheMovieDb'],
            ImageFetcherOrder: ['TheMovieDb'],
            DisabledImageFetchers: [],
            CustomTypeFlag: 42,
          },
        ],
      },
    })
  })

  it('sanitizeOptions() strips sensitive keys and URL userinfo', () => {
    const cleaned = sanitizeOptions({
      EnableRealtimeMonitor: true,
      Password: 'secret',
      Username: 'admin',
      Token: 'abc',
      ApiKey: 'xyz',
      Nested: {
        ClientSecret: 's',
        Credential: 'c',
        Authorization: 'Bearer 1',
        Safe: 'ok',
      },
      PathInfos: [
        {
          Path: '/media/tv',
          NetworkPath: 'smb://user:pass@host/share',
        },
      ],
    })

    expect(cleaned).toEqual({
      EnableRealtimeMonitor: true,
      Nested: { Safe: 'ok' },
      PathInfos: [{ Path: '/media/tv', NetworkPath: 'smb://host/share' }],
    })
  })

  it('refreshItem() sends exact expected query parameters for missing and replace modes', async () => {
    const calls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input)}`)
      return emptyResponse(204)
    })

    const admin = new EmbyAdmin(server, 'dev-1')
    await admin.refreshItem({ id: 'item-1', mode: 'missing', replaceImages: false })
    await admin.refreshItem({ id: 'item-2', mode: 'replace', replaceImages: true })

    expect(calls).toEqual([
      'POST https://emby.example.com/Items/item-1/Refresh?Recursive=true&MetadataRefreshMode=Default&ImageRefreshMode=Default&ReplaceAllMetadata=false&ReplaceAllImages=false',
      'POST https://emby.example.com/Items/item-2/Refresh?Recursive=true&MetadataRefreshMode=FullRefresh&ImageRefreshMode=FullRefresh&ReplaceAllMetadata=true&ReplaceAllImages=true',
    ])
  })
})

describe('PreferenceStore theme migration', () => {
  it('defaults theme to system, persists dark, and migrates legacy JSON missing theme', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adolescence-theme-'))
    try {
      const path = join(dir, 'preferences.json')
      expect(new PreferenceStore(path).value.theme).toBe('system')

      const store = new PreferenceStore(path)
      store.save({ ...defaults, theme: 'dark' })
      expect(new PreferenceStore(path).value.theme).toBe('dark')

      const legacy: Record<string, unknown> = { ...defaults }
      delete legacy.theme
      writeFileSync(path, JSON.stringify(legacy))
      expect(new PreferenceStore(path).value.theme).toBe('system')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
