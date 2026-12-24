import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { EmbyAdmin } from '../src/main/api/admin'
import type { Server } from '../src/main/storage'

it('requests only the resolved library parent with recursive nonreplacement flags, not another library or global refresh', async () => {
  let administrator = false
  let status = ''
  let omitParent = false
  let scanResponse = 204
  const posted: URL[] = []
  const http = createServer((req, res) => {
    const url = new URL(req.url!, 'http://fixture')
    const send = (data: unknown) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }
    if (url.pathname === '/Users/user') return send({ Policy: { IsAdministrator: administrator } })
    if (url.pathname === '/System/Info') return send({})
    if (url.pathname === '/Library/VirtualFolders/Query')
      return send({ Items: [
        { Id: 'movie-config', ItemId: omitParent ? undefined : 'movie-parent', Name: '电影', RefreshStatus: status },
        { Id: 'tv-config', ItemId: 'tv-parent', Name: '剧集' },
      ] })
    if (req.method === 'POST') {
      posted.push(url)
      res.writeHead(scanResponse).end()
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
  try {
    const server: Server = {
      id: 'server', name: 'fixture', url: 'http://127.0.0.1:' + (http.address() as AddressInfo).port,
      userId: 'user', token: 'fixture', username: 'fixture', userAgent: 'fixture',
      referer: '', allowBadCert: false,
    }
    const admin = new EmbyAdmin(server, 'fixture')
    const movie = { serverId: server.id, id: 'movie-config', name: '电影' }
    await expect(admin.refreshSingleLibrary(movie)).rejects.toThrow('无管理员权限')
    administrator = true
    await expect(admin.refreshSingleLibrary({ ...movie, serverId: 'stale-server' })).rejects.toThrow('服务器已切换')
    await expect(admin.refreshSingleLibrary({ ...movie, id: 'movie-parent' })).rejects.toThrow('已变更')
    await expect(admin.refreshSingleLibrary({ ...movie, name: '旧名称' })).rejects.toThrow('已变更')
    omitParent = true
    await expect(admin.refreshSingleLibrary(movie)).rejects.toThrow('项目 ID')
    omitParent = false
    status = 'Scanning'
    expect(await admin.refreshSingleLibrary(movie)).toEqual({ accepted: false, alreadyRunning: true })
    expect(posted).toHaveLength(0)
    status = ''
    expect(await admin.refreshSingleLibrary(movie)).toEqual({ accepted: true, alreadyRunning: false })
    expect(posted).toHaveLength(1)
    expect(posted[0].pathname).toBe('/Items/movie-parent/Refresh')
    expect(Object.fromEntries(posted[0].searchParams)).toEqual({
      Recursive: 'true', MetadataRefreshMode: 'Default', ImageRefreshMode: 'Default',
      ReplaceAllMetadata: 'false', ReplaceAllImages: 'false',
    })
    scanResponse = 403
    await expect(admin.refreshSingleLibrary(movie)).rejects.toThrow('HTTP 403')
    scanResponse = 500
    await expect(admin.refreshSingleLibrary(movie)).rejects.toThrow('HTTP 500')
    expect(posted.every(url => url.pathname === '/Items/movie-parent/Refresh')).toBe(true)
  } finally {
    await new Promise<void>((resolve, reject) => http.close(error => error ? reject(error) : resolve()))
  }
})
