import { useState } from 'react'
import type { CurrencyCode } from '../../domain/currency'
import { newId } from '../../domain/ids'
import { formatMinorPlain } from '../../domain/money'
import { saveDebt, saveGoal } from '../../domain/mutations'
import type { Debt, Goal } from '../../domain/schema'
import { useToday } from '../../hooks/useToday'
import { FREQUENCY_LABELS } from '../../i18n/ja'
import { useFinance, useFinanceData } from '../../state/financeContext'
import { Checkbox, CurrencySelect, Field, FormGrid, MoneyInput, Select, TextArea, TextInput } from '../ui/fields'
import { Modal } from '../ui/Modal'
import { FormFooter } from './AccountForms'
import { parseOptionalMoney, parseRequiredMoney, trimOrUndefined, validateDate, type Errors } from './formUtils'

function parsePercent(text: string): { value: number | undefined; error: string | null } {
  const normalized = text.trim().replace(/[％%]/g, '')
  if (normalized === '') return { value: undefined, error: null }
  const value = Number(normalized)
  if (!Number.isFinite(value) || value < 0 || value > 100) return { value: undefined, error: '0〜100 の数値を入力してください' }
  return { value, error: null }
}

export function DebtFormModal({ debt, onClose }: { debt?: Debt; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const today = useToday()
  const [name, setName] = useState(debt?.name ?? '')
  const [currency, setCurrency] = useState<CurrencyCode>(debt?.currency ?? data.settings.baseCurrency)
  const [outstanding, setOutstanding] = useState(debt ? formatMinorPlain(debt.outstandingPrincipalMinor, debt.currency) : '')
  const [asOfDate, setAsOfDate] = useState(debt?.asOfDate ?? today)
  const [rate, setRate] = useState(debt?.annualInterestRate?.toString() ?? '')
  const [minimum, setMinimum] = useState(debt?.minimumPaymentMinor != null ? formatMinorPlain(debt.minimumPaymentMinor, debt.currency) : '')
  const [ruleId, setRuleId] = useState(debt?.linkedPaymentRuleId ?? '')
  const [payoffDate, setPayoffDate] = useState(debt?.targetPayoffDate ?? '')
  const [note, setNote] = useState(debt?.note ?? '')
  const [errors, setErrors] = useState<Errors>({})

  const rules = data.recurringPayments.filter((r) => r.direction === 'expense')
  const linked = rules.find((r) => r.id === ruleId)

  const submit = () => {
    const next: Errors = {}
    if (!name.trim()) next.name = '名前を入力してください'
    const principal = parseRequiredMoney(outstanding, currency)
    if (principal.error) next.outstanding = principal.error
    const dateError = validateDate(asOfDate, '基準日')
    if (dateError) next.asOfDate = dateError
    const percent = parsePercent(rate)
    if (percent.error) next.rate = percent.error
    const min = parseOptionalMoney(minimum, currency)
    if (min.error) next.minimum = min.error
    if (linked && linked.currency !== currency) next.rule = `定期支払いの通貨 (${linked.currency}) と負債の通貨が異なります`
    if (payoffDate) {
      const payoffError = validateDate(payoffDate, '完済目標日')
      if (payoffError) next.payoffDate = payoffError
    }
    setErrors(next)
    if (Object.keys(next).length > 0 || principal.minor === null) return
    const ok = update((d) =>
      saveDebt(d, {
        id: debt?.id ?? newId(),
        name: name.trim(),
        currency,
        outstandingPrincipalMinor: principal.minor as number,
        asOfDate,
        annualInterestRate: percent.value,
        minimumPaymentMinor: min.minor ?? undefined,
        linkedPaymentRuleId: ruleId || undefined,
        targetPayoffDate: payoffDate || undefined,
        note: trimOrUndefined(note),
      }),
    )
    if (ok) onClose()
  }

  return (
    <Modal
      open
      title={debt ? '負債を編集' : '負債を追加'}
      description="ローン・奨学金・分割払いなどの元本残高を記録します。契約番号などは入力しないでください。"
      onClose={onClose}
      onSubmit={submit}
      footer={<FormFooter onCancel={onClose} />}
    >
      <FormGrid>
        <Field label="名前" error={errors.name} className="span-2">
          {(props) => <TextInput {...props} value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 奨学金" autoFocus />}
        </Field>
        <Field label="元本の残高" error={errors.outstanding} hint="明細などで確認した、利息を含まない元本の残高">
          {(props) => <MoneyInput {...props} currency={currency} value={outstanding} onChange={setOutstanding} />}
        </Field>
        <Field label="通貨">{(props) => <CurrencySelect {...props} value={currency} onChange={setCurrency} />}</Field>
        <Field label="残高の基準日" error={errors.asOfDate} hint="この日より後の返済だけを残高から差し引きます。">
          {(props) => <TextInput {...props} type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} />}
        </Field>
        <Field label="年利 (%・任意)" error={errors.rate} hint="利息の推定にだけ使います (推定と表示)。">
          {(props) => <TextInput {...props} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="例: 1.5" />}
        </Field>
        <Field
          label="返済に使う定期支払い (任意)"
          error={errors.rule}
          className="span-2"
          hint="紐付けると、各回の返済で元本を減らします。現金の出金は定期支払いとして1回だけ数えます。"
        >
          {(props) => (
            <Select {...props} value={ruleId} onChange={(e) => setRuleId(e.target.value)}>
              <option value="">紐付けない</option>
              {rules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({FREQUENCY_LABELS[r.frequency]} · {r.currency})
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="最低返済額 (任意)" error={errors.minimum}>
          {(props) => <MoneyInput {...props} currency={currency} value={minimum} onChange={setMinimum} />}
        </Field>
        <Field label="完済目標日 (任意)" error={errors.payoffDate}>
          {(props) => <TextInput {...props} type="date" value={payoffDate} onChange={(e) => setPayoffDate(e.target.value)} />}
        </Field>
        <Field label="メモ (任意)" className="span-2">
          {(props) => <TextArea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </FormGrid>
    </Modal>
  )
}

export function GoalFormModal({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const [name, setName] = useState(goal?.name ?? '')
  const [currency, setCurrency] = useState<CurrencyCode>(goal?.currency ?? data.settings.baseCurrency)
  const [target, setTarget] = useState(goal ? formatMinorPlain(goal.targetMinor, goal.currency) : '')
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '')
  const [linked, setLinked] = useState<string[]>(goal?.linkedAccountIds ?? [])
  const [note, setNote] = useState(goal?.note ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const accounts = data.accounts.filter((a) => !a.archived || linked.includes(a.id))

  const toggle = (id: string, checked: boolean) => setLinked((current) => (checked ? [...current, id] : current.filter((x) => x !== id)))

  const submit = () => {
    const next: Errors = {}
    if (!name.trim()) next.name = '名前を入力してください'
    const amount = parseRequiredMoney(target, currency)
    if (amount.error) next.target = amount.error
    if (targetDate) {
      const dateError = validateDate(targetDate, '目標日')
      if (dateError) next.targetDate = dateError
    }
    setErrors(next)
    if (Object.keys(next).length > 0 || amount.minor === null) return
    const ok = update((d) =>
      saveGoal(d, {
        id: goal?.id ?? newId(),
        name: name.trim(),
        targetMinor: amount.minor as number,
        currency,
        targetDate: targetDate || undefined,
        linkedAccountIds: linked.filter((id) => d.accounts.some((a) => a.id === id)),
        note: trimOrUndefined(note),
      }),
    )
    if (ok) onClose()
  }

  return (
    <Modal open title={goal ? '目標を編集' : '目標を追加'} onClose={onClose} onSubmit={submit} footer={<FormFooter onCancel={onClose} />}>
      <FormGrid>
        <Field label="名前" error={errors.name} className="span-2">
          {(props) => <TextInput {...props} value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 旅行資金" autoFocus />}
        </Field>
        <Field label="目標額" error={errors.target}>
          {(props) => <MoneyInput {...props} currency={currency} value={target} onChange={setTarget} />}
        </Field>
        <Field label="通貨">{(props) => <CurrencySelect {...props} value={currency} onChange={setCurrency} />}</Field>
        <Field label="目標日 (任意)" error={errors.targetDate} hint="設定すると、毎月必要な積立額と達成の見込みを表示します。">
          {(props) => <TextInput {...props} type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />}
        </Field>
        <fieldset className="checkbox-group span-2">
          <legend className="field-label">進捗に数える口座</legend>
          <p className="field-hint">チェックした口座の残高だけを進捗に数えます。お金を自動で取り分けることはありません。</p>
          {accounts.length === 0 ? <p className="muted">口座がありません。</p> : null}
          {accounts.map((a) => (
            <Checkbox key={a.id} checked={linked.includes(a.id)} onChange={(checked) => toggle(a.id, checked)} label={`${a.name} (${a.currency})`} />
          ))}
        </fieldset>
        <Field label="メモ (任意)" className="span-2">
          {(props) => <TextArea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </FormGrid>
    </Modal>
  )
}
