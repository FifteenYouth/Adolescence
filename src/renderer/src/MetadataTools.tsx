import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Image, LoaderCircle, MoreHorizontal, Pencil, RefreshCw, RotateCw, ScanSearch, Unlink, Upload, X } from 'lucide-react'
import type { Identification, MediaDetail, RemoteImage } from '../../shared/types'

const desktop = window.desktop

function ImageChoice({ image, busy, apply }: {
  image: RemoteImage
  busy: boolean
  apply: (image: RemoteImage) => Promise<void>
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const size = image.width && image.height ? image.width + ' × ' + image.height : ''
  const failed = state === 'failed'
  return (
    <button
      className={state === 'loading' ? 'is-loading' : ''}
      disabled={busy || state === 'loading'}
      onClick={() => failed ? setState('loading') : void apply(image)}
      aria-label={(failed ? '重试预览 ' : '应用图片 ') + image.providerName + ' ' + size}
    >
      <span className="remote-image-preview">
        {failed ? (
          <span className="remote-image-failed"><RotateCw /><small>点击重试预览</small></span>
        ) : (
          <>
            {state === 'loading' && <LoaderCircle className="metadata-spinner remote-image-spinner" />}
            <img
              src={image.thumbnailUrl ?? image.url}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onLoad={() => setState('ready')}
              onError={() => setState('failed')}
            />
          </>
        )}
      </span>
      <span>{image.providerName}</span>
      <small>{size || image.language}</small>
    </button>
  )
}

export function MetadataTools({ detail, changed, failed }: {
  detail: MediaDetail
  changed: () => Promise<void>
  failed: (message: string) => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const editDialog = useRef<HTMLDialogElement>(null)
  const removeDialog = useRef<HTMLDialogElement>(null)
  const imageDialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState<'edit' | 'identify' | null>(null)
  const [name, setName] = useState(detail.title)
  const [original, setOriginal] = useState(detail.originalTitle ?? '')
  const [year, setYear] = useState(detail.year?.toString() ?? '')
  const [overview, setOverview] = useState(detail.overview ?? '')
  const [results, setResults] = useState<Identification[]>([])
  const [imageResults, setImageResults] = useState<RemoteImage[]>([])
  const [imageTask, setImageTask] = useState<'search' | 'apply' | 'upload' | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [imageType, setImageType] = useState<'Primary' | 'Backdrop' | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  function closeMenu() {
    const popup = menu.current?.querySelector<HTMLElement>('#metadata-tool-menu')
    if (popup?.matches(':popover-open')) popup.hidePopover()
  }

  useEffect(() => {
    setName(detail.title)
    setOriginal(detail.originalTitle ?? '')
    setYear(detail.year?.toString() ?? '')
    setOverview(detail.overview ?? '')
  }, [detail.id, detail.title, detail.originalTitle, detail.year, detail.overview])
  useEffect(() => {
    if (imageType) {
      setImageResults([])
      setNotice('')
      setError('')
    }
  }, [imageType])

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) closeMenu()
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  useEffect(() => {
    const node = editDialog.current
    if (open && node && !node.open) node.showModal()
    if (!open && node?.open) node.close()
    return () => {
      if (node?.open) node.close()
    }
  }, [open])
  useEffect(() => {
    const node = removeDialog.current
    if (confirmRemove && node && !node.open) node.showModal()
    if (!confirmRemove && node?.open) node.close()
    return () => {
      if (node?.open) node.close()
    }
  }, [confirmRemove])
  useEffect(() => {
    const node = imageDialog.current
    if (imageType && node && !node.open) node.showModal()
    if (!imageType && node?.open) node.close()
    return () => { if (node?.open) node.close() }
  }, [imageType])

  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '操作失败。'
      setError(message)
      failed(message)
    } finally {
      setImageTask(null)
      setBusy(false)
    }
  }

  async function identify() {
    await run(async () => {
      const found = await desktop.identify({
        id: detail.id,
        type: detail.type === 'Series' ? 'Series' : 'Movie',
        name: name.trim() || detail.title,
        year: year ? Number(year) : undefined,
      })
      setResults(found)
      if (!found.length) setNotice('没有找到匹配结果，可以修改标题或年份后重试。')
      else setNotice('选择匹配的影片后应用识别结果。')
    })
  }

  async function chooseImage(type: 'Primary' | 'Backdrop') {
    await run(async () => {
      setImageTask('upload')
      if (await desktop.selectImage({ id: detail.id, type })) {
        await changed()
        setNotice(type === 'Primary' ? '海报已更新。' : '背景图已更新。')
      }
    })
  }
  async function searchImages() {
    if (!imageType) return
    await run(async () => {
      setImageTask('search')
      setImageResults([])
      const found = await desktop.searchImages({ id: detail.id, type: imageType })
      setImageResults(found)
      setNotice(found.length ? '选择图片以替换当前图像。' : '没有找到在线图片，可上传本地图片。')
    })
  }
  async function applyImage(image: RemoteImage) {
    if (!imageType) return
    await run(async () => {
      setImageTask('apply')
      await desktop.applyRemoteImage({ id: detail.id, type: imageType, image })
      await changed()
      setImageType(null)
    })
  }

  return (
    <div className="metadata-tools" ref={menu}>
      <button className="detail-tool-trigger" aria-label="影片管理" title="影片管理" popoverTarget="metadata-tool-menu" style={{ anchorName: '--metadata-tools' } as CSSProperties}>
        <MoreHorizontal />
      </button>
      <div
        id="metadata-tool-menu"
        popover="auto"
        className="choice-menu metadata-menu"
        role="menu"
        aria-label="影片管理"
        style={{ positionAnchor: '--metadata-tools' } as CSSProperties}
        onClick={(event) => { if ((event.target as HTMLElement).closest('button')) closeMenu() }}
      >
        <div className="metadata-menu-heading">影片管理</div>
        <button role="menuitem" onClick={() => { setOpen('edit'); closeMenu() }}>
          <Pencil /><span>编辑元数据</span>
        </button>
        <button role="menuitem" onClick={() => { setImageType('Primary'); closeMenu() }}>
          <Image /><span>编辑海报图像</span>
        </button>
        <button role="menuitem" onClick={() => { setImageType('Backdrop'); closeMenu() }}>
          <Upload /><span>编辑背景图像</span>
        </button>
        <button role="menuitem" onClick={() => { setName(detail.title); setYear(detail.year?.toString() ?? ''); setResults([]); setNotice(''); setOpen('identify'); closeMenu() }}>
          <ScanSearch /><span>识别影片</span>
        </button>
        <button role="menuitem" disabled={busy} onClick={() => { closeMenu(); void run(async () => { await desktop.refreshItem({ id: detail.id, mode: 'missing', replaceImages: false }); await changed() }) }}>
          <RefreshCw /><span>刷新元数据</span>
        </button>
        <button role="menuitem" className="metadata-danger" onClick={() => { setConfirmRemove(true); closeMenu() }}>
          <Unlink /><span>移除识别</span>
        </button>
      </div>

      {open && (
        <dialog ref={editDialog} className="metadata-dialog" aria-modal="true" aria-label={open === 'edit' ? '编辑元数据' : '识别影片'} onCancel={() => setOpen(null)}>
          <header>
            <div><small>{detail.title}</small><h2>{open === 'edit' ? '编辑元数据' : '识别影片'}</h2></div>
            <button aria-label="关闭" onClick={() => setOpen(null)}><X /></button>
          </header>
          {open === 'edit' ? (
            <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault()
              void run(async () => {
                if (!name.trim()) throw new Error('片名不能为空。')
                await desktop.updateMetadata({ id: detail.id, name, originalTitle: original, overview, productionYear: year ? Number(year) : undefined })
                await changed()
                setOpen(null)
              })
            }}>
              <label>片名<input autoFocus maxLength={200} value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label>原始片名<input maxLength={300} value={original} onChange={(e) => setOriginal(e.target.value)} /></label>
              <label>年份<input type="number" min="1870" max="2200" value={year} onChange={(e) => setYear(e.target.value)} /></label>
              <label>简介<textarea maxLength={12000} rows={6} value={overview} onChange={(e) => setOverview(e.target.value)} /></label>
              <footer><span role="status" className={error ? 'error' : ''}>{error}</span><button type="button" onClick={() => setOpen(null)}>取消</button><button className="metadata-primary" disabled={busy}>保存</button></footer>
            </form>
          ) : (
            <div className="metadata-identify">
              <div className="identify-query">
                <label>片名<input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
                <label>年份<input aria-label="识别年份" type="number" min="1870" max="2200" value={year} onChange={(e) => setYear(e.target.value)} /></label>
                <button className="metadata-primary" disabled={busy} onClick={() => void identify()}><ScanSearch />搜索匹配</button>
              </div>
              {notice && <p role="status">{notice}</p>}
              {results.length > 0 && <div className="identify-results">{results.map((result, i) => <button key={i} disabled={busy} onClick={() => void run(async () => {
                await desktop.applyIdentification({ id: detail.id, result })
                await changed()
                setOpen(null)
              })}><span>{result.name}</span><small>{result.year ?? '年份未知'}{result.searchProviderName ? ' · ' + result.searchProviderName : ''}{result.providerIds && Object.keys(result.providerIds).length ? ' · ' + Object.entries(result.providerIds).map(([key, value]) => key + ' ' + value).join(' / ') : ''}</small></button>)}</div>}
              <footer><span role="status" className={error ? 'error' : ''}>{error}</span><button onClick={() => setOpen(null)}>关闭</button></footer>
            </div>
          )}
        </dialog>
      )}

      {imageType && <dialog ref={imageDialog} className="metadata-dialog metadata-confirm" aria-label={imageType === 'Primary' ? '编辑海报图像' : '编辑背景图像'} onCancel={() => setImageType(null)}>
        <header><div><small>{detail.title}</small><h2>{imageType === 'Primary' ? '更换海报' : '更换背景图'}</h2></div><button aria-label="关闭" onClick={() => setImageType(null)}><X /></button></header>
        <div className="remote-image-controls">
          <p>搜索 Emby 图片库，或从本机上传 JPG、PNG、WebP（最大 16 MiB）。</p>
          <button className="metadata-primary" disabled={busy} aria-busy={imageTask === 'search'} onClick={() => void searchImages()}>
            {imageTask === 'search' ? <><LoaderCircle className="metadata-spinner" size={15} />正在搜索…</> : <><ScanSearch size={15} />搜索在线图片</>}
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {imageResults.length > 0 && (
          <div className={'remote-image-grid' + (imageType === 'Backdrop' ? ' backdrops' : '')}>
            {imageResults.map((image, index) => (
              <ImageChoice key={image.url + index} image={image} busy={busy} apply={applyImage} />
            ))}
          </div>
        )}
        <footer>
          <span role="status" className={error ? 'error' : ''}>
            {error || (imageTask === 'apply' && <><LoaderCircle className="metadata-spinner" size={15} /> 正在应用图片…</>)}
          </span>
          <button onClick={() => setImageType(null)}>取消</button>
          <button disabled={busy} onClick={() => void chooseImage(imageType)}>
            上传本地图片… {imageTask === 'upload' ? <LoaderCircle className="metadata-spinner" /> : <Upload size={15} />}
          </button>
        </footer>
      </dialog>}

      {confirmRemove && <dialog ref={removeDialog} className="metadata-dialog metadata-confirm" aria-modal="true" aria-label="移除识别" onCancel={() => setConfirmRemove(false)}>
        <header><div><small>{detail.title}</small><h2>移除识别信息？</h2></div><button aria-label="关闭" onClick={() => setConfirmRemove(false)}><X /></button></header>
        <p>这会清除当前影片的外部识别信息。刮削器之后可能重新匹配此影片。</p>
        <footer><span role="status" className={error ? 'error' : ''}>{error}</span><button onClick={() => setConfirmRemove(false)}>取消</button><button className="metadata-danger-button" disabled={busy} onClick={() => void run(async () => { await desktop.removeIdentification(detail.id); await changed(); setConfirmRemove(false) })}>移除识别</button></footer>
      </dialog>}
    </div>
  )
}
