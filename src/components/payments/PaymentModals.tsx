import { useState, type ReactNode } from 'react'
import {
  BillFormModal,
  CardFormModal,
  EventFormModal,
  MarkPaidModal,
  OccurrenceModal,
  RecurringFormModal,
} from '../forms/PaymentForms'
import { PaymentItemDialog, type PaymentModalTarget } from './PaymentItemDialog'

export type { PaymentModalTarget } from './PaymentItemDialog'

/** One place that opens any payment-related modal (used by Dashboard and Payments). */
export function usePaymentModals(): { open: (target: PaymentModalTarget) => void; element: ReactNode } {
  const [target, setTarget] = useState<PaymentModalTarget | null>(null)
  const close = () => setTarget(null)
  let element: ReactNode = null
  if (target) {
    switch (target.kind) {
      case 'card':
        element = <CardFormModal card={target.card} onClose={close} />
        break
      case 'bill':
        element = <BillFormModal bill={target.bill} preset={target.preset} onClose={close} />
        break
      case 'rule':
        element = <RecurringFormModal rule={target.rule} onClose={close} />
        break
      case 'event':
        element = <EventFormModal event={target.event} direction={target.direction} onClose={close} />
        break
      case 'occurrence':
        element = <OccurrenceModal rule={target.rule} originalDate={target.originalDate} onClose={close} />
        break
      case 'markPaid':
        element = <MarkPaidModal item={target.item} onClose={close} />
        break
      case 'item':
        element = <PaymentItemDialog item={target.item} onClose={close} onOpen={setTarget} />
        break
    }
  }
  return { open: setTarget, element }
}
