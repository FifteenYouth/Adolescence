import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, RefreshCw, Search } from 'lucide-react'
import { presetSubtitleFonts } from '../../shared/preferences'
import type { SystemFont } from '../../shared/types'

type FontFilter = 'all' | 'preset' | 'cjk'

function fontCssValue(family: string): string {
  if (family === 'sans-serif' || family === 'serif' || family === 'monospace') return family
  const escaped = family.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  return `'${escaped}', sans-serif`
}

export function SubtitleFontPicker({
  value,
  change,
}: {
  value: string
  change: (family: string) => void
}) {
  const stableId = 'font-picker-' + useId().replace(/[^a-z0-9_-]/gi, '-')
  const popoverId = stableId + '-menu'
  const anchorName = '--' + stableId
  const popup = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)

  const [systemFonts, setSystemFonts] = useState<SystemFont[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FontFilter>('all')

  const loadFonts = (refresh = false) => {
    const loader = window.desktop.systemFonts
    if (typeof loader !== 'function') {
      setLoaded(true)
      return
    }
    setLoading(true)
    void loader(refresh)
      .then((list) => {
        if (Array.isArray(list)) setSystemFonts(list)
      })
      .catch(() => {})
      .finally(() => {
        setLoading(false)
        setLoaded(true)
      })
  }

  useEffect(() => {
    loadFonts(false)
  }, [])

  const { presetList, localList, displayLabel } = useMemo(() => {
    const presetKeys = new Set(presetSubtitleFonts.map((f) => f.family.toLowerCase()))
    const systemByKey = new Map(systemFonts.map((f) => [f.family.toLowerCase(), f]))
    const mergedPresets: SystemFont[] = presetSubtitleFonts.map((p) => {
      const detected = systemByKey.get(p.family.toLowerCase())
      return {
        family: p.family,
        label: p.label,
        cjk: p.cjk ?? detected?.cjk,
      }
    })
    const remainingLocal = systemFonts.filter((f) => !presetKeys.has(f.family.toLowerCase()))
    const currentInPresets = mergedPresets.find((f) => f.family.toLowerCase() === value.toLowerCase())
    const currentInLocal = remainingLocal.find((f) => f.family.toLowerCase() === value.toLowerCase())
    const customCurrent =
      !currentInPresets && !currentInLocal && value
        ? [{ family: value, label: value, cjk: undefined }]
        : []
    const label = currentInPresets?.label ?? currentInLocal?.label ?? value
    return {
      presetList: [...customCurrent, ...mergedPresets],
      localList: remainingLocal,
      displayLabel: label,
    }
  }, [systemFonts, value])

  const normalizedQuery = query.trim().toLowerCase()
  const match = (item: SystemFont) => {
    if (filter === 'cjk' && !item.cjk) return false
    if (!normalizedQuery) return true
    return (
      item.label.toLowerCase().includes(normalizedQuery) ||
      item.family.toLowerCase().includes(normalizedQuery)
    )
  }

  const visiblePresets = useMemo(
    () => presetList.filter(match),
    [presetList, filter, normalizedQuery],
  )
  const visibleLocal = useMemo(
    () => (filter === 'preset' ? [] : localList.filter(match)),
    [localList, filter, normalizedQuery],
  )

  const totalVisible = visiblePresets.length + visibleLocal.length

  function hidePopup() {
    if (popup.current?.matches(':popover-open')) popup.current.hidePopover()
  }

  function close() {
    hidePopup()
    trigger.current?.focus({ preventScroll: true })
  }

  function focusItem(index: number) {
    const items = popup.current?.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')
    if (!items?.length) return
    const item = items[(index + items.length) % items.length]
    item.focus({ preventScroll: true })
    item.scrollIntoView({ block: 'nearest' })
  }

  function focusCheckedOrFirst() {
    const items = popup.current?.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')
    if (!items?.length) return
    let idx = 0
    items.forEach((el, i) => {
      if (el.getAttribute('aria-checked') === 'true') idx = i
    })
    focusItem(idx)
  }

  const renderOption = (opt: SystemFont) => {
    const selected = value.toLowerCase() === opt.family.toLowerCase()
    return (
      <button
        key={opt.family}
        type="button"
        role="menuitemradio"
        tabIndex={-1}
        aria-checked={selected}
        title={opt.label !== opt.family ? opt.family : undefined}
        onClick={() => {
          close()
          change(opt.family)
        }}
      >
        <span className="font-option-name" style={{ fontFamily: fontCssValue(opt.family) }}>
          {opt.label}
        </span>
        {selected && <Check className="choice-check" aria-hidden="true" />}
      </button>
    )
  }

  return (
    <div className="font-picker-tool">
      <button
        ref={trigger}
        type="button"
        className="font-picker-trigger"
        style={{ anchorName, fontFamily: fontCssValue(value) }}
        aria-label="字体"
        aria-haspopup="menu"
        title={displayLabel !== value ? `${displayLabel} (${value})` : value}
        popoverTarget={popoverId}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            popup.current?.showPopover()
          }
        }}
      >
        <span>{displayLabel}</span>
      </button>
      <div
        ref={popup}
        style={{ positionAnchor: anchorName }}
        id={popoverId}
        className="choice-menu font-picker-menu"
        popover="auto"
        role="menu"
        aria-label="字体"
        onToggle={(e) => {
          if (e.newState === 'open') {
            focusCheckedOrFirst()
          }
        }}
        onBlur={(e) => {
          if (e.relatedTarget !== trigger.current && !e.currentTarget.contains(e.relatedTarget))
            hidePopup()
        }}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return
          const target = e.target as HTMLElement
          if (target === searchInput.current) {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close()
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              focusItem(0)
            }
            return
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            close()
            return
          }
          const items = Array.from(
            e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'),
          )
          const idx = items.indexOf(target as HTMLButtonElement)
          if (idx === -1) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            focusItem(idx + 1)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            focusItem(idx - 1)
          } else if (e.key === 'Home') {
            e.preventDefault()
            focusItem(0)
          } else if (e.key === 'End') {
            e.preventDefault()
            focusItem(items.length - 1)
          } else if (e.key === 'Tab') {
            close()
          }
        }}
      >
        <div className="font-picker-head" role="none">
          <div className="font-picker-search">
            <Search size={13} aria-hidden="true" />
            <input
              ref={searchInput}
              type="search"
              aria-label="搜索字体"
              placeholder="搜索本机或预设字体…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="font-picker-refresh"
            aria-label="刷新本机字体"
            title="重新扫描本机已安装字体"
            disabled={loading}
            onClick={() => loadFonts(true)}
          >
            <RefreshCw size={13} className={loading ? 'spin' : undefined} aria-hidden="true" />
          </button>
        </div>
        <div className="font-picker-filters" role="group" aria-label="字体筛选">
          {([
            ['all', '全部'],
            ['preset', '常用'],
            ['cjk', '中文'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={filter === id ? 'active' : undefined}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
          <small className="font-picker-count">
            {loading ? '扫描中…' : loaded ? `本机 ${systemFonts.length}` : ''}
          </small>
        </div>
        <div className="font-picker-list" role="none">
          {visiblePresets.length > 0 && (
            <>
              <div className="font-picker-group-label" role="presentation">
                常用推荐
              </div>
              {visiblePresets.map(renderOption)}
            </>
          )}
          {visibleLocal.length > 0 && (
            <>
              <div className="font-picker-group-label" role="presentation">
                本机已安装字体 ({visibleLocal.length})
              </div>
              {visibleLocal.map(renderOption)}
            </>
          )}
          {totalVisible === 0 && (
            <div className="font-picker-empty" role="presentation">
              {loading ? '正在扫描本机字体…' : '未找到匹配的字体'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
