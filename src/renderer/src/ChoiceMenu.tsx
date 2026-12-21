import { useRef, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export function ChoiceMenu<T extends string>({
  name,
  label,
  value,
  options,
  change,
  children,
  title,
}: {
  name: string
  label: string
  value: T
  options: { value: T; content: ReactNode }[]
  change: (value: T) => void
  children: ReactNode
  title?: string
}) {
  const popup = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function focusItem(index: number) {
    const options = popup.current!.querySelectorAll('button')
    const item = options[(index + options.length) % options.length]
    item.focus({ preventScroll: true })
    item.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div className={name + '-tool'}>
      <button
        ref={trigger}
        aria-label={label}
        aria-haspopup="menu"
        title={title}
        popoverTarget={name + '-menu'}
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
        id={name + '-menu'}
        className={'choice-menu ' + name + '-menu'}
        popover="auto"
        role="menu"
        aria-label={label}
        onToggle={(e) => {
          if (e.newState === 'open') focusItem(options.findIndex((o) => o.value === value))
        }}
        onBlur={(e) => {
          if (e.relatedTarget !== trigger.current && !e.currentTarget.contains(e.relatedTarget))
            e.currentTarget.hidePopover()
        }}
      >
        {options.map(({ value: option, content }, i) => (
          <button
            key={option}
            role="menuitemradio"
            tabIndex={-1}
            aria-checked={value === option}
            onClick={() => {
              popup.current?.hidePopover()
              trigger.current?.focus({ preventScroll: true })
              change(option)
            }}
            onKeyDown={(e) => {
              if (e.altKey || e.ctrlKey || e.metaKey) return
              const target = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: options.length - 1 }
              if (Object.hasOwn(target, e.key)) {
                e.preventDefault()
                focusItem(target[e.key as keyof typeof target])
              } else if (e.key === 'Escape' || e.key === 'Tab') {
                popup.current?.hidePopover()
                trigger.current?.focus({ preventScroll: true })
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                }
              }
            }}
          >
            {content}
            {value === option && <Check aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  )
}
