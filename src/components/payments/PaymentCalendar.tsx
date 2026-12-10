import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  addMonthsToMonth,
  daysInMonth,
  firstDayOfMonth,
  lastDayOfMonth,
  monthOf,
  parseISOMonth,
  toISODate,
  weekdayOf,
  type ISODate,
} from '../../domain/dates'
import type { PaymentItem } from '../../domain/items'
import { listPaymentItems } from '../../domain/payments'
import { useFormat } from '../../hooks/useFormat'
import { useToday } from '../../hooks/useToday'
import { useFinanceData } from '../../state/financeContext'
import { IconButton } from '../ui/Button'
import { Checkbox } from '../ui/fields'
import { ItemRow } from './ItemRow'

const WEEKDAYS = ['月', '火', '水', '木', '金', '土', '日']

interface Props {
  onOpen: (item: PaymentItem) => void
  shortageKeys: Set<string>
}

export function PaymentCalendar({ onOpen, shortageKeys }: Props) {
  const data = useFinanceData()
  const today = useToday()
  const f = useFormat()
  const [month, setMonth] = useState(monthOf(today))
  const [selected, setSelected] = useState<ISODate | null>(null)
  const [includeCardCharges, setIncludeCardCharges] = useState(false)

  const items = useMemo(
    () => listPaymentItems(data, firstDayOfMonth(month), lastDayOfMonth(month)).filter((item) => includeCardCharges || !item.isCardCharge),
    [data, month, includeCardCharges],
  )
  const byDate = useMemo(() => {
    const map = new Map<ISODate, PaymentItem[]>()
    for (const item of items) map.set(item.date, [...(map.get(item.date) ?? []), item])
    return map
  }, [items])

  const { year, month: m } = parseISOMonth(month)
  const lead = (weekdayOf(firstDayOfMonth(month)) + 6) % 7
  const total = daysInMonth(year, m)
  const cells: (ISODate | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: total }, (_, i) => toISODate(year, m, i + 1)),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const listItems = selected ? (byDate.get(selected) ?? []) : items
  const changeMonth = (delta: number) => {
    setMonth((current) => addMonthsToMonth(current, delta))
    setSelected(null)
  }

  return (
    <section className="panel calendar-panel">
      <header className="calendar-head">
        <div className="calendar-nav">
          <IconButton icon={ChevronLeft} label="前の月" onClick={() => changeMonth(-1)} />
          <h2>{f.month(month)}</h2>
          <IconButton icon={ChevronRight} label="次の月" onClick={() => changeMonth(1)} />
          {month !== monthOf(today) ? (
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setMonth(monthOf(today))
                setSelected(null)
              }}
            >
              今月
            </button>
          ) : null}
        </div>
        <Checkbox checked={includeCardCharges} onChange={setIncludeCardCharges} label="カード利用も表示" />
      </header>

      <div className="calendar-grid" role="grid" aria-label={`${f.month(month)}の支払い`}>
        {WEEKDAYS.map((label, i) => (
          <div key={label} className={`calendar-weekday${i >= 5 ? ' weekend' : ''}`} role="columnheader">
            {label}
          </div>
        ))}
        {cells.map((date, index) => {
          if (!date) return <div key={`empty-${index}`} className="calendar-day is-empty" aria-hidden />
          const dayItems = byDate.get(date) ?? []
          const shortage = dayItems.some((item) => shortageKeys.has(item.key))
          const label = `${f.date(date)}: ${dayItems.length}件${shortage ? '、残高不足あり' : ''}`
          return (
            <button
              key={date}
              type="button"
              role="gridcell"
              aria-label={label}
              aria-pressed={selected === date}
              className={[
                'calendar-day',
                date === today ? 'is-today' : '',
                selected === date ? 'is-selected' : '',
                dayItems.length > 0 ? 'has-items' : '',
                shortage ? 'has-shortage' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => setSelected((current) => (current === date ? null : date))}
            >
              <span className="day-number">
                {Number(date.slice(8))}
                {shortage ? <AlertTriangle size={12} aria-hidden className="day-alert" /> : null}
              </span>
              <span className="day-chips">
                {dayItems.slice(0, 2).map((item) => (
                  <span key={item.key} className={`day-chip dir-${item.direction}${item.status === 'cancelled' ? ' cancelled' : ''}${item.certainty !== 'confirmed' ? ' uncertain' : ''}`}>
                    <span className="day-chip-name">{item.name}</span>
                  </span>
                ))}
                {dayItems.length > 2 ? <span className="day-more">+{dayItems.length - 2}</span> : null}
              </span>
              <span className="day-dots" aria-hidden>
                {dayItems.slice(0, 4).map((item) => (
                  <span key={item.key} className={`day-dot dir-${item.direction}${item.certainty !== 'confirmed' ? ' uncertain' : ''}`} />
                ))}
              </span>
            </button>
          )
        })}
      </div>

      <div className="calendar-list">
        <h3 className="calendar-list-title">
          {selected ? f.date(selected) : `${f.month(month)}の予定`} <span className="count">{listItems.length}</span>
          {selected ? (
            <button type="button" className="link-button" onClick={() => setSelected(null)}>
              月全体を表示
            </button>
          ) : null}
        </h3>
        {listItems.length === 0 ? (
          <p className="muted">予定はありません。</p>
        ) : (
          <ul className="item-list">
            {listItems.map((item) => (
              <ItemRow key={item.key} item={item} onClick={() => onOpen(item)} shortage={shortageKeys.has(item.key)} />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
