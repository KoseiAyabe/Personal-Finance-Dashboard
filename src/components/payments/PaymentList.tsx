import { AlertTriangle, ListX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { addDays } from '../../domain/dates'
import type { ItemStatus, PaymentItem } from '../../domain/items'
import { filterItems, listPaymentItems } from '../../domain/payments'
import { useFormat } from '../../hooks/useFormat'
import { useToday } from '../../hooks/useToday'
import { CERTAINTY_LABELS } from '../../i18n/ja'
import { useFinanceData } from '../../state/financeContext'
import { Checkbox, Field, Select, TextInput } from '../ui/fields'
import { EmptyState } from '../ui/Panel'
import { CardChargeTag, ItemStatusBadge } from '../ui/Status'
import { itemTarget, useNames } from './paymentHelpers'

const STATUS_FILTERS: { value: string; label: string; statuses?: ItemStatus[] }[] = [
  { value: 'outstanding', label: '未完了のみ', statuses: ['scheduled', 'estimated', 'planned', 'confirmed'] },
  { value: 'all', label: 'すべて' },
  { value: 'confirmed', label: '確定', statuses: ['confirmed'] },
  { value: 'estimated', label: '見込み・予定', statuses: ['estimated', 'planned'] },
  { value: 'scheduled', label: '定期', statuses: ['scheduled'] },
  { value: 'paid', label: '完了済み', statuses: ['paid'] },
  { value: 'cancelled', label: '取消', statuses: ['cancelled'] },
]

/** Accessible, sortable-by-date list with account, date range and status filters. */
export function PaymentList({ onOpen, shortageKeys }: { onOpen: (item: PaymentItem) => void; shortageKeys: Set<string> }) {
  const data = useFinanceData()
  const today = useToday()
  const f = useFormat()
  const names = useNames()
  const [accountId, setAccountId] = useState('')
  const [statusFilter, setStatusFilter] = useState('outstanding')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(addDays(today, 60))
  const [includeCardCharges, setIncludeCardCharges] = useState(false)

  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to
  const items = useMemo(() => {
    if (!validRange) return []
    const statuses = STATUS_FILTERS.find((s) => s.value === statusFilter)?.statuses
    return filterItems(listPaymentItems(data, from, to), { accountId: accountId || undefined, statuses, includeCardCharges })
  }, [data, from, to, accountId, statusFilter, includeCardCharges, validRange])

  return (
    <section className="panel">
      <div className="filter-row">
        <Field label="口座">
          {(props) => (
            <Select {...props} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">すべての口座</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.archived ? ' (アーカイブ)' : ''}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="開始日">{(props) => <TextInput {...props} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label="終了日" error={validRange ? null : '期間を確認してください'}>
          {(props) => <TextInput {...props} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}
        </Field>
        <Field label="状態">
          {(props) => (
            <Select {...props} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              {STATUS_FILTERS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="filter-check">
          <Checkbox checked={includeCardCharges} onChange={setIncludeCardCharges} label="カード利用も表示" />
        </div>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={ListX} title="該当する予定はありません">
          期間や絞り込み条件を変更してください。
        </EmptyState>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">支払い予定の一覧 (日付順)</caption>
            <thead>
              <tr>
                <th scope="col">日付</th>
                <th scope="col">内容</th>
                <th scope="col" className="hide-sm">
                  口座・カード
                </th>
                <th scope="col">状態</th>
                <th scope="col" className="num">
                  金額
                </th>
                <th scope="col" className="hide-sm">
                  資金
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.key} className={`clickable${item.status === 'cancelled' ? ' is-cancelled' : ''}`} onClick={() => onOpen(item)}>
                  <td className="nowrap">{f.date(item.date, 'monthDay')}</td>
                  <th scope="row">
                    <button type="button" className="row-link" onClick={(e) => {
                      e.stopPropagation()
                      onOpen(item)
                    }}>
                      {item.name}
                    </button>
                    {item.isCardCharge ? <CardChargeTag /> : null}
                  </th>
                  <td className="hide-sm muted">{itemTarget(item, names)}</td>
                  <td>
                    <ItemStatusBadge status={item.status} direction={item.direction} />
                  </td>
                  <td className="num">
                    <span className="cell-main">{f.maybeMoney(item.amountMinor, item.currency)}</span>
                    <span className="cell-sub">{CERTAINTY_LABELS[item.certainty]}</span>
                  </td>
                  <td className="hide-sm">
                    {shortageKeys.has(item.key) ? (
                      <span className="shortage-flag">
                        <AlertTriangle size={13} aria-hidden />
                        残高不足
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
