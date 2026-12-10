import { createContext, useContext, type ReactNode } from 'react'

export type ToastTone = 'success' | 'error' | 'info'

export interface Toast {
  id: number
  tone: ToastTone
  title: string
  message?: string
  action?: { label: string; onClick: () => void }
}

export interface ConfirmOptions {
  title: string
  message?: ReactNode
  details?: string[]
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'default' | 'danger'
  /** Alert mode: only one button. */
  alert?: boolean
}

export interface FeedbackContextValue {
  toast: (toast: Omit<Toast, 'id'>) => void
  confirm: (options: ConfirmOptions) => Promise<boolean>
}

export const FeedbackContext = createContext<FeedbackContextValue | null>(null)

export function useFeedback(): FeedbackContextValue {
  const value = useContext(FeedbackContext)
  if (!value) throw new Error('useFeedback must be used within FeedbackProvider')
  return value
}
