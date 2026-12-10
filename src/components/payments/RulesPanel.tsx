import { CalendarPlus, Pause, Pencil, Play, Plus, Repeat, RotateCcw, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import { eventItem, ruleMap } from '../../domain/items'
import { deleteEvent, deleteRule, restoreOccurrence, saveRule } from '../../domain/mutations'
import { nextOccurrence, parseOccurrenceKey } from '../../domain/recurrence'
import { useFormat } from '../../hooks/useFormat'
import { useToday } from '../../hooks/useToday'
import { DIRECTION_LABELS, FREQUENCY_LABELS } from '../../i18n/ja'
import { useFinance, useFinanceData } from '../../state/financeContext'
import { Button, IconButton } from '../ui/Button'
import { useFeedback } from '../ui/feedbackContext'
import { EmptyState } from '../ui/Panel'
import { ItemStatusBadge, Tag } from '../ui/Status'
import type { PaymentModalTarget } from './PaymentModals'

export function RecurringPanel({ open }: { open: (target: PaymentModalTarget) => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const { confirm, toast } = useFeedback()
  const today = useToday()
  const f = useFormat()
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
  const cards = new Map(data.cards.map((c) => [c.id, c.name]))
  const rules = data.recurringPayments.toSorted(
    (a, b) => Number(b.active) - Number(a.active) || a.direction.localeCompare(b.direction) || a.name.localeCompare(b.name),
  )

  return (
    <section className="panel">
      <header className="panel-header">
        <div className="panel-heading">
          <h2 className="panel-title">定期の予定</h2>
          <p className="panel-subtitle">家賃、サブスク、分割払い、年会費、給与、口座間の振替など。月末日は短い月では月末に調整されます。</p>
        </div>
        <div className="panel-actions">
          <Button variant="primary" icon={Plus} onClick={() => open({ kind: 'rule' })} disabled={data.accounts.length === 0}>
            追加
          </Button>
        </div>
      </header>
      <div className="panel-body flush">
        {rules.length === 0 ? (
          <EmptyState icon={Repeat} title="定期の予定はまだありません">
            繰り返し発生する支出・収入・振替を登録すると、カレンダーと資金チェックに自動で反映されます。
          </EmptyState>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">名前</th>
                  <th scope="col" className="num">
                    金額
                  </th>
                  <th scope="col">繰り返し</th>
                  <th scope="col" className="hide-sm">
                    口座・カード
                  </th>
                  <th scope="col" className="col-actions">
                    <span className="visually-hidden">操作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => {
                  const next = rule.active ? nextOccurrence(rule, today) : null
                  return (
                    <tr key={rule.id} className={rule.active ? undefined : 'row-muted'}>
                      <th scope="row">
                        <span className="cell-main">{rule.name}</span>
                        <span className="cell-sub">
                          {rule.direction === 'income' ? <Tag tone="good">収入</Tag> : rule.direction === 'transfer' ? <Tag>振替</Tag> : null}
                          {rule.direction === 'income' && rule.confirmedIncome ? <Tag tone="info">確定扱い</Tag> : null}
                          {rule.category !== 'other' ? rule.category : ''}
                          {!rule.active ? <Tag>停止中</Tag> : null}
                        </span>
                      </th>
                      <td className="num">{f.money(rule.amountMinor, rule.currency)}</td>
                      <td>
                        <span className="cell-main">{FREQUENCY_LABELS[rule.frequency]}</span>
                        <span className="cell-sub">
                          {next ? `次回 ${f.date(next, 'short')}` : rule.active ? '予定なし (終了)' : ''}
                          {rule.endDate ? ` · ${f.date(rule.endDate, 'short')} まで` : ''}
                        </span>
                      </td>
                      <td className="hide-sm muted">
                        {rule.route === 'card'
                          ? `カード: ${cards.get(rule.cardId ?? '') ?? '不明'}`
                          : rule.direction === 'transfer'
                            ? `${accounts.get(rule.accountId ?? '') ?? '不明'} → ${accounts.get(rule.toAccountId ?? '') ?? '不明'}`
                            : (accounts.get(rule.accountId ?? '') ?? '不明')}
                      </td>
                      <td className="row-actions">
                        <IconButton icon={Pencil} label={`${rule.name} を編集`} onClick={() => open({ kind: 'rule', rule })} />
                        <IconButton
                          icon={rule.active ? Pause : Play}
                          label={rule.active ? '停止' : '再開'}
                          onClick={() => update((d) => saveRule(d, { ...rule, active: !rule.active }))}
                        />
                        <IconButton
                          icon={Trash2}
                          label={`${rule.name} を削除`}
                          onClick={async () => {
                            const ok = await confirm({
                              title: `「${rule.name}」を削除しますか？`,
                              message: '過去分も含めて予定から消えます。終わった支払いは「終了日」を設定する方法もあります。',
                              confirmLabel: '削除',
                              tone: 'danger',
                            })
                            if (ok && update((d) => deleteRule(d, rule.id))) toast({ tone: 'success', title: '削除しました' })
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
}

export function EventsPanel({ open }: { open: (target: PaymentModalTarget) => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const { confirm } = useFeedback()
  const f = useFormat()
  const rules = useMemo(() => ruleMap(data), [data])
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
  const sorted = data.scheduledEvents.toSorted((a, b) => b.dueDate.localeCompare(a.dueDate))
  const standalone = sorted.filter((e) => !e.sourceRuleId)
  const overrides = sorted.filter((e) => e.sourceRuleId)

  return (
    <div className="stack">
      <section className="panel">
        <header className="panel-header">
          <div className="panel-heading">
            <h2 className="panel-title">単発の予定</h2>
            <p className="panel-subtitle">一度きりの支払い・入金・口座間の振替。金額が未定なら空欄にできます。</p>
          </div>
          <div className="panel-actions">
            <Button variant="primary" icon={CalendarPlus} onClick={() => open({ kind: 'event' })} disabled={data.accounts.length === 0}>
              追加
            </Button>
          </div>
        </header>
        <div className="panel-body flush">
          {standalone.length === 0 ? (
            <EmptyState icon={CalendarPlus} title="単発の予定はありません">
              保険料の年払い、臨時の支払い、予定されている入金などを登録できます。
            </EmptyState>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">日付</th>
                    <th scope="col">内容</th>
                    <th scope="col" className="hide-sm">
                      口座
                    </th>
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
                  {standalone.map((event) => (
                    <tr key={event.id}>
                      <td className="nowrap">{f.date(event.dueDate, 'short')}</td>
                      <th scope="row">
                        <span className="cell-main">{event.name}</span>
                        <span className="cell-sub">{DIRECTION_LABELS[event.direction]}</span>
                      </th>
                      <td className="hide-sm muted">
                        {accounts.get(event.accountId)}
                        {event.toAccountId ? ` → ${accounts.get(event.toAccountId) ?? ''}` : ''}
                      </td>
                      <td className="num">{f.maybeMoney(event.amountMinor, event.currency)}</td>
                      <td>
                        <ItemStatusBadge status={event.status} direction={event.direction} />
                      </td>
                      <td className="row-actions">
                        <IconButton icon={Pencil} label={`${event.name} を編集`} onClick={() => open({ kind: 'event', event })} />
                        <IconButton
                          icon={Trash2}
                          label={`${event.name} を削除`}
                          onClick={async () => {
                            const ok = await confirm({ title: `「${event.name}」を削除しますか？`, confirmLabel: '削除', tone: 'danger' })
                            if (ok) update((d) => deleteEvent(d, event.id))
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {overrides.length > 0 ? (
        <section className="panel">
          <header className="panel-header">
            <div className="panel-heading">
              <h2 className="panel-title">定期の予定で個別に変更した回</h2>
              <p className="panel-subtitle">変更・スキップした回は、元の予定の代わりに使われます (重複しません)。</p>
            </div>
          </header>
          <div className="panel-body flush">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">元の日付</th>
                    <th scope="col">内容</th>
                    <th scope="col">変更後</th>
                    <th scope="col" className="col-actions">
                      <span className="visually-hidden">操作</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {overrides.map((event) => {
                    const original = event.occurrenceKey ? parseOccurrenceKey(event.occurrenceKey)?.date : undefined
                    const rule = event.sourceRuleId ? rules.get(event.sourceRuleId) : undefined
                    const item = eventItem(event, rules)
                    return (
                      <tr key={event.id}>
                        <td className="nowrap">{original ? f.date(original, 'short') : '—'}</td>
                        <th scope="row">{event.name}</th>
                        <td>
                          {event.status === 'cancelled' ? (
                            <Tag>スキップ</Tag>
                          ) : (
                            <span>
                              {f.date(event.dueDate, 'short')} · {f.maybeMoney(item.amountMinor, item.currency)}{' '}
                              <ItemStatusBadge status={event.status} direction={event.direction} />
                            </span>
                          )}
                        </td>
                        <td className="row-actions">
                          {rule && original ? (
                            <IconButton icon={Pencil} label="この回を変更" onClick={() => open({ kind: 'occurrence', rule, originalDate: original })} />
                          ) : null}
                          <IconButton
                            icon={RotateCcw}
                            label="元の予定に戻す"
                            onClick={() => {
                              if (event.occurrenceKey) {
                                const key = event.occurrenceKey
                                update((d) => restoreOccurrence(d, key))
                              }
                            }}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  )
}
