import { Flag, Landmark, Pencil, Plus, Trash2 } from 'lucide-react'
import type { DebtProjection } from '../../domain/debts'
import type { GoalProgress } from '../../domain/goals'
import { deleteDebt, deleteGoal } from '../../domain/mutations'
import type { Debt, Goal } from '../../domain/schema'
import { useFormat } from '../../hooks/useFormat'
import { FREQUENCY_LABELS, GOAL_STATUS } from '../../i18n/ja'
import { useFinance } from '../../state/financeContext'
import { Button, IconButton } from '../ui/Button'
import { useFeedback } from '../ui/feedbackContext'
import { EmptyState, Panel } from '../ui/Panel'
import { Tag, ToneBadge } from '../ui/Status'

export function DebtsPanel({ debts, onEdit }: { debts: DebtProjection[]; onEdit: (debt?: Debt) => void }) {
  const f = useFormat()
  const { update } = useFinance()
  const { confirm } = useFeedback()

  const remove = async (debt: Debt) => {
    const ok = await confirm({
      title: `「${debt.name}」を削除しますか？`,
      message: '紐付いた予定の「負債の返済」設定は解除されます。予定そのものは残ります。',
      confirmLabel: '削除',
      tone: 'danger',
    })
    if (ok) update((d) => deleteDebt(d, debt.id))
  }

  return (
    <Panel
      title="負債"
      subtitle="元本の減り方と完済の見込み。利息は費用として扱います。"
      actions={
        <Button size="sm" icon={Plus} onClick={() => onEdit()}>
          負債を追加
        </Button>
      }
    >
      {debts.length === 0 ? (
        <EmptyState icon={Landmark} title="負債は登録されていません">
          ローン・奨学金・分割払いなどを登録すると、元本の減り方と完済の見込みを表示します。
        </EmptyState>
      ) : (
        <ul className="debt-list">
          {debts.map((projection) => {
            const { debt, rule } = projection
            const end = projection.months.at(-1)
            return (
              <li key={debt.id} className="debt-item">
                <div className="item-head">
                  <div>
                    <strong>{debt.name}</strong>
                    <span className="cell-sub">
                      {f.date(debt.asOfDate)} 時点の元本 {f.money(debt.outstandingPrincipalMinor, debt.currency)}
                      {debt.annualInterestRate !== undefined ? ` · 年利 ${debt.annualInterestRate}%` : ''}
                    </span>
                  </div>
                  <div className="row-actions">
                    <IconButton icon={Pencil} label={`${debt.name} を編集`} onClick={() => onEdit(debt)} />
                    <IconButton icon={Trash2} label={`${debt.name} を削除`} onClick={() => void remove(debt)} />
                  </div>
                </div>
                <dl className="figure-grid">
                  <div>
                    <dt>現在の推定残高</dt>
                    <dd>{f.money(projection.currentMinor, debt.currency)}</dd>
                  </div>
                  <div>
                    <dt>{end ? `${f.month(end.month)}末` : '期間末'}</dt>
                    <dd>{end ? f.money(end.outstandingMinor, debt.currency) : '—'}</dd>
                  </div>
                  <div>
                    <dt>完済の見込み</dt>
                    <dd>
                      {projection.payoffDate
                        ? f.date(projection.payoffDate)
                        : !projection.hasSchedule
                          ? '返済予定なし'
                          : projection.openEnded
                            ? '50年以内には完済しない'
                            : `予定の返済後も ${f.money(projection.remainingAfterScheduleMinor, debt.currency)} 残る`}
                    </dd>
                  </div>
                </dl>
                <p className="cell-sub">
                  {rule ? `返済: ${rule.name} (${FREQUENCY_LABELS[rule.frequency]} ${f.money(rule.amountMinor, rule.currency)})` : '返済の定期支出は未設定 (単発の予定で「負債の返済」を選ぶと反映)'}
                  {debt.targetPayoffDate ? ` · 完済目標 ${f.date(debt.targetPayoffDate)}` : ''}
                </p>
                <span className="tag-row">
                  {projection.interestEstimated ? <Tag tone="info">利息は年利からの推定</Tag> : null}
                  {projection.unknownAmounts ? <Tag tone="warn">金額未確定の返済あり</Tag> : null}
                  {projection.currencyMismatch ? <Tag tone="danger">通貨の異なる返済は計算から除外</Tag> : null}
                  {projection.payments.some((p) => p.overpaid) ? <Tag tone="warn">完済後も返済が続く予定</Tag> : null}
                  {debt.targetPayoffDate && projection.payoffDate && projection.payoffDate > debt.targetPayoffDate ? (
                    <Tag tone="warn">完済目標より遅れる見込み</Tag>
                  ) : null}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

export function GoalsPanel({ goals, onEdit }: { goals: GoalProgress[]; onEdit: (goal?: Goal) => void }) {
  const f = useFormat()
  const { update } = useFinance()
  const { confirm } = useFeedback()

  const remove = async (goal: Goal) => {
    const ok = await confirm({ title: `「${goal.name}」を削除しますか？`, confirmLabel: '削除', tone: 'danger' })
    if (ok) update((d) => deleteGoal(d, goal.id))
  }

  return (
    <Panel
      title="貯蓄の目標"
      subtitle="紐付けた口座の残高だけを進捗に数えます。"
      actions={
        <Button size="sm" icon={Plus} onClick={() => onEdit()}>
          目標を追加
        </Button>
      }
    >
      {goals.length === 0 ? (
        <EmptyState icon={Flag} title="目標は登録されていません">
          旅行資金などの目標額と期日を登録すると、進捗と毎月必要な積立額を表示します。
        </EmptyState>
      ) : (
        <ul className="goal-list">
          {goals.map((progress) => {
            const { goal } = progress
            const status = GOAL_STATUS[progress.status]
            const percent = progress.share === null ? null : Math.round(progress.share * 100)
            return (
              <li key={goal.id} className="goal-item">
                <div className="item-head">
                  <div>
                    <strong>{goal.name}</strong>
                    <span className="cell-sub">
                      {progress.accounts.length > 0 ? progress.accounts.map((a) => a.name).join('、') : '口座が紐付いていません'}
                    </span>
                  </div>
                  <div className="row-actions">
                    <ToneBadge tone={status.tone} label={status.label} size="sm" />
                    <IconButton icon={Pencil} label={`${goal.name} を編集`} onClick={() => onEdit(goal)} />
                    <IconButton icon={Trash2} label={`${goal.name} を削除`} onClick={() => void remove(goal)} />
                  </div>
                </div>
                <div
                  className="meter"
                  role="meter"
                  aria-label={`${goal.name} の進捗`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent ?? 0}
                  aria-valuetext={percent === null ? '算出できません' : `${percent}%`}
                >
                  <div className={`meter-fill${progress.status === 'achieved' ? ' done' : ''}`} style={{ width: `${percent ?? 0}%` }} />
                </div>
                <div className="goal-figures">
                  <span>
                    <strong>{progress.currentMinor === null ? '—' : f.money(progress.currentMinor, goal.currency)}</strong>
                    <span className="muted"> / {f.money(goal.targetMinor, goal.currency)}</span>
                  </span>
                  <span className="muted">{percent === null ? '' : `${percent}%`}</span>
                </div>
                <p className="cell-sub">
                  {goal.targetDate ? `目標日 ${f.date(goal.targetDate)}` : '目標日なし'}
                  {progress.requiredPerMonthMinor !== null && progress.status !== 'achieved'
                    ? ` · 毎月 ${f.money(progress.requiredPerMonthMinor, goal.currency)} の積立が必要 (残り ${Math.max(1, progress.monthsLeft ?? 1)} か月)`
                    : ''}
                  {progress.projectedMinor !== null ? ` · 目標月末の見込み ${f.money(progress.projectedMinor, goal.currency)}` : ''}
                </p>
                {progress.missing.length > 0 ? <p className="cell-sub negative">{progress.missing.join(' / ')}</p> : null}
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
