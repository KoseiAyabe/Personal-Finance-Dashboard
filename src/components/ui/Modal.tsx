import { X } from 'lucide-react'
import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react'

interface ModalProps {
  open: boolean
  title: string
  description?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** When provided, the body and footer are wrapped in a <form>. */
  onSubmit?: () => void
  size?: 'sm' | 'md' | 'lg'
}

/** Accessible modal built on the native <dialog> element (focus trap and Esc handling included). */
export function Modal({ open, title, description, onClose, children, footer, onSubmit, size = 'md' }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const content = (
    <>
      <div className="modal-body">{children}</div>
      {footer ? <footer className="modal-footer">{footer}</footer> : null}
    </>
  )

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit?.()
  }

  return (
    <dialog
      ref={ref}
      className={`modal modal-${size}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      {open ? (
        <div className="modal-frame">
          <header className="modal-header">
            <div>
              <h2 id={titleId}>{title}</h2>
              {description ? <p className="modal-description">{description}</p> : null}
            </div>
            <button type="button" className="icon-button" aria-label="閉じる" onClick={onClose}>
              <X size={18} aria-hidden />
            </button>
          </header>
          {onSubmit ? (
            <form className="modal-form" onSubmit={handleSubmit} noValidate>
              {content}
            </form>
          ) : (
            content
          )}
        </div>
      ) : null}
    </dialog>
  )
}
