import { useId, useRef, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export function ChoiceMenu<T extends string>({
  name,
  label,
  value,
  options,
  change,
  children,
  title,
  disabled,
  renderAction,
}: {
  name: string
  label: string
  value: T
  options: { value: T; content: ReactNode }[]
  change: (value: T) => void
  children: ReactNode
  title?: string
  disabled?: boolean
  renderAction?: (value: T, close: () => void) => ReactNode
}) {
  const stableId = 'choice-' + useId().replace(/[^a-z0-9_-]/gi, '-')
  const popoverId = stableId + '-menu'
  const anchorName = '--' + stableId
  const popup = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function hidePopup() {
    if (popup.current?.matches(':popover-open')) popup.current.hidePopover()
  }
  function close() {
    hidePopup()
    trigger.current?.focus({ preventScroll: true })
  }
  function focusItem(index: number) {
    const options = popup.current!.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')
    if (!options.length) return
    const item = options[(index + options.length) % options.length]
    item.focus({ preventScroll: true })
    item.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div className={name + '-tool'}>
      <button
        ref={trigger}
        type="button"
        disabled={disabled || !options.length}
        style={{ anchorName }}
        aria-label={label}
        aria-haspopup="menu"
        title={title}
        popoverTarget={popoverId}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            popup.current?.showPopover()
          }
        }}
      >
        {children}
      </button>
      <div
        ref={popup}
        style={{ positionAnchor: anchorName }}
        id={popoverId}
        className={'choice-menu ' + name + '-menu'}
        popover="auto"
        role="menu"
        aria-label={label}
        onToggle={(e) => {
          if (e.newState === 'open') focusItem(Math.max(0, options.findIndex((o) => o.value === value)))
        }}
        onBlur={(e) => {
          if (e.relatedTarget !== trigger.current && !e.currentTarget.contains(e.relatedTarget))
            hidePopup()
        }}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return
          const row = (e.target as HTMLElement).closest('[data-choice]')
          if (!row) return
          const i = Number(row.getAttribute('data-choice'))
          const target = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: options.length - 1 }
          if (Object.hasOwn(target, e.key)) {
            e.preventDefault()
            focusItem(target[e.key as keyof typeof target])
          } else if (renderAction && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
            e.preventDefault()
            row.querySelector<HTMLButtonElement>(e.key === 'ArrowRight' ? '[role=menuitem]' : '[role=menuitemradio]')?.focus()
          } else if (e.key === 'Escape' || e.key === 'Tab') {
            close()
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
            }
          }
        }}
      >
        {options.map(({ value: option, content }, i) => {
          const choice = (
            <button
              type="button"
              key={option}
              data-choice={renderAction ? undefined : i}
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={value === option}
              onClick={() => {
                close()
                change(option)
              }}
            >
              {content}
              {value === option && <Check className="choice-check" aria-hidden="true" />}
            </button>
          )
          return renderAction ? (
            <div key={option} data-choice={i} className="choice-row" role="none">
              {choice}
              {renderAction(option, close)}
            </div>
          ) : choice
        })}
      </div>
    </div>
  )
}
