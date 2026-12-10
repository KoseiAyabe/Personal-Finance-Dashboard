import { CheckCircle2, FilePlus2, Pencil, Repeat, Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ISODate } from '../../domain/dates'
import type { PaymentItem } from '../../domain/items'
import { parseOccurrenceKey } from '../../domain/recurrence'
import type { Card, CardBill, EventDirection, RecurringPayment, ScheduledEvent } from '../../domain/schema'
import { useFormat } from '../../hooks/useFormat'
import { CERTAINTY_LABELS, DIRECTION_LABELS, FREQUENCY_LABELS } from '../../i18n/ja'
import { useFinanceData } from '../../state/financeContext'
import type { BillPreset } from '../forms/PaymentForms'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { CardChargeTag, ItemStatusBadge } from '../ui/Status'

export type PaymentModalTarget =
  | { kind: 'card'; card?: Card }
  | { kind: 'bill'; bill?: CardBill; preset?: BillPreset }
  | { kind: 'rule'; rule?: RecurringPayment }
  | { kind: 'event'; event?: ScheduledEvent; direction?: EventDirection }
  | { kind: 'occurrence'; rule: RecurringPayment; originalDate: ISODate }
  | { kind: 'item'; item: PaymentItem }
  | { kind: 'markPaid'; item: PaymentItem }

/** Read-only details of one payment item, with the actions that apply to it. */
export function PaymentItemDialog({ item, onClose, onOpen }: { item: PaymentItem; onClose: () => void; onOpen: (t: PaymentModalTarget) => void }) {
  const data = useFinanceData()
  const f = useFormat()
  const account = data.accounts.find((a) => a.id === item.accountId)
  const toAccount = data.accounts.find((a) => a.id === item.toAccountId)
  const card = data.cards.find((c) => c.id === item.cardId)
  const rule = item.ruleId ? data.recurringPayments.find((r) => r.id === item.ruleId) : undefined
  const bill = item.billId ? data.cardBills.find((b) => b.id === item.billId) : undefined
  const event = item.eventId ? data.scheduledEvents.find((e) => e.id === item.eventId) : undefined
  const outstanding = item.status !== 'paid' && item.status !== 'cancelled'
  const originalDate = item.originalDate ?? (item.occurrenceKey ? parseOccurrenceKey(item.occurrenceKey)?.date : undefined)

  const actions: ReactNode[] = []
  if (item.source === 'bill' && bill) {
    actions.push(
      <Button key="edit" icon={Pencil} onClick={() => onOpen({ kind: 'bill', bill })}>
        請求を編集
      </Button>,
    )
  }
  if (item.source === 'estimatedBill' && item.cardId && item.billingMonth) {
    actions.push(
      <Button
        key="register"
        variant="primary"
        icon={FilePlus2}
        onClick={() => onOpen({ kind: 'bill', preset: { cardId: item.cardId ?? '', billingMonth: item.billingMonth ?? '', amountMinor: item.amountMinor } })}
      >
        請求を登録
      </Button>,
    )
  }
  if (rule && originalDate && (item.source === 'recurring' || item.occurrenceKey)) {
    actions.push(
      <Button key="occ" icon={Repeat} onClick={() => onOpen({ kind: 'occurrence', rule, originalDate })}>
        この回を変更
      </Button>,
      <Button key="rule" variant="ghost" icon={Settings2} onClick={() => onOpen({ kind: 'rule', rule })}>
        定期の予定の設定
      </Button>,
    )
  } else if (item.source === 'event' && event) {
    actions.push(
      <Button key="edit" icon={Pencil} onClick={() => onOpen({ kind: 'event', event })}>
        単発の予定を編集
      </Button>,
    )
  }
  if (outstanding && item.amountMinor !== null && !item.isCardCharge && item.source !== 'estimatedBill') {
    actions.push(
      <Button key="paid" variant="primary" icon={CheckCircle2} onClick={() => onOpen({ kind: 'markPaid', item })}>
        {item.direction === 'income' ? '入金済みにする' : item.direction === 'transfer' ? '振替済みにする' : '支払済みにする'}
      </Button>,
    )
  }

  const rows: [string, ReactNode][] = [
    ['日付', `${f.date(item.date)}${originalDate && originalDate !== item.date ? ` (元の予定: ${f.date(originalDate, 'short')})` : ''}`],
    [
      '金額',
      <span key="amount">
        {f.maybeMoney(item.amountMinor, item.currency)} <span className="muted">({CERTAINTY_LABELS[item.certainty]})</span>
      </span>,
    ],
    ['種類', DIRECTION_LABELS[item.direction]],
    ['状態', <ItemStatusBadge key="status" status={item.status} direction={item.direction} />],
  ]
  if (item.isCardCharge) rows.push(['支払い方法', <span key="card">{card?.name ?? 'カード'} <CardChargeTag /></span>])
  else if (account) rows.push([item.direction === 'transfer' ? '振替元' : item.direction === 'income' ? '入金先' : '引き落とし口座', account.name])
  if (toAccount) rows.push(['振替先', toAccount.name])
  if (card && !item.isCardCharge) rows.push(['カード', card.name])
  if (item.billingMonth) rows.push(['締め月', f.month(item.billingMonth)])
  if (rule) rows.push(['繰り返し', `${FREQUENCY_LABELS[rule.frequency]}${rule.endDate ? ` (${f.date(rule.endDate, 'short')} まで)` : ''}`])
  if (item.paidDate) rows.push(['完了日', f.date(item.paidDate)])
  const note = bill?.note ?? event?.note
  if (note) rows.push(['メモ', note])

  return (
    <Modal open size="sm" title={item.name} onClose={onClose} footer={<div className="modal-actions-wrap">{actions}</div>}>
      {item.source === 'estimatedBill' ? (
        <p className="notice notice-info">
          カード払いの定期支出 {item.estimateChargeCount} 件から推定した金額です。その他のカード利用は含まれません。明細が確定したら請求を登録してください。
        </p>
      ) : null}
      {item.isCardCharge ? (
        <p className="notice notice-info">カードでの支払いです。銀行口座からは、カードの請求としてまとめて引き落とされます。</p>
      ) : null}
      <dl className="detail-list">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  )
}
