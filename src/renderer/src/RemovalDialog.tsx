import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LoaderCircle, Trash2 } from 'lucide-react'

export function RemovalDialog({
  title,
  action,
  close,
  remove,
  children,
}: {
  title: string
  action: string
  close: () => void
  remove: () => Promise<void>
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function confirm() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await remove()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作未完成，请重试。')
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={ref}
      className="removal-dialog"
      aria-labelledby="removal-title"
      aria-describedby="removal-details"
      onCancel={(e) => (busy ? e.preventDefault() : close())}
    >
      <Trash2 aria-hidden />
      <h2 id="removal-title">{title}</h2>
      <div id="removal-details">{children}</div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button autoFocus disabled={busy} onClick={close}>
          取消
        </button>
        <button disabled={busy} onClick={confirm}>
          {busy && <LoaderCircle className="admin-spin" />}
          {action}
        </button>
      </footer>
    </dialog>
  )
}
