import type {
  Browse,
  Catalog,
  Identification,
  MediaDetail,
  MetadataUpdate,
  Movie,
  RemoteImage,
  Season,
  StreamSelection,
} from '../../shared/types'
import type { LoadOptions, MediaSource, QueueEntry } from '../player/queue'

export type ProviderKind = 'emby' | 'local'

export interface MediaProvider {
  readonly kind: ProviderKind
  readonly id: string

  browse(input: Browse): Promise<Catalog>
  detail(itemId: string): Promise<MediaDetail>
  episodes(seriesId: string, seasonId?: string): Promise<Movie[]>
  seasons(seriesId: string): Promise<Season[]>
  image(itemId: string, kind: 'Primary' | 'Backdrop' | 'Person', size?: 'card' | 'hero' | 'portrait'): Promise<string>

  setPlayed(itemId: string, played: boolean): Promise<{ played: boolean }>
  setFavorite(itemId: string, favorite: boolean): Promise<void>

  play(itemId: string, options?: StreamSelection & LoadOptions): Promise<MediaSource>
  queueEntry(itemId: string): Promise<QueueEntry>

  updateMetadata(input: MetadataUpdate): Promise<void>
  searchIdentify(query: { itemId: string; name: string; year?: number; type: 'Movie' | 'Series' }): Promise<Identification[]>
  applyIdentify(itemId: string, result: Identification): Promise<void>
  removeIdentify(itemId: string): Promise<void>
  remoteImages(itemId: string, kind: 'Primary' | 'Backdrop'): Promise<RemoteImage[]>
  applyRemoteImage(itemId: string, kind: 'Primary' | 'Backdrop', image: RemoteImage): Promise<void>
  uploadLocalImage(itemId: string, kind: 'Primary' | 'Backdrop', bytes: Uint8Array, mime: string): Promise<void>
  refreshItem(input: { id: string; mode: 'missing' | 'replace'; replaceImages: boolean }): Promise<void>
}