import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { FeedbackContext, type ConfirmOptions, type Toast } from './feedbackContext'
import { Modal } from './Modal'

const TOAST_ICONS = { success: CheckCircle2, error: XCircle, info: Info }

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [dialog, setDialog] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((value: boolean) => void) | null>(null)
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), [])

  const toast = useCallback(
    (input: Omit<Toast, 'id'>) => {
      const id = nextId.current++
      setToasts((list) => [...list.slice(-3), { ...input, id }])
      window.setTimeout(() => dismiss(id), input.tone === 'error' ? 9000 : 4500)
    },
    [dismiss],
  )

  const confirm = useCallback((options: ConfirmOptions) => {
    resolver.current?.(false)
    setDialog(options)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const settle = (value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
    setDialog(null)
  }

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm])

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = TOAST_ICONS[t.tone]
          return (
            <div key={t.id} className={`toast toast-${t.tone}`}>
              <Icon size={18} aria-hidden className="toast-icon" />
              <div className="toast-text">
                <strong>{t.title}</strong>
                {t.message ? <span>{t.message}</span> : null}
                {t.action ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      t.action?.onClick()
                      dismiss(t.id)
                    }}
                  >
                    {t.action.label}
                  </button>
                ) : null}
              </div>
              <button type="button" className="icon-button" aria-label="通知を閉じる" onClick={() => dismiss(t.id)}>
                <X size={16} aria-hidden />
              </button>
            </div>
          )
        })}
      </div>
      <Modal
        open={dialog !== null}
        title={dialog?.title ?? ''}
        size="sm"
        onClose={() => settle(false)}
        footer={
          <>
            {!dialog?.alert ? (
              <Button variant="secondary" onClick={() => settle(false)}>
                {dialog?.cancelLabel ?? 'キャンセル'}
              </Button>
            ) : null}
            <Button variant={dialog?.tone === 'danger' ? 'danger' : 'primary'} onClick={() => settle(true)} autoFocus>
              {dialog?.confirmLabel ?? (dialog?.alert ? '閉じる' : 'OK')}
            </Button>
          </>
        }
      >
        <div className="confirm-body">
          {dialog?.tone === 'danger' ? <AlertTriangle className="confirm-icon" size={20} aria-hidden /> : null}
          <div>
            {typeof dialog?.message === 'string' ? <p>{dialog.message}</p> : dialog?.message}
            {dialog?.details && dialog.details.length > 0 ? (
              <ul className="error-details">
                {dialog.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </Modal>
    </FeedbackContext.Provider>
  )
}

