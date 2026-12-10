import { AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CircleHelp } from 'lucide-react'
import type { PaymentItem } from '../../domain/items'
import { useFormat } from '../../hooks/useFormat'
import { CardChargeTag, ItemStatusBadge, Tag } from '../ui/Status'
import { itemTarget, useNames } from './paymentHelpers'

const DIRECTION_ICONS = { income: ArrowDownLeft, expense: ArrowUpRight, transfer: ArrowLeftRight }

interface ItemRowProps {
  item: PaymentItem
  onClick?: () => void
  /** Projected balance after this item's day went below zero. */
  shortage?: boolean
  showDate?: boolean
}

export function ItemRow({ item, onClick, shortage, showDate = true }: ItemRowProps) {
  const f = useFormat()
  const names = useNames()
  const Icon = DIRECTION_ICONS[item.direction]
  const sign = item.direction === 'income' ? '+' : item.direction === 'expense' ? '−' : ''
  return (
    <li className={`item-row${item.status === 'cancelled' ? ' is-cancelled' : ''}`}>
      <button type="button" className="item-button" onClick={onClick}>
        {showDate ? (
          <span className="item-date">
            <span className="item-date-day">{f.date(item.date, 'monthDay')}</span>
          </span>
        ) : null}
        <span className={`item-icon dir-${item.direction}`} aria-hidden>
          <Icon size={15} />
        </span>
        <span className="item-main">
          <span className="item-name">{item.name}</span>
          <span className="item-meta">
            <span className="item-target">{itemTarget(item, names)}</span>
            <ItemStatusBadge status={item.status} direction={item.direction} />
            {item.isCardCharge ? <CardChargeTag /> : null}
            {item.source === 'estimatedBill' ? <Tag tone="info">推定</Tag> : null}
          </span>
        </span>
        <span className="item-amount">
          {item.amountMinor === null ? (
            <span className="unknown-amount">
              <CircleHelp size={14} aria-hidden />
              未確定
            </span>
          ) : (
            <span className={item.certainty === 'estimated' ? 'estimated-amount' : undefined}>
              {item.certainty === 'estimated' ? '≈ ' : ''}
              {sign}
              {f.money(item.amountMinor, item.currency)}
            </span>
          )}
          {shortage ? (
            <span className="shortage-flag">
              <AlertTriangle size={13} aria-hidden />
              残高不足
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
}
