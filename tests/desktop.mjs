import { _electron } from 'playwright-core'
import executablePath from '../scripts/runtime.cjs'
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'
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
const multi = clip.replace('.mp4', '-multi.mp4')
if (!existsSync(multi)) {
  execFileSync(
    'ffmpeg.exe',
    [
      '-loglevel',
      'error',
      '-i',
      clip,
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo:d=32',
      '-f',
      'srt',
      '-i',
      'pipe:0',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-map',
      '1:a',
      '-map',
      '2:s',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-c:s',
      'mov_text',
      '-metadata:s:a:0',
      'language=eng',
      '-metadata:s:a:1',
      'language=jpn',
      '-metadata:s:s:0',
      'language=eng',
      '-movflags',
      'faststart',
      multi,
    ],
    {
      input: Array.from(
        { length: 15 },
        (_, i) =>
          i +
          1 +
          '\n00:00:' +
          String(i * 2).padStart(2, '0') +
          ',000 --> 00:00:' +
          String(i * 2 + 1).padStart(2, '0') +
          ',000\nEmbedded\n\n',
      ).join(''),
      timeout: 20000,
    },
  )
}
const video = readFileSync(multi)
let holdStartup = true
let starve = !hdr
const startup = Promise.withResolvers()
const refill = Promise.withResolvers()
const image = readFileSync('prototype/assets/still-orbit.jpg')
const sub =
  '[Script Info]\nScriptType: v4.00+\nPlayResX: 640\nPlayResY: 360\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,24,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,18,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:31.00,Default,,0,0,0,,Adolescence ASS\n'

