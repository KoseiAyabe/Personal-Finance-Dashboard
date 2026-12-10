import { Archive, ArchiveRestore, CheckCircle2, CreditCard, Info, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { estimatedCardBills, hasClosingMapping, unmappedCardCharges } from '../../domain/billing'
import { addDays } from '../../domain/dates'
import { billItem } from '../../domain/items'
import { deleteBill, deleteCard, setCardArchived } from '../../domain/mutations'
import type { Card } from '../../domain/schema'
import { useFormat } from '../../hooks/useFormat'
import { useToday } from '../../hooks/useToday'
import { useFinance, useFinanceData } from '../../state/financeContext'
import { Button, IconButton } from '../ui/Button'
import { useFeedback } from '../ui/feedbackContext'
import { EmptyState } from '../ui/Panel'
import { ItemStatusBadge, Tag } from '../ui/Status'
import type { PaymentModalTarget } from './PaymentModals'

function dayLabel(d: number): string {
  return d === 31 ? '末日' : `${d}日`
}

function scheduleLabel(card: Card): string {
  const offset = ['当月', '翌月', '翌々月', '3か月後'][card.paymentMonthOffset] ?? `${card.paymentMonthOffset}か月後`
  return `${card.closingDay ? `${dayLabel(card.closingDay)}締め` : '締め日未設定'} · ${offset}${dayLabel(card.paymentDay)}払い`
}

export function CardsPanel({ open }: { open: (target: PaymentModalTarget) => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const { confirm } = useFeedback()
  const today = useToday()
  const f = useFormat()
  const [showArchived, setShowArchived] = useState(false)
  const horizon = addDays(today, 62)
  const estimates = useMemo(() => estimatedCardBills(data, today, horizon), [data, today, horizon])
  const unmapped = useMemo(() => unmappedCardCharges(data, today, addDays(today, 31)), [data, today])
  const accounts = new Map(data.accounts.map((a) => [a.id, a]))
  const cards = data.cards.filter((c) => showArchived || !c.archived)

  if (data.cards.length === 0) {
    return (
      <section className="panel">
        <EmptyState
          icon={CreditCard}
          title="カードが登録されていません"
          action={
            <Button variant="primary" icon={Plus} onClick={() => open({ kind: 'card' })} disabled={data.accounts.length === 0}>
              カードを追加
            </Button>
          }
        >
          カード名・引き落とし口座・締め日・支払日を登録すると、請求の管理と資金チェックができます。
        </EmptyState>
      </section>
    )
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <Button variant="primary" icon={Plus} onClick={() => open({ kind: 'card' })}>
          カードを追加
        </Button>
        {data.cards.some((c) => c.archived) ? (
          <button type="button" className="link-button" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? 'アーカイブ済みを隠す' : 'アーカイブ済みも表示'}
          </button>
        ) : null}
      </div>
      {cards.map((card) => {
        const bills = data.cardBills
          .filter((b) => b.cardId === card.id)
          .toSorted((a, b) => b.billingMonth.localeCompare(a.billingMonth))
        const visibleBills = bills.filter((b, i) => i < 6 || (b.status !== 'paid' && b.status !== 'cancelled'))
        const cardEstimates = estimates.filter((e) => e.cardId === card.id)
        const cardUnmapped = unmapped.filter((i) => i.cardId === card.id)
        const account = accounts.get(card.paymentAccountId)
        const removable = bills.length === 0 && !data.recurringPayments.some((r) => r.cardId === card.id)
        return (
          <section key={card.id} className={`panel card-panel${card.archived ? ' is-archived' : ''}`}>
            <header className="panel-header">
              <div className="panel-heading">
                <h2 className="panel-title">
                  <CreditCard size={17} aria-hidden /> {card.name} {card.archived ? <Tag>アーカイブ</Tag> : null}
                </h2>
                <p className="panel-subtitle">
                  {scheduleLabel(card)} · 引き落とし: {account?.name ?? '不明'} ({card.currency})
                </p>
              </div>
              <div className="panel-actions">
                {!card.archived ? (
                  <Button size="sm" icon={Plus} onClick={() => open({ kind: 'bill', preset: { cardId: card.id, billingMonth: today.slice(0, 7) } })}>
                    請求を追加
                  </Button>
                ) : null}
                <IconButton icon={Pencil} label={`${card.name} を編集`} onClick={() => open({ kind: 'card', card })} />
                <IconButton
                  icon={card.archived ? ArchiveRestore : Archive}
                  label={card.archived ? '元に戻す' : 'アーカイブ'}
                  onClick={() => update((d) => setCardArchived(d, card.id, !card.archived))}
                />
                {removable ? (
                  <IconButton
                    icon={Trash2}
                    label={`${card.name} を削除`}
                    onClick={async () => {
                      const ok = await confirm({ title: `「${card.name}」を削除しますか？`, confirmLabel: '削除', tone: 'danger' })
                      if (ok) update((d) => deleteCard(d, card.id))
                    }}
                  />
                ) : null}
              </div>
            </header>
            <div className="panel-body flush">
              {!hasClosingMapping(card) && cardUnmapped.length > 0 ? (
                <p className="notice notice-warn inset">
                  <Info size={15} aria-hidden /> 締め日が未設定のため、このカードの定期支払い ({cardUnmapped.length} 件/30日) から請求額を推定していません。明細が確定したら請求を登録してください。
                </p>
              ) : null}
              {cardEstimates.length > 0 ? (
                <ul className="estimate-list">
                  {cardEstimates.map((estimate) => (
                    <li key={estimate.key}>
                      <span>
                        <Tag tone="info">推定</Tag> {f.month(estimate.billingMonth ?? '')}締め · {f.date(estimate.date, 'short')} 引き落とし予定
                      </span>
                      <span className="num">≈ {f.maybeMoney(estimate.amountMinor, estimate.currency)}</span>
                      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'item', item: estimate })}>
                        請求を登録
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {visibleBills.length === 0 ? (
                <p className="muted inset">請求はまだありません。</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">締め月</th>
                        <th scope="col">引き落とし日</th>
                        <th scope="col" className="num">
                          金額
                        </th>
                        <th scope="col">状態</th>
                        <th scope="col" className="col-actions">
                          <span className="visually-hidden">操作</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleBills.map((bill) => {
                        const outstanding = bill.status === 'estimated' || bill.status === 'confirmed'
                        const overdue = outstanding && bill.dueDate < today
                        return (
                          <tr key={bill.id}>
                            <th scope="row">{f.month(bill.billingMonth)}</th>
                            <td>
                              {f.date(bill.dueDate, 'short')}
                              {overdue ? <Tag tone="danger">期限超過</Tag> : null}
                              {bill.paidDate ? <span className="cell-sub">支払 {f.date(bill.paidDate, 'short')}</span> : null}
                            </td>
                            <td className="num">{f.maybeMoney(bill.amountMinor, bill.currency)}</td>
                            <td>
                              <ItemStatusBadge status={bill.status} direction="expense" />
                            </td>
                            <td className="row-actions">
                              {outstanding && bill.amountMinor !== null ? (
                                <IconButton icon={CheckCircle2} label="支払済みにする" onClick={() => open({ kind: 'markPaid', item: billItem(bill, card) })} />
                              ) : null}
                              <IconButton icon={Pencil} label="請求を編集" onClick={() => open({ kind: 'bill', bill })} />
                              <IconButton
                                icon={Trash2}
                                label="請求を削除"
                                onClick={async () => {
                                  const ok = await confirm({
                                    title: `${f.month(bill.billingMonth)}締めの請求を削除しますか？`,
                                    message: '請求がない月は「取消」にしておくと、推定額が再表示されません。',
                                    confirmLabel: '削除',
                                    tone: 'danger',
                                  })
                                  if (ok) update((d) => deleteBill(d, bill.id))
                                }}
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
