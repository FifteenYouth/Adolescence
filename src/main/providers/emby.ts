import type {
  Browse,
  Identification,
  MetadataUpdate,
  RemoteImage,
  Season,
  StreamSelection,
} from '../../shared/types'
import { EmbyAdmin } from '../api/admin'
import { Emby } from '../api/emby'
import type { LoadOptions, MediaSource, QueueEntry } from '../player/queue'
import type { Server } from '../storage'
import type { MediaProvider } from './types'

export class EmbyProvider implements MediaProvider {
  readonly kind = 'emby' as const
  readonly id: string
  private readonly client: Emby
  private readonly admin: EmbyAdmin

  constructor(server: Server, deviceId: string) {
    this.id = server.id
    this.client = new Emby(server, deviceId)
    this.admin = new EmbyAdmin(server, deviceId)
  }

  browse(input: Browse) {
    return this.client.browse(input)
  }

  detail(itemId: string) {
    return this.client.detail(itemId)
  }

  episodes(seriesId: string, seasonId?: string) {
    return this.client.episodes(seriesId, seasonId ?? '')
  }

  async seasons(seriesId: string): Promise<Season[]> {
    const d = await this.client.detail(seriesId)
    return d.seasons
  }

  image(itemId: string, kind: 'Primary' | 'Backdrop' | 'Person', size?: 'card' | 'hero' | 'portrait') {
    const type = kind === 'Person' ? 'Primary' : kind
    return this.client.image(itemId, type, size)
  }

  setPlayed(itemId: string, played: boolean) {
    return this.client.setPlayed(itemId, played)
  }

  setFavorite(itemId: string, favorite: boolean) {
    return this.client.setFavorite(itemId, favorite)
  }

  play(itemId: string, options?: StreamSelection & LoadOptions): Promise<MediaSource> {
    return this.client.prepare(itemId, options)
  }

  queueEntry(itemId: string): Promise<QueueEntry> {
    return this.client.queueEntry(itemId)
  }

  updateMetadata(input: MetadataUpdate) {
    return this.client.updateMetadata(input)
  }

  searchIdentify(query: { itemId: string; name: string; year?: number; type: 'Movie' | 'Series' }): Promise<Identification[]> {
    return this.client.identify(query.itemId, query.type, query.name, query.year)
  }

  applyIdentify(itemId: string, result: Identification) {
    return this.client.applyIdentification(itemId, result)
  }

  removeIdentify(itemId: string) {
    return this.client.removeIdentification(itemId)
  }

  remoteImages(itemId: string, kind: 'Primary' | 'Backdrop'): Promise<RemoteImage[]> {
    return this.client.searchImages(itemId, kind)
  }

  applyRemoteImage(itemId: string, kind: 'Primary' | 'Backdrop', image: RemoteImage) {
    return this.client.applyRemoteImage(itemId, kind, image)
  }

  uploadLocalImage(itemId: string, kind: 'Primary' | 'Backdrop', bytes: Uint8Array, mime: string) {
    return this.client.uploadImage(itemId, kind, bytes, mime)
  }

  refreshItem(input: { id: string; mode: 'missing' | 'replace'; replaceImages: boolean }) {
    return this.admin.refreshItem(input)
  }
}