let unreachable = false
let expiredLogin = false
let isAdminUser = true
const adminState = {
  folders: [
    {
      Id: 'virtual-2',
      ItemId: '2',
      Name: '电影',
      CollectionType: 'movies',
      Locations: ['D:\\Media\\Movies'],
      LibraryOptions: {
        EnableRealtimeMonitor: true,
        EnableChapterImageExtraction: false,
        PathInfos: [{ Path: 'D:\\Media\\Movies' }],
        TypeOptions: [
          {
            Type: 'Movie',
            MetadataFetchers: ['TheMovieDb', 'The Open Movie Database'],
            MetadataFetcherOrder: ['TheMovieDb', 'The Open Movie Database'],
            DisabledMetadataFetchers: [],
            ImageFetchers: ['TheMovieDb'],
            ImageFetcherOrder: ['TheMovieDb'],
            DisabledImageFetchers: [],
          },
        ],
      },
    },
    {
      ItemId: '3',
      Name: '剧集',
      CollectionType: 'tvshows',
      Locations: ['D:\\Media\\Shows'],
      LibraryOptions: {
        EnableRealtimeMonitor: false,
        EnableChapterImageExtraction: false,
        PathInfos: [{ Path: 'D:\\Media\\Shows' }],
        TypeOptions: [],
      },
    },
  ],
  scanState: 'Idle',
  scanProgress: 0,
  scanChecks: 0,
  refreshes: [],
}
const movieItem = {
  Id: '9',
  Name: '测试影片',
  Type: 'Movie',
  DateCreated: '2026-12-21T03:08:00.0000000Z',
  ProductionYear: 2026,
  CommunityRating: 8.9,
  Overview: '这是一部用于验证详情页、续播进度与内嵌玻璃播放器的测试影片。',
  Genres: ['科幻', '冒险'],
  People: [
    { Id: '882', Name: '林屿', Role: '主角', PrimaryImageTag: 'portrait' },
    { Id: '881', Name: '周远', Type: 'Director', PrimaryImageTag: 'director' },
    { Name: '陈希', Type: 'Writer' },
  ],
  RunTimeTicks: 320000000,
  UserData: { PlaybackPositionTicks: 30000000, Played: false },
  BackdropImageTags: ['tag'],
  ImageTags: { Primary: 'poster' },
  MediaSources: [
    {
      Id: 'file',
      Path: 'D:\\Films\\测试影片\\Film.2026.1080p.mp4',
      Container: 'mp4',
      Size: video.length,
      Bitrate: 4500000,
      MediaStreams: [
        { Type: 'Video', Index: 0, Codec: 'h264', Width: 1920, Height: 1080 },
        { Type: 'Audio', Index: 1, Codec: 'aac', Channels: 2, Language: 'eng', IsDefault: true },
        { Type: 'Audio', Index: 2, Codec: 'aac', Channels: 2, Language: 'jpn' },
        { Type: 'Subtitle', Index: 3, Codec: 'mov_text', DisplayTitle: '英语' },
        {
          Type: 'Subtitle',
          Index: 8,
          Codec: 'ass',
          IsExternal: true,
          Language: 'chi',
          DisplayTitle: '简体中文 ASS',
        },
      ],
    },
    { Id: 'altfile', Path: '/movies/测试影片/Film.2026.2160p.mkv', Container: 'mkv', Size: 18 * 1024 ** 3 },
  ],
}
const seriesItem = {
  Id: '20',
  Name: '苍穹观测窗',
  Type: 'Series',
  Path: 'Y:\\Media\\Shows\\苍穹观测窗',
  DateCreated: '2026-12-20T08:00:00.0000000Z',
  ProductionYear: 2025,
  CommunityRating: 9.2,
  Overview: '近地轨道观测站失联后的科幻剧集，用于验证系列聚合与分季分集。',
  Genres: ['科幻', '悬疑'],
  UserData: { Played: false, UnplayedItemCount: 2 },
  BackdropImageTags: ['stag'],
  ImageTags: { Primary: 'series-poster' },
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
const episode2 = {
  ...episodeItem,
  Id: '22',
  IndexNumber: 2,
  Name: '远岸',
  Path: '/series/S01E02.mkv',
  DateCreated: 'invalid',
  Overview: '观测站收到一段来自远岸的信号。',
}
const episode3 = { ...episodeItem, Id: '23', ParentIndexNumber: 2, IndexNumber: 1, Name: '新航线' }
let refusedReports = 0
let secondRequests = 0,
  thirdRequests = 0,
  slowSwitch = false
const rejected = []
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
  const path = url.pathname.replace(/^\/(?:proxy|other)\/emby/, '')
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
  if (url.host === 'images.example') {
    if (req.headers['x-emby-token'] || req.headers['x-emby-authorization'] || req.headers.cookie) return fail('image credentials')
    await sleep(420)
    res.writeHead(200, { 'Content-Type': 'image/jpeg' })
    return res.end(stills[0])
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
    if (holdStartup) await startup.promise
    if (starve) {
      const cut = Math.floor(video.length * 0.25)
      if (start < cut) res.write(video.subarray(start, cut))
      await refill.promise
      // Span more than one mpv cache-speed sampling interval.
      const step = Math.ceil(video.length / 24)
      for (let offset = Math.max(cut, start); offset < video.length && !res.destroyed; offset += step) {
        res.write(video.subarray(offset, offset + step))
        await sleep(100)
      }
      return res.end()
    }
    return res.end(video.subarray(start))
  }
  if (path === '/Videos/9/index.bif') {
    if (req.headers['x-emby-token'] !== 'fixture-token') return fail('preview token')
    if (!movieItem.Chapters) {
      res.writeHead(404)
      return res.end()
    }
    const header = Buffer.alloc(80)
    header.write('894249460d0a1a0a', 'hex')
    header.writeUInt32LE(1, 12)
    header.writeUInt32LE(80, 68)
    header.writeUInt32LE(0xffffffff, 72)
    header.writeUInt32LE(80 + image.length, 76)
    return res.end(Buffer.concat([header, image]))
  }
  if (path.startsWith('/Videos/')) {
    if (url.searchParams.get('api_key') !== 'fixture-token') return fail('media token')
    if (path.endsWith('.ass')) {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      return res.end(sub)
    }
    if (path === '/Videos/22/stream' && secondRequests <= 2) {
      const status = secondRequests === 1 ? 403 : 410
      rejected.push(status)
      res.writeHead(status)
      return res.end()
    }
    res.writeHead(302, { Location: '/media' })
    return res.end()
  }
  if (!req.headers['x-emby-authorization']?.includes('Adolescence')) return fail('client')
  if (path === '/System/Info/Public' && unreachable) {
    res.writeHead(503)
    return res.end()
  }
  if (path === '/System/Info/Public') return json({ ServerName: url.pathname.startsWith('/other/') ? '备用片库' : '测试片库' })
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
  if (path === '/Users/u' && expiredLogin && url.pathname.startsWith('/proxy/')) {
    res.writeHead(401)
    return res.end()
  }
  if (path === '/Users/u')
    return json({ Id: 'u', Name: 'Test', Policy: { IsAdministrator: isAdminUser } })
  if (path === '/System/Info') {
    if (!isAdminUser) {
      res.writeHead(403)
      return res.end()
    }
    return json({ ServerName: '测试片库', Version: '4.10.3.0', OperatingSystem: 'Windows' })
  }
  if (path === '/Items/Counts')
    return json({ MovieCount: 12, SeriesCount: 4, EpisodeCount: 48 })
  if (path === '/Libraries/AvailableOptions')
    return json({
      TypeOptions: [
        {
          Type: 'Movie',
          MetadataFetchers: [{ Name: 'TheMovieDb' }, { Name: 'The Open Movie Database' }],
          ImageFetchers: [{ Name: 'TheMovieDb' }],
        },
      ],
    })
  if (path === '/Library/VirtualFolders/Query' && req.method === 'GET') {
    if (!isAdminUser) {
      res.writeHead(403)
      return res.end()
    }
    return json({ Items: adminState.folders })
  }
  if (path === '/ScheduledTasks' && req.method === 'GET') {
    if (!isAdminUser) {
      res.writeHead(403)
      return res.end()
    }
    if (adminState.scanState === 'Running') {
      adminState.scanChecks++
      if (adminState.scanChecks >= 2) {
        adminState.scanState = 'Idle'
        adminState.scanProgress = 100
      } else {
        adminState.scanProgress = 55
      }
    }
    return json([
      {
        Id: 'task-scan',
        Name: '扫描媒体库',
        Key: 'RefreshLibrary',
        State: adminState.scanState,
        CurrentProgressPercentage: adminState.scanProgress,
        LastExecutionResult: { Status: 'Completed' },
      },
    ])
  }
  if (path === '/Library/Refresh' && req.method === 'POST') {
    if (!isAdminUser) {
      res.writeHead(403)
      return res.end()
    }
    adminState.scanState = 'Running'
    adminState.scanProgress = 25
    adminState.scanChecks = 0
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Environment/Drives' && req.method === 'GET') {
    if (!isAdminUser) {
      res.writeHead(403)
      return res.end()
    }
    return json([{ Name: 'D:\\', Path: 'D:\\', Type: 'Drive' }])
  }
  if (path === '/Environment/DirectoryContents' && req.method === 'GET') {
    if (!isAdminUser) {
      res.writeHead(403)
      return res.end()
    }
    return json([
      { Name: 'Movies4K', Path: 'D:\\Media\\Movies4K', Type: 'Directory' },
      { Name: 'Anime', Path: 'D:\\Media\\Anime', Type: 'Directory' },
    ])
  }
  if (path === '/Library/VirtualFolders' && req.method === 'POST') {
    if (!isAdminUser) {
      res.writeHead(403)
      return res.end()
    }
    const name = url.searchParams.get('name')
    const collectionType = url.searchParams.get('collectionType') || 'movies'
    const paths = (body?.LibraryOptions?.PathInfos ?? []).map((p) => p.Path)
    adminState.folders.push({
      Id: 'folder-' + (adminState.folders.length + 1),
      ItemId: 'lib-' + (adminState.folders.length + 1),
      Name: name,
      CollectionType: collectionType,
      Locations: paths,
      LibraryOptions: { EnableRealtimeMonitor: !!body?.LibraryOptions?.EnableRealtimeMonitor, EnableChapterImageExtraction: false, PathInfos: body?.LibraryOptions?.PathInfos ?? [], TypeOptions: [] },
    })
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Library/VirtualFolders/Delete' && req.method === 'POST') {
    const folder = adminState.folders.find(f => f.Id === url.searchParams.get('id'))
    if (!isAdminUser || !folder || folder.Name !== url.searchParams.get('name')) {
      res.writeHead(403)
      return res.end()
    }
    adminState.folders = adminState.folders.filter(f => f !== folder)
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Library/VirtualFolders/Name' && req.method === 'POST') {
    const f = adminState.folders.find((x) => x.Id === url.searchParams.get('Id'))
    if (f) f.Name = url.searchParams.get('newName')
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Library/VirtualFolders/Paths' && req.method === 'POST') {
    const f = adminState.folders.find((x) => x.Id === body?.Id)
    if (f && body?.PathInfo?.Path && !f.Locations.includes(body.PathInfo.Path)) {
      f.Locations.push(body.PathInfo.Path)
      f.LibraryOptions.PathInfos.push({ Path: body.PathInfo.Path })
    }
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Library/VirtualFolders/Paths/Delete' && req.method === 'POST') {
    const f = adminState.folders.find((x) => x.Id === url.searchParams.get('Id'))
    const targetPath = url.searchParams.get('path')
    if (f) {
      f.Locations = f.Locations.filter((p) => p !== targetPath)
      f.LibraryOptions.PathInfos = f.LibraryOptions.PathInfos.filter((p) => p.Path !== targetPath)
    }
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Library/VirtualFolders/LibraryOptions' && req.method === 'POST') {
    const f = adminState.folders.find((x) => x.ItemId === body?.Id)
    if (f && body?.LibraryOptions) f.LibraryOptions = body.LibraryOptions
    res.writeHead(204)
    return res.end()
  }
  if (/^\/Items\/[^/]+\/Refresh$/.test(path) && req.method === 'POST') {
    const itemId = path.split('/')[2]
    adminState.refreshes.push(itemId)
    if (itemId === '20' && adminState.refreshes.filter((id) => id === '20').length === 1) {
      res.writeHead(500)
      return res.end()
    }
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Users/u/Items/9') {
    if (url.searchParams.get('Fields') === 'ProviderIds') return json({ Id: '9', Name: movieItem.Name, ProviderIds: { Imdb: 'tt-test' } })
    return json(movieItem)
  }
  if (path === '/Items/9' && req.method === 'GET') return json({ Id: '9', Name: movieItem.Name, ProviderIds: { Imdb: 'tt-test' } })
  if (path === '/Items/9' && req.method === 'POST') {
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Items/RemoteSearch/Movie')
    return json([{ Name: '识别测试影片', ProductionYear: 2006, SearchProviderName: 'TheMovieDb', ProviderIds: { Imdb: 'tt-test' } }])
  if (path === '/Items/RemoteSearch/Apply/9') {
    if (body?.ProductionYear !== 2006 || body?.ProviderIds?.Imdb !== 'tt-test') {
      res.writeHead(400)
      return res.end()
    }
    await sleep(300)
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Items/9/RemoteImages' && req.method === 'GET') {
    const wide = url.searchParams.get('Type') === 'Backdrop'
    const file = wide ? 'scene' : 'poster'
    return json({ Images: [{
      Url: 'http://images.example/' + file + '.jpg',
      ThumbnailUrl: 'http://images.example/' + file + '-small.jpg',
      ProviderName: 'TheMovieDb', Width: wide ? 1920 : 1000, Height: wide ? 1080 : 1500,
    }] })
  }
  if (path === '/Items/9/RemoteImages/Download') {
    const wide = url.searchParams.get('Type') === 'Backdrop'
    if (req.method !== 'POST') {
      res.writeHead(404)
      return res.end()
    }
    if (wide && body?.ImageIndex !== 0) return fail('background index')
    if (url.searchParams.get('ImageUrl') !== 'http://images.example/' + (wide ? 'scene' : 'poster') + '.jpg')
      return fail('original image')
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Items/9/ExternalId/Imdb' && req.method === 'DELETE') {
    res.writeHead(204)
    return res.end()
  }
  if (path === '/Users/u/Items/20') return json(seriesItem)
  if (path === '/Users/u/Items/21') return json(episodeItem)
  if (path === '/Users/u/Items/22') return json(episode2)
  if (path === '/Users/u/Items/23') return json(episode3)
  if (path.startsWith('/Items/') && path.includes('/Images/')) {
    const imageId = path.split('/')[2]
    if (imageId === '881' || path === '/Items/102/Images/Primary') {
      res.writeHead(404)
      return res.end()
    }
    if (req.method === 'POST') {
      res.writeHead(204)
      return res.end()
    }
    res.writeHead(200, { 'Content-Type': 'image/jpeg' })
    return res.end(imageId === '882' ? image : stills[0])
  }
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
      Items: [
        { Id: 's1', Name: '第 1 季', IndexNumber: 1, UserData: { UnplayedItemCount: 2 } },
        { Id: 's2', Name: '第 2 季', IndexNumber: 2, UserData: { UnplayedItemCount: 1 } },
      ],
    })
  if (path === '/Shows/20/Episodes')
    return json({
      Items:
        url.searchParams.get('SeasonId') === 's2'
          ? [episode3]
          : url.searchParams.has('SeasonId')
            ? [episodeItem, episode2]
            : [episode3, episode2, episodeItem],
    })
  if (path === '/Shows/NextUp') return json({ Items: [episodeItem] })
  if (path.startsWith('/Users/u/PlayedItems/')) {
    const targetId = path.split('/').pop()
    const isPlayed = req.method === 'POST'
    playedOps.push({ method: req.method, id: targetId })
    if (targetId === '9') movieItem.UserData.Played = isPlayed
    if (targetId === '21') episodeItem.UserData.Played = isPlayed
    if (targetId === '20') seriesItem.UserData.Played = isPlayed
    return json({})
  }
  if (path.startsWith('/Items/') && path.includes('/Images/')) {
    res.writeHead(200, { 'content-type': 'image/jpeg' })
    const id = Number(path.split('/')[2])
    return res.end(id === 20 ? image : stills[id === 9 ? 1 : id % 10])
  }
  if (/^\/Items\/2[123]\/PlaybackInfo$/.test(path)) {
    if (path === '/Items/22/PlaybackInfo') {
      secondRequests++
      if (slowSwitch) await sleep(800)
    }
    if (path === '/Items/23/PlaybackInfo' && ++thirdRequests === 1) {
      res.writeHead(503)
      return res.end()
    }
    return json({
      PlaySessionId: 'series',
      MediaSources: ['one', 'two'].map((Id) => ({
        Id,
        Container: Id === 'one' ? 'mkv' : 'mp4',
        MediaStreams: [{ Type: 'Subtitle', IsExternal: true, Index: 1, Language: 'chi', Codec: 'ass' }],
      })),
    })
  }
  if (path === '/Items/9/PlaybackInfo')
    return json({
      PlaySessionId: 'play',
      MediaSources: [movieItem.MediaSources[0]],
    })
  if (path.startsWith('/Sessions/Playing')) {
    if (body.ItemId === '21' && body.EventName === 'start' && refusedReports === 0) {
      refusedReports++
      res.writeHead(503)
      return res.end()
    }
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
  const choose = async (name, option) => {
    await button(name).click()
    await page.locator('.choice-menu:popover-open').getByText(option, { exact: true }).click()
  }
  await button('登录').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.cache/login.png' })
  await button('设置').click()
  await page.locator('.pref-content:not([disabled])').waitFor()
  assert.equal(await button('元数据刮削').count(), 0)
  await page.getByText('90%').first().waitFor()
  await page.screenshot({ path: '.cache/settings-appearance.png', scale: 'css' })
  await button('视频与性能').click()
  await page.screenshot({ path: '.cache/settings-perf.png', scale: 'css' })
  await choose('硬件解码', '关闭 · 软件解码')
  await button('关于与更新').click()
  await page.locator('.update-version-badge').filter({ hasText: 'v0.2.0' }).waitFor()
  await button('检查更新').waitFor()
  await button('播放与操作').click()
  await choose('默认倍速', '4×')
  await choose('长按临时倍速', '2.5×')
  await button('字幕').click()
  await page.screenshot({ path: '.cache/settings.png', scale: 'css' })
  // Selection is saved in place. The dialog closes only on explicit dismissal.
  assert.equal(await page.locator('.pref-dialog[open]').count(), 1)
  assert.equal(await button('保存').count(), 0)
  await button('关闭设置').click()
  await page.locator('.pref-dialog').waitFor({ state: 'detached' })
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
  assert.deepEqual(Object.keys(account.servers[0]).sort(), ['host', 'id', 'name', 'username'])
  const file = await app.evaluate(({ app }) => app.getPath('userData'))
  const saved = readFileSync(file + '/servers.bin')
  for (const value of ['fixture-token', 'fixture-password']) assert(!saved.includes(value))
  await app.close()
  await launch()
  assert.deepEqual(await page.evaluate(() => window.desktop.session()), account)
  const savedPlaybackPrefs = await page.evaluate(() => window.desktop.preferences())
  assert.equal(savedPlaybackPrefs.hwdec, 'no')
  assert.equal(savedPlaybackPrefs.speed, 4)
  assert.equal(savedPlaybackPrefs.holdSpeed, 2.5)
  await button('设置').click()
  await button('恢复默认设置').click()
  await button('片头与片尾').click()
  await page.screenshot({ path: '.cache/skip-settings.png', scale: 'css' })
  await button('网络与缓存').click()
  await button('检测连接').click()
  await page.getByText('Emby 连接正常').waitFor()
  await button('清理缓存').click()
  await page.getByText('缓存已清理').waitFor()
  // Selection is saved in place. The dialog closes only on explicit dismissal.
  assert.equal(await page.locator('.pref-dialog[open]').count(), 1)
  assert.equal(await button('保存').count(), 0)
  await button('关闭设置').click()
  await page.locator('.pref-dialog').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(async () => (await window.desktop.preferences()).hwdec), 'auto-safe')
  assert(existsSync(file + '/mpv-shaders'), 'Expected D-drive mpv shader cache directory')
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await page.getByText('网络已断开').waitFor()
  unreachable = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.getByText('无法连接 Emby 服务器').waitFor()
  unreachable = false
  await button('重新检测').click()
  await page.getByText('连接已恢复').waitFor()
  await page.locator('.network-notice').waitFor({ state: 'detached' })
  console.log('PASS: settings, persistence, cache clearing, offline, Emby failure and reconnection')
  await page.locator('.card img').first().waitFor()
  await page.locator('.scene').waitFor()
  await sleep(650)
  const cover = page.locator('.rail').first().locator('.frame').first()
  const ratio = async (node) => node.evaluate(el => el.clientWidth / el.clientHeight)
  assert(Math.abs(await ratio(cover) - 2/3) < 0.02)
  assert(requests.includes('/Items/9/Images/Primary'))
  await page.locator('.rail').first().locator('.frame').nth(1).locator('img').waitFor()
  assert(requests.includes('/Items/102/Images/Primary') && requests.includes('/Items/102/Images/Backdrop'))
  await cover.hover()
  const cardTools = page.locator('.rail .card').first().locator('.detail-tool-trigger')
  await cardTools.click()
  await page.getByRole('menu', { name: '影片管理' }).waitFor()
  await sleep(240)
  await page.screenshot({ path: '.cache/card-management.png', scale: 'css' })
  assert.equal(await cardTools.evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)')
  await page.getByRole('menuitem', { name: '编辑元数据' }).click()
  await input('原始片名').waitFor()
  assert.equal(await input('片名').inputValue(), '测试影片')
  assert.equal(await page.locator('.detail-hero').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('.metadata-dialog').waitFor({ state: 'detached' })
  await choose('片架封面', '横版剧照')
  assert(Math.abs(await ratio(cover) - 16/9) < 0.02)
  assert.equal(await page.evaluate(() => localStorage.getItem('home-artwork')), 'backdrop')
  await choose('片架封面', '竖版海报')
  assert(Math.abs(await ratio(cover) - 2/3) < 0.02)
  console.log('PASS: poster shelves, missing poster fallback and landscape switch')
  const featureTitle = page.locator('.feature h1.feature-title-link')
  await featureTitle.waitFor()
  assert.equal(await featureTitle.evaluate((element) => getComputedStyle(element).cursor), 'pointer')
  await featureTitle.click()
  await page.locator('.detail-hero h1').waitFor()
  await button('返回').click()
  await page.locator('.feature h1.feature-title-link').waitFor()
  await page.screenshot({ path: '.cache/catalog.png', scale: 'css' })
  const layoutMenu = page.getByRole('menu', { name: '首页布局' })
  const layoutItem = (name) => layoutMenu.getByRole('menuitemradio', { name })
  await button('首页布局').click()
  await layoutItem('沉浸大图').waitFor()
  await sleep(200)
  await page.screenshot({ path: '.cache/layout-menu.png', scale: 'css' })
  await layoutItem('图文并排').click()
  await layoutMenu.waitFor({ state: 'hidden' })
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
  await button('剧集').click()
  const wallCover = page.locator('.wall-rows .frame').first()
  assert(Math.abs(await ratio(wallCover) - 2/3) < 0.02)
  await button('电影').click()
  assert(Math.abs(await ratio(wallCover) - 2/3) < 0.02)
  await choose('片架封面', '横版剧照')
  assert(Math.abs(await ratio(wallCover) - 16/9) < 0.02)
  await choose('片架封面', '竖版海报')
  assert(Math.abs(await ratio(wallCover) - 2/3) < 0.02)
  await page.locator('.wall-scroll .card img').first().waitFor()
  await page.locator('.wall-scroll').evaluate((e) => {
    e.scrollTop = e.scrollHeight
  })
  await page.locator('.wall-rows .card-main[aria-label="影片 2048"]').waitFor()
  assert((await page.locator('.wall-rows .card').count()) < 80)
  assert(queries.some((q) => Number(q.StartIndex) > 2000))
  await button('当前服务器').click()
  await page.getByRole('menu', { name: '当前服务器' }).waitFor()
  await page.keyboard.press('Escape')
  await choose('年份', '2025')
  await choose('观看状态', '未看')
  await choose('类型', '电影')
  await choose('排序', '评分')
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
  await button('首页布局').click()
  await layoutItem('图文并排').waitFor()
  assert.equal(await layoutItem('图文并排').getAttribute('aria-checked'), 'true')
  await sleep(200)
  await page.screenshot({ path: '.cache/layout-menu-narrow.png', scale: 'css' })
  await page.keyboard.press('Escape')
  await layoutMenu.waitFor({ state: 'hidden' })
  await button('首页布局').click()
  await input('搜索').click()
  await layoutMenu.waitFor({ state: 'hidden' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1240, 800))
  await button('首页布局').press('ArrowDown')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-checked') === 'true')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await layoutMenu.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => localStorage.getItem('home-layout')), 'wide')
  console.log('PASS: layout picker, mouse selection, dismissal and keyboard navigation')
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
  await page.getByRole('region', { name: '媒体信息' }).getByText(seriesItem.Path, { exact: true }).waitFor()
  await page.screenshot({ path: '.cache/series-detail.png', scale: 'css' })
  await page.screenshot({ path: '.cache/series.png' })
  await page.locator('.detail-watch-trigger').click()
  const watchMenu = page.getByRole('menu', { name: '标记观看状态' })
  await watchMenu.waitFor()
  await watchMenu.getByRole('menuitem', { name: /当前集/ }).waitFor()
  await watchMenu.getByRole('menuitem', { name: /第 1 季/ }).waitFor()
  await watchMenu.getByRole('menuitem', { name: /整部剧集/ }).waitFor()
  await sleep(240)
  await page.screenshot({ path: '.cache/series-watch-menu.png', scale: 'css' })
  await watchMenu.getByRole('menuitem', { name: /第 1 季/ }).click()
  await watchMenu.waitFor({ state: 'hidden' })
  assert.deepEqual(playedOps.at(-1), { method: 'POST', id: 's1' })
  const seasonMenu = page.getByRole('menu', { name: '选择季' })
  const heroTitle = page.locator('.detail-hero h1')
  await button('选择季').click()
  await seasonMenu.waitFor()
  await sleep(200)
  await page.screenshot({ path: '.cache/season-menu.png', scale: 'css' })
  await page.keyboard.press('Escape')
  await seasonMenu.waitFor({ state: 'hidden' })
  await page.getByText('第 2 集 · 远岸', { exact: true }).click()
  await heroTitle.filter({ hasText: '远岸' }).waitFor()
  await page.getByText('/series/S01E02.mkv', { exact: true }).waitFor()
  assert.equal(await page.locator('.media-details time').count(), 0)
  await page.locator('.detail-overview').filter({ hasText: '来自远岸的信号' }).waitFor()
  await page.waitForFunction(() => document.querySelector('.detail-scene img')?.complete)
  await page.mouse.move(20, 200)
  await sleep(300)
  await page.screenshot({ path: '.cache/episode-detail.png', scale: 'css' })
  await page
    .locator('.ep-frame')
    .first()
    .click({ position: { x: 8, y: 30 } })
  await heroTitle.filter({ hasText: '晨昏线' }).waitFor()
  assert.equal(await page.locator('.media-path').count(), 0)
  assert.equal(await page.locator('.transport').count(), 0)
  await button('返回剧集').click()
  await heroTitle.filter({ hasText: '苍穹观测窗' }).waitFor()
  await button('选择季').click()
  await seasonMenu.getByRole('menuitemradio', { name: /第 2 季/ }).click()
  await page.getByText('第 1 集 · 新航线').waitFor()
  await page.locator('.ep-overview').first().click()
  await heroTitle.filter({ hasText: '新航线' }).waitFor()
  await page.keyboard.press('Escape')
  await heroTitle.filter({ hasText: '苍穹观测窗' }).waitFor()
  console.log('PASS: seasons, episode title, cover, description and return to series')
  await button('返回').click()

  // Open Movie Detail view + verify Watched/Unwatched toggle (POST & DELETE)
  await page.locator('.card').filter({ hasText: '测试影片' }).first().locator('.card-main').click()
  await page.getByText('标为已看').waitFor()
  const info = page.getByRole('region', { name: '媒体信息' })
  await info.getByText(movieItem.MediaSources[0].Path, { exact: true }).waitFor()
  assert.match(await info.locator('time').innerText(), /^添加于 2026\/12\/2\d \d\d:\d\d$/)
  await button('选择视频版本').click()
  await page.getByRole('menuitemradio', { name: /版本 2/ }).click()
  await info.getByText('/movies/测试影片/Film.2026.2160p.mkv').waitFor()
  await info.getByText('18 GB', { exact: true }).waitFor()
  assert.equal(await button('选择音频').count(), 0)
  await button('选择视频版本').click()
  await page.getByRole('menuitemradio', { name: /版本 1/ }).click()
  await info.getByText('MP4', { exact: true }).waitFor()
  await info.screenshot({ path: '.cache/media-info.png', scale: 'css' })
  console.log('PASS: media path, local added time, episode and version selection')
  const backBox = await page.locator('.detail-back').boundingBox()
  const toolLocator = page.locator('.detail-shell > .metadata-tools .detail-tool-trigger')
  assert.equal(await toolLocator.count(), 1)
  const toolBox = await toolLocator.boundingBox()
  assert(
    backBox && toolBox && Math.abs(toolBox.y - backBox.y) <= 4 && toolBox.x > backBox.x + 400,
    `Expected detail ... button in top-right corner: back=${JSON.stringify(backBox)} tool=${JSON.stringify(toolBox)}`,
  )
  await page.screenshot({ path: '.cache/detail-top.png', scale: 'css' })
  await button('影片管理').click()
  await page.getByRole('menu', { name: '影片管理' }).waitFor()
  await page.getByRole('menuitem', { name: '编辑元数据' }).click()
  await input('原始片名').waitFor()
  await input('片名').fill('本地编辑后的片名')
  await page.getByRole('dialog', { name: '编辑元数据' }).getByRole('button', { name: '保存' }).click()
  await page.getByRole('dialog', { name: '编辑元数据' }).waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelector('.detail-hero h1')?.textContent === '测试影片')
  await button('影片管理').click()
  await page.getByRole('menuitem', { name: '识别影片' }).click()
  await input('片名').fill('识别测试影片')
  await button('搜索匹配').click()
  await page.getByText('TheMovieDb', { exact: false }).waitFor()
  await page.getByRole('button', { name: /识别测试影片/ }).click()
  await page.getByText(/正在应用识别结果/).waitFor()
  await page.locator('.metadata-dialog').waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelector('.detail-hero h1')?.textContent === '测试影片')
  await button('影片管理').click()
  await page.getByRole('menuitem', { name: '编辑海报图像' }).click()
  await page.getByRole('dialog', { name: '编辑海报图像' }).waitFor()
  await app.evaluate(({ session }, port) => session.defaultSession.setProxy({
    mode: 'fixed_servers', proxyRules: '127.0.0.1:' + port,
  }), server.address().port)
  await page.evaluate(() => document.addEventListener('securitypolicyviolation', e => {
    document.body.dataset.blocked = e.effectiveDirective
  }))
  await page.getByRole('dialog', { name: '编辑海报图像' }).getByRole('button', { name: '搜索在线图片' }).click()
  await page.getByRole('dialog', { name: '编辑海报图像' }).getByRole('button', { name: /TheMovieDb/ }).waitFor()
  await page.waitForFunction(() => document.body.dataset.blocked || document.querySelector('.remote-image-grid img')?.naturalWidth > 0)
  assert.equal(await page.locator('body').getAttribute('data-blocked'), null)
  assert(requests.includes('/poster-small.jpg'))
  assert((await page.locator('.remote-image-grid img').first().evaluate((image) => image.naturalWidth)) > 0)
  await page.getByRole('dialog', { name: '编辑海报图像' }).getByRole('button', { name: /TheMovieDb/ }).click()
  await page.getByRole('dialog', { name: '编辑海报图像' }).waitFor({ state: 'detached' })
  assert(requests.includes('/Items/9/RemoteImages'))
  await button('影片管理').click()
  await page.getByRole('menuitem', { name: '编辑背景图像' }).click()
  await button('搜索在线图片').click()
  await page.waitForFunction(() => document.querySelector('.remote-image-preview img')?.naturalWidth > 0)
  assert(Math.abs(await ratio(page.locator('.remote-image-preview')) - 16/9) < 0.03)
  await page.screenshot({ path: '.cache/backdrop-picker.png', scale: 'css' })
  await page.getByRole('button', { name: /应用图片 TheMovieDb/ }).click()
  await page.getByRole('dialog', { name: '编辑背景图像' }).waitFor({ state: 'detached' })
  assert.equal(requests.filter(p => p === '/Items/9/RemoteImages/Download').length, 2)
  console.log('PASS: applied online poster and background via POST')
  await button('影片管理').click()
  await page.getByRole('menuitem', { name: '移除识别' }).click()
  await page.getByRole('dialog', { name: '移除识别' }).getByRole('button', { name: '取消' }).click()
  await page.waitForFunction(() => document.querySelector('.cast-photo img')?.naturalWidth > 0)
  assert(requests.includes('/Items/882/Images/Primary'))
  assert(requests.includes('/Items/881/Images/Primary'))
  assert.deepEqual(await page.locator('.cast-photo').allTextContents(), ['', '周', '陈'])
  assert.equal(await page.locator('.network-notice').count(), 0)
  console.log('PASS: cast image, missing photo and missing person ID')
  await page.screenshot({ path: '.cache/detail.png' })
  await button('标为已看').click()
  await button('已看过').waitFor()
  await button('已看过').click()
  await button('标为已看').waitFor()
  assert.deepEqual(playedOps.slice(-2), [
    { method: 'POST', id: '9' },
    { method: 'DELETE', id: '9' },
  ])

  await button('选择音频').click()
  await page.getByRole('menuitemradio', { name: /日语 AAC/ }).click()
  await button('选择字幕').click()
  await sleep(240)
  await page.screenshot({ path: '.cache/stream-picker.png', scale: 'css' })
  await page.getByRole('menuitemradio', { name: /简体中文 ASS/ }).click()
  // Play from detail page -> embedded PlayerWindow + glass HUD
  const resumeButton = page.locator('.detail-play')
  assert.equal(await resumeButton.locator('.resume-stamp').innerText(), '已播 00:03')
  await resumeButton.click()
  const currentHud = () => app.windows().find(w => !w.isClosed() && w.url().includes('mode=player'))
  const waitHud = async (state = 'playing') => {
    for (let i = 0; i < 200 && !currentHud(); i++) await sleep(50)
    const target = currentHud()
    assert(target, 'Expected transparent Player HUD window')
    await target.locator('.hud-root[data-state=' + state + ']').waitFor({ timeout: 20000 })
    return target
  }
  const revealControls = async (target) => {
    await target.mouse.move(330, 220)
    await target.mouse.move(365, 235)
    await target.locator('.hud-root[data-controls="visible"] .hud-dock').waitFor({ timeout: 2000 })
  }
  const waitClosed = async () => {
    for (let i = 0; i < 100 && currentHud(); i++) await sleep(50)
    assert(!currentHud(), 'Expected player to close')
  }
  const hudPage = await waitHud('loading')
  const hudButton = name => hudPage.getByRole('button', { name, exact: true })
  assert.equal(await page.locator('.transport').count(), 0)
  const mask = hudPage.locator('.hud-root')
  await hudPage.locator('[data-wait="loading"] [role=progressbar]').waitFor({ timeout: 4000 })
  assert.equal(await mask.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(0, 0, 0)')
  assert(await hudPage.locator('.hud-dock').isHidden())
  await hudPage.screenshot({ path: '.cache/black-loading.png', scale: 'css' })
  holdStartup = false
  startup.resolve()
  await waitHud()
  await hudPage.locator('.hud-root:not(.hud-black)[data-state=playing]').waitFor({ timeout: 5000 })
  assert.equal(await mask.getAttribute('data-controls'), 'hidden', 'Resume must not show the transport bar')
  if (starve) {
    const waiting = hudPage.locator('[data-wait="buffering"] [role=progressbar]')
    await waiting.waitFor({ timeout: 10000 })
    await hudPage.screenshot({ path: '.cache/stalled.png', scale: 'css' })
    await page.evaluate(() => window.desktop.control({ action: 'seek', time: 16 }))
    await sleep(350)
    assert(
      await hudPage.getByRole('progressbar').isVisible(),
      'Waiting for remote seek without feedback',
    )
    assert.equal(await hudPage.locator('.hud-seek').inputValue(), '16')
    starve = false
    refill.resolve()
    await hudPage.getByRole('progressbar').waitFor({ state: 'detached', timeout: 6000 })
    await hudPage.waitForFunction(() => Number(document.querySelector('.hud-seek')?.value) >= 15.9)
    console.log('PASS: cache starvation, seeking while stalled and refill')
  }
  console.log('PASS: opaque startup and progress bar until playback restart')
  await revealControls(hudPage)
  await hudPage.locator('.hud-title').getByText(/外挂字幕/).waitFor()
  await button('回到播放器').waitFor()
  assert.equal(await page.getByLabel('进度', { exact: true }).count(), 0)
  assert.equal(await hudPage.locator('.lights button').count(), 3)
  await hudButton('播放信息').click()
  const stats = hudPage.locator('.hud-stats')
  await stats.getByText(/^(软解|.+\s(零拷贝|回拷))$/).waitFor()
  await stats.getByText('视频码率').locator('..').getByText(/Mbps/).waitFor({ timeout: 3000 })
  await stats.getByText('实际码率').waitFor()
  if (!hdr)
    await stats.getByText('实际码率').locator('..').getByText(/[1-9].* Mbps/).waitFor({ timeout: 4000 })
  await hudPage.screenshot({ path: '.cache/player-info.png', scale: 'css' })
  await hudButton('播放信息').click()
  await hudPage.mouse.move(380, 210)
  const audioMenu = hudPage.getByRole('button', { name: '音轨', exact: true })
  const subMenu = hudPage.getByRole('button', { name: '字幕', exact: true })
  await audioMenu.click()
  await hudPage
    .locator('[role=menuitem].selected')
    .filter({ hasText: /jpn/i })
    .waitFor({ timeout: 3000 })
  await subMenu.click()
  await hudPage
    .locator('[role=menuitem].selected')
    .filter({ hasText: /简体中文 ASS/ })
    .waitFor({ timeout: 3000 })
  await subMenu.click()
  console.log('PASS: detail selections landed on second audio and external ASS in mpv')
  await sleep(1200)

  // Inspect Player HUD window & verify NO api_key leak
  await hudPage.locator('[data-state="playing"]').waitFor()
  const hudText = await hudPage.locator('body').innerText()
  assert(!hudText.includes('api_key'), 'api_key leaked in player HUD')
  assert(!hudText.includes('fixture-token'), 'token leaked in player HUD')
  assert(hudText.includes('测试影片'), 'title missing in player HUD')
  await hudPage.screenshot({ path: '.cache/player-hud.png' })

  // Capture real composited desktop pixels (mpv --wid video + transparent glass HUD) and assert non-black video!
  await hudPage.mouse.move(400, 240)
  await hudPage.locator('.hud-dock').waitFor({ state: 'hidden', timeout: 8000 })
  assert.equal(await hudPage.locator('.hud-dock').evaluate(el => getComputedStyle(el).opacity), '0')
  await hudPage.mouse.move(440, 240)
  await hudPage.locator('.hud-dock').waitFor({ state: 'visible', timeout: 1500 })
  assert(await hudPage.locator('.hud-top').isVisible())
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
  if (process.env.TEST_VIDEO_FRAME === '1') {
    // A locked workstation can deny BitBlt. Test only this launch's synthetic mpv video frame.
    const pid = await app.evaluate(() => process.pid)
    const pipeName = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$mpv=Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | Where-Object Name -eq 'mpv.exe'; if(!$mpv){throw 'No mpv child'}; if($mpv.CommandLine -match 'adolescence-[a-f0-9-]{36}'){ $Matches[0] }else{throw 'No playback pipe'}`,
      ],
      { encoding: 'utf8' },
    ).trim()
    assert.match(pipeName, /^adolescence-[a-f0-9-]{36}$/)
    const client = createConnection('\\\\.\\pipe\\' + pipeName)
    const path = resolve('.cache/test-' + runId, 'frame.png')
    try {
      await once(client, 'connect')
      const lines = createInterface({ input: client })
      client.setTimeout(10000, () => client.destroy())
      client.write(
        JSON.stringify({ command: ['screenshot-to-file', path, 'video'], request_id: 42 }) + '\n',
      )
      for await (const line of lines) {
        const response = JSON.parse(line)
        if (response.request_id !== 42) continue
        assert.equal(response.error, 'success')
        break
      }
      assert(existsSync(path))
      const frame = await app.evaluate(({ nativeImage }, file) => {
        const frame = nativeImage.createFromPath(file)
        const pixels = frame.resize({ width: 32, height: 16 }).toBitmap()
        return { ...frame.getSize(), visible: pixels.some((v, i) => i % 4 !== 3 && v > 40) }
      }, path)
      assert.equal(frame.width, hdr ? 3840 : 480)
      assert(frame.visible)
      console.log('Decoded frame (desktop composition untested)', frame)
    } finally {
      client.destroy()
    }
  } else {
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
  [DllImport("gdi32.dll", SetLastError=true)] public static extern bool BitBlt(IntPtr dst, int x, int y, int w, int h, IntPtr src, int sx, int sy, int rop);
}
"@
$w = ${hostRect.w}; $h = ${hostRect.h}
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdcDst = $g.GetHdc()
$hdcSrc = [WinCap]::GetDC([IntPtr]::Zero)
$captured = [WinCap]::BitBlt($hdcDst, 0, 0, $w, $h, $hdcSrc, ${hostRect.x}, ${hostRect.y}, 0x40CC0020)
if (-not $captured) { throw "Desktop capture unavailable ($([System.Runtime.InteropServices.Marshal]::GetLastWin32Error()))" }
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
  }
  // Verify fullscreen toggle ON and OFF restores bounds cleanly on transparent host
  await revealControls(hudPage)
  const windowedDockWidth = (await hudPage.locator('.hud-dock').boundingBox())?.width ?? 0
  await hudPage.evaluate(() => window.desktop.playerWindow({ action: 'fullscreen' }))
  await sleep(400)
  const fsState = await app.evaluate(({ BrowserWindow }) => {
    const host = BrowserWindow.getAllWindows().find((w) => w.getURL().startsWith('data:text/html'))
    return host ? host.getContentBounds() : null
  })
  assert(fsState && fsState.width >= hostRect.bounds.width, 'Fullscreen did not expand host')
  await revealControls(hudPage)
  const fsDockWidth = (await hudPage.locator('.hud-dock').boundingBox())?.width ?? 0
  assert(
    fsDockWidth > windowedDockWidth + 200,
    `Fullscreen dock did not widen: ${fsDockWidth} vs ${windowedDockWidth}`,
  )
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
  await revealControls(hudPage)
  const restoredDockWidth = (await hudPage.locator('.hud-dock').boundingBox())?.width ?? 0
  assert(
    restoredDockWidth <= windowedDockWidth + 5,
    `Fullscreen exit did not restore dock width: ${restoredDockWidth} vs ${windowedDockWidth}`,
  )

  await revealControls(hudPage)
  await hudButton('暂停').click()
  await hudButton('继续').waitFor()
  const checkPreview = async (hud, fraction) => {
    const range = hud.locator('.hud-seek')
    const rect = await range.boundingBox()
    const seekCount = events.filter((e) => e.EventName === 'seek').length
    await hud.mouse.move(rect.x + 5.5 + (rect.width - 11) * fraction, rect.y + rect.height / 2)
    await hud.locator('.seek-caption time').waitFor({ timeout: 2000 })
    await hud.waitForFunction(() => document.querySelector('.seek-frame img')?.naturalWidth > 0,
      undefined, { timeout: 8500 })
    assert.equal(events.filter((e) => e.EventName === 'seek').length, seekCount)
  }
  // Use the real HUD + mpv property observer; keep playback paused while picking speeds.
  const speedButton = hudButton('播放速度')
  for (const rate of [4, 1]) {
    await speedButton.click()
    await hudPage.getByRole('menuitem', { name: rate + '×', exact: true }).click()
    await hudPage.waitForFunction(rate => document.querySelector('.hud-speed')?.textContent === rate + '×', rate)
  }
  for (const [key, speed] of [['c', '1.25×'], ['x', '1×'], ['x', '0.75×'], ['z', '1×']]) {
    await hudPage.keyboard.press(key)
    await hudPage.waitForFunction(speed => document.querySelector('.hud-speed')?.textContent === speed, speed)
  }
  await hudPage.keyboard.press('e')
  await hudPage.locator('.hud-toast').filter({ hasText: '亮度 1' }).waitFor()
  await hudPage.keyboard.press('q')
  await hudPage.locator('.hud-toast').filter({ hasText: '画面调色已还原' }).waitFor()
  const shots = resolve(file, 'screenshots')
  for (const [key, result] of [['Control+e', '已保存原画截图'], ['Control+Alt+e', '已保存含字幕截图']]) {
    const before = new Set(readdirSync(shots))
    await hudPage.keyboard.press(key)
    await hudPage.locator('.hud-toast').filter({ hasText: result }).waitFor()
    const saved = readdirSync(shots).filter(name => !before.has(name) && name.endsWith('.png'))
    assert.equal(saved.length, 1)
    assert.equal(readFileSync(resolve(shots, saved[0])).subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  }
  await hudPage.keyboard.press('.')
  const nextFrameToast = hudPage.locator('.hud-toast').filter({ hasText: '下一帧' })
  await nextFrameToast.waitFor()
  // An unrelated playback broadcast carries a fresh IPC clone of the SAME toast.
  await hudPage.evaluate(() => window.desktop.control({ action: 'rotate', angle: 0 }))
  await nextFrameToast.waitFor({ state: 'detached', timeout: 4000 })
  assert.equal(await mask.getAttribute('data-state'), 'paused')
  console.log('PASS: high playback speed via HUD, and frame-step toast expires while paused')
  const beforePreview = await hudPage.locator('.hud-seek').inputValue()
  await checkPreview(hudPage, 0.35)
  assert.equal(await hudPage.locator('.hud-seek').inputValue(), beforePreview)
  assert.equal(await hudPage.locator('.seek-caption time').innerText(), '00:11')
  await hudButton('显示总时长').click()
  assert.equal(await hudButton('显示剩余时间').innerText(), '00:32')
  assert.equal(await hudPage.locator('.seek-preview').count(), 0)
  // Verify Phase 5 right-click glass context menu + tools/bookmark popover
  await hudPage.mouse.click(400, 260, { button: 'right' })
  await hudPage.locator('.hud-context').waitFor()
  assert.equal(await hudPage.locator('.hud-root').getAttribute('data-source-kind'), 'emby')
  await hudPage.getByRole('menuitem', { name: '打开', exact: true }).hover()
  await hudPage.getByRole('menu', { name: '打开', exact: true }).waitFor()
  assert.equal(await hudPage.locator('[data-entry="open-file"], [data-entry="open-folder"]').count(), 0)
  assert.deepEqual(await hudPage.evaluate(() => window.desktop.playerMenuFolders()), [])
  assert(await hudPage.evaluate(async () => {
    try { await window.desktop.playerMenuAction({ action: 'openFile' }); return false }
    catch { return true }
  }), 'Emby HUD must also reject local open IPC')
  await hudPage.keyboard.press('Escape')
  await sleep(250)
  await hudPage.getByRole('menuitem', { name: '视频', exact: true }).hover()
  await hudPage.getByRole('menu', { name: '视频', exact: true }).waitFor()
  await hudPage.screenshot({ path: '.cache/player-context.png', scale: 'css' })
  await hudPage.locator('.hud-context [data-entry="hdr-tone-mapping"]').click()
  await hudPage.locator('.pref-dialog[open] [data-settings-section="hdr"] :focus').waitFor()
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((w) => w.getURL().startsWith('data:text/html'))?.isVisible(),
    ),
    true,
    'player host must stay visible when opening settings from context menu',
  )
  await hudPage.getByRole('button', { name: '关闭设置' }).click()
  await hudPage.locator('.pref-dialog').waitFor({ state: 'detached' })
  await hudPage.mouse.click(400, 260, { button: 'right' })
  await hudPage.getByRole('menuitem', { name: '视频', exact: true }).hover()
  await hudPage.getByRole('menu', { name: '视频', exact: true }).waitFor()
  await hudPage.keyboard.press('Escape')  // close child, not the fullscreen player
  await hudPage.getByRole('menuitem', { name: '选项 / 设置…', exact: true }).click()
  await hudPage.locator('.pref-dialog[open]').waitFor()
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((w) => w.getURL().startsWith('data:text/html'))?.isVisible(),
    ),
    true,
    'player host must stay visible when opening settings modal',
  )
  await hudPage.getByRole('button', { name: '关闭设置' }).click()
  await hudPage.locator('.pref-dialog').waitFor({ state: 'detached' })
  await hudPage.locator('.hud-context').waitFor({ state: 'detached' })
  await hudButton('画面与工具').click()
  await hudPage.locator('.hud-tools-menu').waitFor()
  await hudPage.locator('.hud-tools-tabs').getByRole('tab', { name: '轨道' }).click()
  await hudButton('副字幕轨道').click()
  await hudPage.getByRole('menu', { name: '副字幕轨道' }).waitFor()
  await sleep(240)
  await hudPage.screenshot({ path: '.cache/secondary-menu.png', scale: 'css' })
  await hudPage.keyboard.press('Escape')
  await hudPage.locator('.hud-tools-tabs').getByRole('tab', { name: '工具' }).click()
  const noteField = hudPage.locator('.hud-tools-menu input')
  await noteField.fill('')
  await noteField.pressSequentially('wexczq')
  assert.equal(await noteField.inputValue(), 'wexczq')
  assert.equal(await speedButton.innerText(), '1×')
  await noteField.fill('精彩片段')
  await hudPage.locator('.hud-tools-menu').getByRole('button', { name: '添加书签' }).click()
  await hudPage.locator('.hud-tools-menu').getByText('精彩片段').waitFor()
  await hudButton('画面与工具').click()
  console.log('PASS: remote frame fallback, no seek on hover, total duration, context menu, bookmarks')
  const playerBounds = () => app.evaluate(({ BrowserWindow }) => {
    const wins = BrowserWindow.getAllWindows()
    const host = wins.find(w => w.getURL().startsWith('data:text/html'))
    const overlay = wins.find(w => w.getURL().includes('mode=player'))
    return { host: host.getContentBounds(), overlay: overlay.getBounds(), pinned: host.isAlwaysOnTop() }
  })
  const initialBounds = await playerBounds()
  await hudPage.mouse.move(320, 215)
  await hudPage.mouse.down()
  await hudPage.mouse.move(360, 240, { steps: 8 })
  await hudPage.mouse.up()
  await sleep(250)
  const moved = await playerBounds()
  assert(moved.host.x !== initialBounds.host.x && moved.host.y !== initialBounds.host.y)
  // Windows rounds the host and its overlay separately at fractional display scales (e.g. 150% DPI).
  for (const key of ['x', 'y', 'width', 'height'])
    assert(Math.abs(moved.host[key] - moved.overlay[key]) <= 1, JSON.stringify(moved))
  for (const key of ['width', 'height'])
    assert(Math.abs(initialBounds.host[key] - moved.host[key]) <= 2, JSON.stringify({ initialBounds, moved }))
  assert.equal(await mask.getAttribute('data-state'), 'paused')
  await hudButton('小窗播放').click()
  await hudButton('退出小窗').waitFor()
  const miniBefore = await playerBounds()
  assert(miniBefore.pinned)
  const grip = hudPage.locator('[data-resize-edge="nw"]')
  const corner = await grip.boundingBox()
  await hudPage.mouse.move(corner.x + 3, corner.y + 3); await hudPage.mouse.down()
  // One pointer move uses screen coordinates before the host starts tracking it.
  await hudPage.mouse.move(corner.x + 93, corner.y + 53); await hudPage.mouse.up()
  await sleep(250)
  const miniAfter = await playerBounds()
  assert(miniAfter.host.width < miniBefore.host.width - 30 && miniAfter.host.height < miniBefore.host.height - 15, JSON.stringify({miniBefore,miniAfter}))
  assert(Math.abs(miniAfter.host.width / miniAfter.host.height - miniBefore.host.width / miniBefore.host.height) < 0.025)
  for (const key of ['x','y','width','height']) assert(Math.abs(miniAfter.host[key] - miniAfter.overlay[key]) <= 1)
  await revealControls(hudPage)
  await hudButton('退出小窗').click()
  await hudButton('小窗播放').waitFor()
  assert(!(await playerBounds()).pinned)
  await hudPage.getByLabel('进度').press('ArrowRight')
  await sleep(200)
  await page.evaluate(() => window.desktop.control({ action: 'seek', time: 12 }))
  await hudPage.locator('.hud-seek-row').getByText('00:12', { exact: true }).waitFor()
  await hudButton('继续').click()
  await hudPage.locator('.hud-root[data-state="playing"][data-controls="hidden"]').waitFor()
  await revealControls(hudPage)
  await hudButton('暂停').waitFor()
  await sleep(500)
  await hudButton('停止').click()
  await waitClosed()
  console.log('PASS: single HUD, decoder, bitrate comparison, drag, mini window and stop')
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

  await button('返回').click()
  await page.locator('.card').filter({ hasText: '苍穹观测窗' }).first().locator('.card-main').click()
  const playEpisode = async () => {
    const frame = page.locator('.ep-frame').first()
    await frame.hover({ position: { x: 18, y: 40 } })
    const play = button('播放 第 1 集 · 晨昏线')
    const box = await frame.boundingBox()
    const center = await play.boundingBox()
    assert(
      Math.abs(box.x + box.width / 2 - center.x - center.width / 2) < 2 &&
        Math.abs(box.y + box.height / 2 - center.y - center.height / 2) < 2,
    )
    await play.click()
    const hud = await waitHud()
    assert(hud)
    hud.setDefaultTimeout(9000)
    await revealControls(hud)
    await hud.locator('.hud-title').filter({ hasText: '晨昏线' }).waitFor()
    return hud
  }
  const hud = await playEpisode()
  const wake = () => revealControls(hud)
  const action = (name) => hud.getByRole('button', { name, exact: true })
  await action('播放队列').click()
  await hud.getByText(/新航线/).waitFor()
  assert.deepEqual(await hud.evaluate(() => window.desktop.queue()), [
    'S01E01 · 晨昏线',
    'S01E02 · 远岸',
    'S02E01 · 新航线',
  ])
  await page.evaluate(() => window.desktop.enqueue('9'))
  await hud.getByRole('button', { name: '移除 测试影片' }).click()
  await hud.getByText('测试影片').waitFor({ state: 'detached' })
  await hud.screenshot({ path: '.cache/queue.png', scale: 'css' })
  await action('播放队列').click()
  await sleep(550)
  assert.equal(refusedReports, 1)
  assert(events.some((ev) => ev.ItemId === '21' && ev.EventName === 'start'))
  const started = async (name) => {
    await hud
      .locator('[data-state="playing"] .hud-title')
      .filter({ hasText: name })
      .waitFor({ state: 'attached', timeout: 18000 })
    await wake()
  }
  await action('字幕').click()
  await hud.getByText('关闭字幕').click()
  await action('下一集').click()
  await started('远岸')
  assert(rejected.includes(403) && rejected.includes(410))
  assert.equal(secondRequests, 3)
  await action('字幕').click()
  await hud.getByRole('menuitem').filter({ hasText: '外挂字幕' }).waitFor()
  assert.equal(await hud.locator('[role=menuitem].selected').innerText(), '关闭字幕')
  await action('字幕').click()
  await action('播放版本').click()
  await hud.getByRole('menuitem').filter({ hasText: '版本 1' }).click()
  await hud.waitForFunction(() => document.querySelector('.hud-root')?.dataset.state === 'playing')
  await sleep(500)
  assert(events.some((e) => e.ItemId === '22' && e.MediaSourceId === 'one' && e.EventName === 'start'))
  await wake()
  await action('上一集').click()
  await started('晨昏线')
  await page.evaluate(() => window.desktop.control({ action: 'seek', time: 31 }))
  await started('远岸')
  await page.evaluate(() => window.desktop.control({ action: 'seek', time: 31 }))
  await started('新航线')
  assert.equal(thirdRequests, 2)
  assert(await action('下一集').isDisabled())
  await action('播放队列').click()
  await hud.getByRole('switch', { name: '自动连播' }).click()
  await hud.getByRole('menuitem').filter({ hasText: '晨昏线' }).click()
  await started('晨昏线')
  const count = secondRequests
  await page.evaluate(() => window.desktop.control({ action: 'seek', time: 31 }))
  await waitClosed()
  assert.equal(secondRequests, count)
  const shortPlay = await playEpisode()
  await shortPlay.getByRole('button', { name: '关闭播放器' }).click()
  await waitClosed()
  await sleep(300)
  assert.equal(secondRequests, count)
  const pendingHud = await playEpisode()
  slowSwitch = true
  await pendingHud.getByRole('button', { name: '下一集' }).click()
  for (let n = 0; n < 40 && secondRequests === count; n++) await sleep(50)
  assert.equal(secondRequests, count + 1)
  const lastStart = events.filter((e) => e.EventName === 'start').length
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.getURL().startsWith('data:text/html'))
      .close(),
  )
  await waitClosed()
  await sleep(1100)
  assert.equal(events.filter((e) => e.EventName === 'start').length, lastStart)
  assert.equal(await page.evaluate(() => window.desktop.queue().then((list) => list.length)), 0)
  const log = readFileSync(file + '/logs/player.log', 'utf8')
  assert(log.includes('refresh-stream') && log.includes('alternate-source'))
  assert(log.includes('http-403') && log.includes('http-410'))
  assert(!/fixture-token|api_key|https?:/.test(log))
  assert.deepEqual(errors, [])
  console.log(
    'PASS: queue, manual and automatic transitions, across seasons, autoplay off, 403/410 fallback, version switching, 503 progress retry',
  )

  const secondLocal = resolve(file, 'local-2.mp4')
  copyFileSync(clip, secondLocal)
  await app.evaluate(
    ({ dialog }, filePaths) => {
      dialog.showOpenDialog = async () => ({ filePaths, canceled: false })
    },
    [resolve(clip), secondLocal],
  )
  // Verify relocated bottom-left settings button and removal of legacy local video button
  await page.locator('.accounts .side-settings-btn').waitFor()
  assert.equal(await page.locator('aside').getByRole('button', { name: '打开本地视频' }).count(), 0)
  // Open local videos via Ctrl+O (auto-loads sibling videos in natural order)
  await page.keyboard.press('Control+o')
  const localHud = await waitHud()
  assert.equal(await localHud.locator('.hud-root').getAttribute('data-controls'), 'hidden')
  await localHud.locator('.hud-root[data-source-kind="local"]').waitFor()
  await localHud.mouse.click(400, 260, { button: 'right' })
  await localHud.locator('[data-menu-depth="0"] [data-entry="open"]').hover()
  await localHud.locator('[data-menu-depth="1"] [data-entry="open-file"]').waitFor()
  await localHud.locator('[data-menu-depth="0"] [data-entry="open-folder"]').hover()
  await localHud.locator('[data-menu-depth="1"] [data-entry="folder-browse"]').waitFor()
  await localHud.keyboard.press('Escape')
  await localHud.keyboard.press('Escape')
  await localHud.locator('.hud-context').waitFor({ state: 'detached' })
  await revealControls(localHud)
  assert.equal((await page.evaluate(() => window.desktop.queue())).length, 2)
  await localHud.getByRole('button', { name: '播放信息' }).click()
  await localHud.getByText('本地文件', { exact: true }).waitFor()
  await localHud.getByRole('button', { name: '播放信息' }).click()
  const seekSlider = localHud.locator('.hud-seek')
  await seekSlider.waitFor()
  await checkPreview(localHud, 0.6)
  assert.equal(await localHud.locator('.seek-caption time').innerText(), '00:19')
  await localHud.getByRole('button', { name: '显示剩余时间' }).click()
  assert.match(await localHud.locator('.seek-clock').innerText(), /^-/)
  const box = await seekSlider.boundingBox()
  assert(box)
  const y = box.y + box.height / 2
  const at = (seconds) => box.x + 5.5 + ((box.width - 11) * seconds) / 32
  await localHud.mouse.move(at(1), y)
  await localHud.mouse.down()
  await localHud.mouse.move(at(26), y, { steps: 12 })
  assert(Math.abs(Number(await seekSlider.inputValue()) - 26) < 0.3)
  assert(!(await localHud.getByRole('progressbar').count()), 'Preview should not seek while dragging')
  const release = Date.now()
  await localHud.mouse.up()
  await localHud.waitForFunction(
    () => {
      const pos = Number(document.querySelector('.hud-seek')?.value)
      return !document.querySelector('[data-wait]') && pos >= 20 && pos < 22
    },
    undefined,
    { timeout: 3000 },
  )
  console.log(
    'PASS: local long scrub to keyframe, observed release to UI update in ms',
    Date.now() - release,
  )
  await localHud.keyboard.down('Shift')
  await localHud.mouse.click(at(7.5), y)
  await localHud.keyboard.up('Shift')
  await localHud.waitForFunction(
    () => {
      const pos = Number(document.querySelector('.hud-seek')?.value)
      return !document.querySelector('[data-wait]') && pos > 7 && pos < 8.5
    },
    undefined,
    { timeout: 3000 },
  )
  await sleep(250)
  assert(Math.abs(Number(await seekSlider.inputValue()) - 7.75) < 0.7)
  await page.evaluate(() => window.desktop.control({ action: 'next' }))
  await localHud.locator('.hud-root[data-state="playing"] .hud-title').filter({ hasText: 'local-2.mp4' }).waitFor({ state: 'attached' })
  // Regress the lost-controls bug. Do not call the player's wake IPC from this test.
  const dock = localHud.locator('.hud-dock')
  const top = localHud.locator('.hud-top')
  const waitForIdle = async () => {
    await dock.waitFor({ state: 'hidden', timeout: 7000 })
    assert(await top.isHidden())
    assert(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.getURL().includes('mode=player'))
          ?.isVisible(),
      ),
      'HUD window must stay alive when controls hide',
    )
  }
  const verifyVisible = async () => {
    await dock.waitFor({ state: 'visible', timeout: 1500 })
    assert(await top.isVisible())
  }
  await localHud.mouse.move(300, 250)
  await waitForIdle()
  await localHud.mouse.move(345, 250)
  await verifyVisible()
  await localHud.getByRole('button', { name: '播放队列' }).click()
  await localHud.mouse.move(315, 240)
  await sleep(2950)
  assert(await localHud.locator('.hud-queue').isVisible())
  await localHud.getByRole('button', { name: '播放队列' }).click()
  await localHud.getByRole('button', { name: '全屏', exact: true }).click()
  await localHud.mouse.move(320, 230)
  await waitForIdle()
  // Simulate the OS position only, with no DOM or mpv mouse event and no physical cursor takeover.
  await app.evaluate(({ screen, BrowserWindow }) => {
    const rect = BrowserWindow.getAllWindows()
      .find((w) => w.getURL().startsWith('data:text/html'))
      .getContentBounds()
    const original = screen.getCursorScreenPoint
    const cursor = original.call(screen)
    const x = cursor.x === rect.x + 300 ? rect.x + 301 : rect.x + 300
    screen.getCursorScreenPoint = () => ({ x, y: rect.y + 180 })
    setTimeout(() => {
      screen.getCursorScreenPoint = original
    }, 500)
  })
  await verifyVisible()
  await localHud.getByRole('button', { name: '暂停', exact: true }).click()
  await localHud.mouse.move(350, 230)
  await localHud.locator('[data-state="paused"]').waitFor()
  await sleep(2900)
  await verifyVisible()
  await localHud.getByRole('button', { name: '退出全屏', exact: true }).click()
  await localHud.getByRole('button', { name: '继续', exact: true }).click()
  await localHud.locator('[data-state="playing"]').waitFor()
  console.log(
    'PASS: HUD survives idle, wakes on pointer movement in window and fullscreen, remains usable for queue, pause and resume',
  )
  await revealControls(localHud)
  await localHud.getByRole('button', { name: '停止', exact: true }).click()
  await waitClosed()
  movieItem.Chapters = [
    { MarkerType: 'IntroStart', StartPositionTicks: 0 },
    { MarkerType: 'IntroEnd', StartPositionTicks: 120000000 },
    { MarkerType: 'CreditsStart', StartPositionTicks: 230000000 },
  ]
  await page.evaluate(() => window.desktop.play({ id: '9', subtitleIndex: 3 }))
  const markerHud = await waitHud()
  await revealControls(markerHud)
  await markerHud.locator('.hud-title').getByText(/内嵌字幕/).waitFor({ timeout: 3000 })
  await checkPreview(markerHud, 0.6)
  assert.equal(await markerHud.locator('.seek-mark').count(), 2)
  assert.equal(await markerHud.locator('.seek-caption span').innerText(), '正片')
  assert(await markerHud.locator('.seek-frame img').evaluate((img, data) => img.src === data,
    'data:image/jpeg;base64,' + image.toString('base64')))
  await sleep(300)
  const previewBox = await markerHud.locator('.seek-preview').boundingBox()
  const controlsBox = await markerHud.locator('.hud-dock').boundingBox()
  assert(previewBox && previewBox.height > 90 && previewBox.y + previewBox.height < controlsBox.y)
  await markerHud.screenshot({ path: '.cache/chapter-preview.png', scale: 'css' })
  await markerHud.mouse.move(260, 160)
  console.log('PASS: local preview, persisted clock, chapter marks and Emby BIF preview')
  await markerHud.evaluate(() => window.dispatchEvent(new Event('offline')))
  await markerHud.getByText('网络已断开').waitFor({ timeout: 2000 })
  await markerHud.evaluate(() => window.dispatchEvent(new Event('online')))
  await markerHud.getByText('连接已恢复').waitFor({ timeout: 2000 })
  await markerHud.getByRole('button', { name: '跳过片头' }).click({ timeout: 5000 })
  await markerHud.waitForFunction(() => Number(document.querySelector('.hud-seek')?.value) >= 11.9)
  await page.evaluate(() => window.desktop.control({ action: 'seek', time: 24 }))
  await markerHud.getByRole('button', { name: '跳过片尾' }).click({ timeout: 5000 })
  await waitClosed()
  await page.evaluate(async () => {
    await window.desktop.savePreferences({
      ...(await window.desktop.preferences()),
      intro: 'auto',
      credits: 'auto',
      speed: 1.25,
      rememberPerSeries: false,
      hwdec: 'no',
      cacheMB: 64,
      cacheSeconds: 30,
      overrideAss: true,
    })
    await window.desktop.play({ id: '9', subtitleIndex: -1 })
  })
  const autoHud = await waitHud()
  await revealControls(autoHud)
  await autoHud.locator('.hud-title').getByText(/软解/).waitFor()
  await autoHud.getByRole('button', { name: '字幕', exact: true }).click()
  await autoHud
    .locator('[role=menuitem].selected')
    .filter({ hasText: '关闭字幕' })
    .waitFor({ timeout: 3000 })
  await autoHud.getByRole('button', { name: '字幕', exact: true }).click()
  console.log('PASS: initial embedded subtitles and explicitly disabled subtitles')
  await autoHud
    .locator('.hud-speed')
    .filter({ hasText: '1.25' })
    .waitFor({ state: 'attached', timeout: 3000 })
  await autoHud.waitForFunction(() => Number(document.querySelector('.hud-seek')?.value) >= 11.9, null, {
    timeout: 5000,
  })
  await page.evaluate(() => window.desktop.control({ action: 'seek', time: 24 }))
  await waitClosed()
  console.log('PASS: Emby intro and credits markers, manual and automatic skipping')

  // Phase 6: Dark visual mode (default system -> dark -> light -> system)
  assert.equal(await page.evaluate(async () => (await window.desktop.preferences()).theme), 'system')
  await button('设置').click()
  await page.locator('.pref-content:not([disabled])').waitFor()
  await page.getByRole('group', { name: '外观主题' }).getByRole('button', { name: '深色', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await sleep(150)
  await page.screenshot({ path: '.cache/settings-dark.png', scale: 'css' })
  // Selection is saved in place. The dialog closes only on explicit dismissal.
  assert.equal(await page.locator('.pref-dialog[open]').count(), 1)
  assert.equal(await button('保存').count(), 0)
  await button('关闭设置').click()
  await page.locator('.pref-dialog').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(async () => (await window.desktop.preferences()).theme), 'dark')
  await button('首页').click()
  await sleep(300)
  await page.screenshot({ path: '.cache/home-dark.png', scale: 'css' })
  console.log('PASS: dark mode preview, persistence, and home styling')

  // Phase 6: Media Library Management Center (6.1 - 6.4)
  await button('媒体库管理').waitFor()
  await button('媒体库管理').click()
  await page.locator('.admin-identity-title').getByText('测试片库').waitFor()
  await page.getByText('D:\\Media\\Movies').waitFor()
  await sleep(200)
  await page.screenshot({ path: '.cache/library-admin-dark.png', scale: 'css' })
  const singleScanCalls = adminState.refreshes.length
  await button('扫描媒体库 电影').click()
  await page.getByText('「电影」单库扫描请求已受理，仅刷新此媒体库；扫描由服务器执行。').waitFor()
  assert.deepEqual(adminState.refreshes.slice(singleScanCalls), ['2'])
  assert.equal(adminState.scanState, 'Idle', 'Single library action must not start the global task')
  await button('全库扫描').click()
  await page.getByText(/扫描已完成|已受理|扫描进行中/).first().waitFor({ timeout: 5000 })
  await page.waitForFunction(() => !document.body.innerText.includes('扫描进行中…'), null, { timeout: 8000 })
  await page.getByRole('tab', { name: '媒体库配置' }).click()
  await page.locator('.admin-config-grid').getByText('电影').first().click()
  await page.getByRole('button', { name: '浏览服务器目录' }).first().click()
  await page.locator('.admin-picker').getByText('D:\\').click()
  await page.locator('.admin-picker').getByText('Movies4K').click()
  await page.locator('.admin-picker').getByRole('button', { name: '选择此目录' }).click()
  await page.locator('.admin-list-row').filter({ hasText: 'D:\\Media\\Movies4K' }).waitFor()
  await page.locator('.admin-list-row').filter({ hasText: 'D:\\Media\\Movies4K' }).getByRole('button', { name: '移除' }).click()
  await page.locator('.admin-danger-box').getByText('仅从媒体库移除路径，不会删除服务器物理文件').waitFor()
  await page.getByRole('button', { name: '确认仅移除路径' }).click()
  await page.locator('.admin-list-row').filter({ hasText: 'D:\\Media\\Movies4K' }).waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '新建媒体库' }).click()
  await page.locator('#admin-create-name').fill('测试临时库')
  await page.locator('[placeholder*=输入服务器端路径]').fill('/tmp/test-library')
  await page.getByRole('button', { name: '内容类型' }).click()
  await page.getByRole('menuitemradio', { name: '剧集' }).click()
  await page.getByRole('button', { name: '创建媒体库', exact: true }).click()
  await page.locator('.admin-grid h2').getByText('测试临时库').waitFor()
  assert.equal(adminState.folders.at(-1).CollectionType, 'tvshows')
  assert.deepEqual(adminState.folders.at(-1).Locations, ['/tmp/test-library'])
  await page.locator('#admin-rename-input').fill('更名后的临时库')
  await button('重命名').click()
  await button('确认重命名').click()
  await page.locator('.admin-grid h2').getByText('更名后的临时库').waitFor()
  await sleep(300)
  await page.screenshot({ path: '.cache/admin-config.png', scale: 'css' })
  await button('删除媒体库').click()
  await sleep(240)
  await page.screenshot({ path: '.cache/delete-library.png', scale: 'css' })
  await page.locator('.removal-dialog').getByText('取消').click()
  assert.equal(adminState.folders.length, 3)
  await button('删除媒体库').click()
  const mismatched = await page.evaluate(async () => {
    try {
      await window.desktop.adminDeleteLibrary({ serverId: 'wrong-server', id: 'folder-3', name: '更名后的临时库' })
      return false
    } catch { return true }
  })
  assert(mismatched)
  assert.equal(adminState.folders.length, 3)
  await button('确认删除媒体库').click()
  await page.locator('.admin-grid h2').getByText('电影').waitFor()
  assert.equal(adminState.folders.length, 2)
  await page.getByRole('tab', { name: '批量元数据' }).click()
  await page.getByRole('button', { name: '加载条目' }).click()
  await page.locator('.admin-item-row input[type="checkbox"]').first().waitFor()
  await page.getByRole('button', { name: '全选当前页' }).click()
  await sleep(260)
  await page.screenshot({ path: '.cache/batch-admin.png', scale: 'css' })
  await page.getByRole('button', { name: '开始批量刷新' }).click()
  await page.getByRole('button', { name: '确认执行' }).click()
  await page.getByText(/批量刷新完成/).waitFor({ timeout: 8000 })
  await page.getByRole('button', { name: /重试失败项/ }).click()
  await page.getByText(/批量刷新完成：成功 1 项，失败 0 项/).waitFor({ timeout: 8000 })

  // Switch to light mode and capture light admin screenshot
  await button('设置').click()
  await page.locator('.pref-content:not([disabled])').waitFor()
  await page.getByRole('group', { name: '外观主题' }).getByRole('button', { name: '浅色', exact: true }).click()
  // Selection is saved in place. The dialog closes only on explicit dismissal.
  assert.equal(await page.locator('.pref-dialog[open]').count(), 1)
  assert.equal(await button('保存').count(), 0)
  await button('关闭设置').click()
  await page.locator('.pref-dialog').waitFor({ state: 'detached' })
  await page.getByRole('tab', { name: '概览与扫描' }).click()
  await sleep(200)
  await page.screenshot({ path: '.cache/library-admin-light.png', scale: 'css' })

  // Restore system theme
  await button('设置').click()
  await page.locator('.pref-content:not([disabled])').waitFor()
  await page.getByRole('group', { name: '外观主题' }).getByRole('button', { name: '跟随系统', exact: true }).click()
  // Selection is saved in place. The dialog closes only on explicit dismissal.
  assert.equal(await page.locator('.pref-dialog[open]').count(), 1)
  assert.equal(await button('保存').count(), 0)
  await button('关闭设置').click()
  await page.locator('.pref-dialog').waitFor({ state: 'detached' })

  // Verify non-admin user hides entry & rejects admin mutation
  isAdminUser = false
  await page.reload()
  await button('首页').waitFor()
  await sleep(300)
  assert.equal(await page.getByRole('button', { name: '媒体库管理' }).count(), 0)
  const denied = await page.evaluate(async () => {
    const s = await window.desktop.session()
    try {
      await window.desktop.adminRefreshLibrary(s.activeServerId)
      return false
    } catch {
      return true
    }
  })
  assert.equal(denied, true)
  isAdminUser = true
  console.log('PASS: Phase 6 admin center (scan, paths, create, rename, cancel, delete, server guard, batch retry, non-admin guard)')

  await button('添加服务器').click()
  await button('登录新服务器').click()
  await input('服务器地址').fill('http://127.0.0.1:' + server.address().port + '/other/emby/')
  await input('用户名').fill('Test')
  await input('密码').fill('fixture-password')
  await page.locator('summary').click()
  await input('User-Agent').fill(ua)
  await input('Referer').fill(ref)
  await button('登录').click()
  await button('当前服务器').getByText('备用片库').waitFor()
  await button('添加服务器').click()
  const savedAccounts = page.locator('.saved-list button')
  assert.equal(await savedAccounts.count(), 2)
  await page.screenshot({ path: '.cache/saved-login.png', scale: 'css' })
  const authCount = () => requests.filter(p => p === '/Users/AuthenticateByName').length
  const before = authCount()
  const priorServer = await page.evaluate(() => window.desktop.session())
  expiredLogin = true
  await savedAccounts.filter({ hasText: '测试片库' }).click()
  await page.locator('.saved-login').getByText(/登录已失效/).waitFor()
  assert.deepEqual(await page.evaluate(() => window.desktop.session()), priorServer)
  expiredLogin = false
  await savedAccounts.filter({ hasText: '测试片库' }).click()
  await button('当前服务器').getByText('测试片库').waitFor()
  assert.equal(authCount(), before)
  await button('当前服务器').click()
  const removeAccount = page.getByRole('menuitem', { name: /移除账号/ })
  await removeAccount.first().waitFor()
  await sleep(250)
  await page.screenshot({ path: '.cache/server-menu.png', scale: 'css' })
  await page.getByRole('menuitem', { name: /移除账号 备用片库/ }).click()
  await button('确认移除此本地账号').click()
  await page.locator('.removal-dialog').waitFor({ state: 'detached' })
  assert.deepEqual(await page.evaluate(() => window.desktop.session()), account)
  await button('当前服务器').click()
  await page.locator('.account-menu [role=menuitemradio]:focus').waitFor()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.locator('.removal-dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.removal-dialog').waitFor({ state: 'detached' })
  assert.equal((await page.evaluate(() => window.desktop.session())).servers.filter(s => s.id !== 'local').length, 1)
  await button('当前服务器').click()
  await removeAccount.click()
  await button('确认移除此本地账号').click()
  await button('登录').waitFor()
  assert.equal((await page.evaluate(() => window.desktop.session())).servers.filter(s => s.id !== 'local').length, 0)

  // Stage 1: Dual-mode isolation, local folder sidebar, and Settings folders tab
  assert.equal(await page.getByRole('button', { name: '打开本地视频' }).count(), 0)
  await button('进入本地媒体库').click()
  await page.locator('aside').getByText('文件夹', { exact: true }).waitFor()
  assert.equal(await page.locator('aside').getByRole('button', { name: '媒体库管理' }).count(), 0)
  await page.locator('.accounts .side-settings-btn').click()
  await page.getByRole('button', { name: '文件夹', exact: true }).waitFor()
  await page.getByRole('button', { name: '文件夹', exact: true }).click()
  await page.getByRole('heading', { name: '本地媒体库' }).waitFor()
  const folderMenuRoot = await page.evaluate(async (dir) => {
    return (await window.desktop.localFolderAdd({ path: dir, contentKind: 'Mixed' })).folder.id
  }, file)
  await page.getByRole('button', { name: '检测存储卷' }).click()
  await page.locator('.local-folder-item').first().waitFor()
  await page.getByRole('button', { name: '关闭设置' }).click()
  await page.locator('.pref-dialog').waitFor({ state: 'hidden' })
  await page.locator('.folder-nav-item .folder-subpath').first().waitFor()
  await page.locator('.card').first().waitFor()
  await page.screenshot({ path: '.cache/stage1-local-mode.png', scale: 'css' })
  await page.evaluate((path) => window.desktop.openPaths([path]), resolve(clip))
  const indexedFolderHud = await waitHud()
  await indexedFolderHud.mouse.click(400, 260, { button: 'right' })
  await indexedFolderHud.locator('[data-menu-depth="0"] [data-entry="open-folder"]').hover()
  await indexedFolderHud.locator('[data-menu-depth="1"] [data-entry="folder-' + folderMenuRoot + '"]').waitFor()
  await indexedFolderHud.evaluate(() => window.desktop.playerWindow({ action: 'close' })).catch(() => {})
  await waitClosed()
  console.log('PASS: Stage 1 dual-mode isolation, local folder DB & sidebar, actual second-level folder list')

  // Stage 1 polish: local-mode segments copy & instanceMode preference
  await page.locator('.accounts .side-settings-btn').click()
  await page.getByRole('button', { name: '片头与片尾', exact: true }).click()
  await page.getByText('无章节标记的本地剧集').waitFor()
  await page.getByRole('button', { name: '播放与操作', exact: true }).click()
  await page.getByText('命令行打开策略').waitFor()

  // Stage 2: Mock TMDB server, scrape settings UI, safeStorage key & default writeNfo=false
  const tmdbServer = createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1')
    const j = (data) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
    if (u.pathname === '/3/configuration') return j({ images: { base_url: 'http://127.0.0.1/' } })
    if (u.pathname === '/3/search/movie') return j({ results: [{ id: 777, title: '星海漫游', release_date: '2025-01-01' }] })
    if (u.pathname === '/3/movie/777') return j({ id: 777, title: '星海漫游', original_title: 'Star Drift', overview: '本地模拟刮削成功简介', release_date: '2025-01-01', vote_average: 8.8, genres: [{ name: '科幻' }], poster_path: '/poster.jpg', backdrop_path: '/backdrop.jpg', credits: { cast: [{ id: 1, name: '林晨', character: '领航员' }] } })
    if (u.pathname === '/img/t/p/w780/poster.jpg' || u.pathname === '/img/t/p/w780/backdrop.jpg') {
      res.writeHead(200, { 'content-type': 'image/jpeg' })
      return res.end(image)
    }
    res.writeHead(404); res.end()
  })
  await new Promise((resolve) => tmdbServer.listen(0, '127.0.0.1', resolve))
  const tmdbPort = tmdbServer.address().port
  try {
    await page.getByRole('button', { name: '元数据刮削', exact: true }).click()
    await page.getByText('TMDB 连接配置').waitFor()
    await page.screenshot({ path: '.cache/stage2-scrape-settings.png', scale: 'css' })
    const keyInput = input('TMDB API Key')
    const saveKey = keyInput.locator('..').getByRole('button', { name: '保存', exact: true })
    await keyInput.fill('mock-tmdb-key')
    await input('API 基地址（反代域名）').fill(`http://127.0.0.1:${tmdbPort}/3`)
    await input('API 基地址（反代域名）').press('Enter')
    await input('图片基地址').fill(`http://127.0.0.1:${tmdbPort}/img/t/p`)
    await input('图片基地址').press('Enter')
    await page.waitForFunction(async (port) => (await window.desktop.localScrapeConfig()).imageBaseUrl === `http://127.0.0.1:${port}/img/t/p`, tmdbPort)
    assert.equal((await page.evaluate(() => window.desktop.localScrapeConfig())).hasKey, false)
    await saveKey.click()
    await page.waitForFunction(async () => (await window.desktop.localScrapeConfig()).hasKey)
    await page.waitForFunction(() => document.querySelector('input[aria-label="TMDB API Key"]')?.value === '')
    const cfgAfterSave = await page.evaluate(async () => {
      await window.desktop.localTestTmdb()
      await window.desktop.localScrapeStart()
      for (let i = 0; i < 30; i++) {
        const c = await window.desktop.localScrapeConfig()
        if (!c.status.active && c.status.queued === 0 && c.status.running === 0) return c
        await new Promise((r) => setTimeout(r, 150))
      }
      return window.desktop.localScrapeConfig()
    })
    assert.equal(cfgAfterSave.hasKey, true)
    assert.equal(cfgAfterSave.writeNfo, false)
    assert.ok(cfgAfterSave.status.done >= 1)
    // Ensure default writeNfo=false never wrote any .nfo file into user media folder
    const { readdirSync } = await import('node:fs')
    assert.equal(readdirSync(file).filter((n) => n.endsWith('.nfo')).length, 0)
    await page.getByRole('button', { name: '关闭设置' }).click()
    await page.locator('.pref-dialog').waitFor({ state: 'hidden' })
    // Reload home catalog view after mocked background scrape
    await page.locator('aside').getByRole('button', { name: '全部影片' }).click()
    await page.getByText('星海漫游').first().waitFor()
    await page.screenshot({ path: '.cache/stage2-local-scraped.png', scale: 'css' })
    console.log('PASS: Stage 2 TMDB scrape, safeStorage key, poster wall & default writeNfo=false')
  } finally {
    tmdbServer.close()
  }

  // Stage 3: Auto-Profiles & advanced settings tab + Ctrl+U URL opener dialog
  await page.locator('.accounts .side-settings-btn').click()
  await page.getByRole('button', { name: '配置档与高级', exact: true }).click()
  await page.getByText('条件自动配置档（Auto-Profiles）').waitFor()
  await page.getByText('免管理员视频文件关联').waitFor()
  await page.screenshot({ path: '.cache/stage3-profiles-settings.png', scale: 'css' })
  await page.getByRole('button', { name: '关闭设置' }).click()
  await page.locator('.pref-dialog').waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+u')
  await page.getByRole('dialog', { name: '打开网络直链' }).waitFor()
  await sleep(300)
  await page.screenshot({ path: '.cache/stage3-open-url.png', scale: 'css' })
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: '打开网络直链' }).waitFor({ state: 'hidden' })
  console.log('PASS: Stage 3 Auto-Profiles tab, expert args UI & Ctrl+U stream URL dialog')
  console.log(
    'PASS: layouts, shelves, favorites, history, 2048-item wall, filters, search, series, detail, watched toggle, embedded HUD, resume, 302, UA, Referer, ASS, seek, pause, stop',
    events.map((e) => e.EventName),
  )
} catch (error) {
  console.log({ requests: requests.slice(-12), errors, events: events.slice(-4), playedOps })
  if (page && !page.isClosed()) {
    console.log(await page.locator('body').innerText({ timeout: 1500 }))
    await page.screenshot({ path: '.cache/problem.png' })
  }
  throw error
} finally {
  startup.resolve()
  refill.resolve()
  await app?.close()
  server.closeAllConnections()
  server.close()
}
