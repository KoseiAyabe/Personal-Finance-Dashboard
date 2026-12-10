import { Copy } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { CurrencyCode } from '../../domain/currency'
import { buildSnapshot } from '../../domain/factory'
import { newId } from '../../domain/ids'
import { sumConverted, formatMinorPlain, type RatesToBase } from '../../domain/money'
import { addSnapshot, canChangeAccountCurrency, correctSnapshot, saveAccount, updateExchangeRates } from '../../domain/mutations'
import { latestObservations } from '../../domain/observations'
import type { Account, AccountType, BalanceSnapshot } from '../../domain/schema'
import { useFormat } from '../../hooks/useFormat'
import { useToday } from '../../hooks/useToday'
import { ACCOUNT_TYPE_LABELS, CURRENCY_NAMES } from '../../i18n/ja'
import { useFinance, useFinanceData } from '../../state/financeContext'
import { Button } from '../ui/Button'
import { useFeedback } from '../ui/feedbackContext'
import { Checkbox, CurrencySelect, Field, FormGrid, MoneyInput, Select, TextArea, TextInput } from '../ui/fields'
import { Modal } from '../ui/Modal'
import { parseRate, parseRequiredMoney, trimOrUndefined, validateDate, type Errors } from './formUtils'

export function FormFooter({ onCancel, submitLabel = '保存' }: { onCancel: () => void; submitLabel?: string }) {
  return (
    <>
      <Button variant="secondary" onClick={onCancel}>
        キャンセル
      </Button>
      <Button variant="primary" type="submit">
        {submitLabel}
      </Button>
    </>
  )
}

export function AccountFormModal({ account, onClose }: { account?: Account; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'bank')
  const [currency, setCurrency] = useState<CurrencyCode>(account?.currency ?? data.settings.baseCurrency)
  const [group, setGroup] = useState(account?.group ?? '')
  const [includeInAssets, setIncludeInAssets] = useState(account?.includeInAssets ?? true)
  const [note, setNote] = useState(account?.note ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const currencyLocked = account ? !canChangeAccountCurrency(data, account.id) : false
  const groups = [...new Set(data.accounts.map((a) => a.group).filter((g): g is string => Boolean(g)))]

  const submit = () => {
    const next: Errors = {}
    if (!name.trim()) next.name = '口座名を入力してください'
    setErrors(next)
    if (Object.keys(next).length > 0) return
    const ok = update((d) =>
      saveAccount(d, {
        id: account?.id ?? newId(),
        name: name.trim(),
        type,
        currency,
        archived: account?.archived ?? false,
        includeInAssets,
        group: trimOrUndefined(group),
        note: trimOrUndefined(note),
      }),
    )
    if (ok) onClose()
  }

  return (
    <Modal open title={account ? '口座を編集' : '口座を追加'} onClose={onClose} onSubmit={submit} footer={<FormFooter onCancel={onClose} />}>
      <FormGrid>
        <Field label="口座名" error={errors.name} className="span-2">
          {(props) => <TextInput {...props} value={name} onChange={(e) => setName(e.target.value)} placeholder="例: メインバンク" autoFocus />}
        </Field>
        <Field label="種類">
          {(props) => (
            <Select {...props} value={type} onChange={(e) => setType(e.target.value as AccountType)}>
              {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="通貨"
          hint={currencyLocked ? '履歴や支払いがあるため変更できません。別の通貨は新しい口座として追加してください。' : undefined}
        >
          {(props) => <CurrencySelect {...props} value={currency} onChange={setCurrency} disabled={currencyLocked} />}
        </Field>
        <Field label="グループ (任意)" hint="マルチ通貨ウォレットなど、同じ提供元の口座をまとめます。" className="span-2">
          {(props) => (
            <>
              <TextInput {...props} value={group} onChange={(e) => setGroup(e.target.value)} list="account-groups" placeholder="例: マルチ通貨ウォレット" />
              <datalist id="account-groups">
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <div className="span-2">
          <Checkbox
            checked={includeInAssets}
            onChange={setIncludeInAssets}
            label="保有資産に含める"
            description="家族名義の返済用口座など、自分の資産ではない口座はオフにします。支払いの管理には引き続き使えます。"
          />
        </div>
        <Field label="メモ (任意)" className="span-2">
          {(props) => <TextArea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </FormGrid>
    </Modal>
  )
}

/**
 * Bulk balance entry. Filling every active owned account creates a COMPLETE snapshot (used for
 * the history chart); leaving some empty creates a partial observation after confirmation.
 */
export function BalanceUpdateModal({ onClose }: { onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const { confirm, toast } = useFeedback()
  const today = useToday()
  const f = useFormat()
  const base = data.settings.baseCurrency
  const active = data.accounts.filter((a) => !a.archived)
  const owned = active.filter((a) => a.includeInAssets)
  const others = active.filter((a) => !a.includeInAssets)
  const latest = useMemo(() => latestObservations(data.balanceHistory), [data.balanceHistory])
  const foreign = [...new Set(active.map((a) => a.currency))].filter((c) => c !== base)

  const [date, setDate] = useState(today)
  const [values, setValues] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [rates, setRates] = useState<Record<string, string>>(() =>
    Object.fromEntries(foreign.map((c) => [c, data.exchangeRates.ratesToBase[c]?.toString() ?? ''])),
  )
  const [errors, setErrors] = useState<Errors>({})

  // Cheap enough to recompute on every keystroke; no memoization needed.
  const enteredRates: RatesToBase = { [base]: 1 }
  for (const currency of foreign) {
    const parsed = parseRate(rates[currency] ?? '')
    if (parsed.rate !== null) enteredRates[currency] = parsed.rate
  }
  const liveAmounts = owned.flatMap((account) => {
    const parsed = parseRequiredMoney(values[account.id] ?? '', account.currency, { allowNegative: true })
    return parsed.minor === null ? [] : [{ minor: parsed.minor, currency: account.currency }]
  })
  const liveTotal = { ...sumConverted(liveAmounts, base, base, enteredRates), filled: liveAmounts.length }

  const submit = async () => {
    const next: Errors = {}
    const dateError = validateDate(date, '記録日')
    if (dateError) next.date = dateError
    else if (date > today) next.date = '未来の日付は記録できません'
    const balances: { accountId: string; amountMinor: number; note?: string }[] = []
    for (const account of active) {
      const text = values[account.id] ?? ''
      if (text.trim() === '') continue
      const parsed = parseRequiredMoney(text, account.currency, { allowNegative: true })
      if (parsed.error) next[account.id] = parsed.error
      else if (parsed.minor !== null) balances.push({ accountId: account.id, amountMinor: parsed.minor, note: trimOrUndefined(notes[account.id] ?? '') })
    }
    for (const currency of foreign) {
      const parsed = parseRate(rates[currency] ?? '')
      if (parsed.error) next[`rate-${currency}`] = parsed.error
    }
    if (balances.length === 0 && Object.keys(next).length === 0) next.form = '少なくとも 1 つの口座の残高を入力してください'
    setErrors(next)
    if (Object.keys(next).length > 0) return

    const missingOwned = owned.filter((a) => !balances.some((b) => b.accountId === a.id))
    const kind = missingOwned.length === 0 ? 'complete' : 'partial'
    if (kind === 'partial') {
      const proceed = await confirm({
        title: '一部の口座のみ記録します',
        message: `${missingOwned.map((a) => a.name).join('、')} が未入力です。部分的な記録として保存しますか？ 部分的な記録は資産推移グラフには使われません。`,
        confirmLabel: '部分的に記録する',
      })
      if (!proceed) return
    }
    const ratesChanged = foreign.some((c) => enteredRates[c] !== data.exchangeRates.ratesToBase[c])
    const ok = update((d) => {
      let nextData = d
      if (ratesChanged && date >= d.exchangeRates.asOfDate) {
        nextData = updateExchangeRates(nextData, { asOfDate: date, ratesToBase: { ...d.exchangeRates.ratesToBase, ...enteredRates } })
      }
      return addSnapshot(
        nextData,
        buildSnapshot(nextData, { asOfDate: date, balances, kind, note: trimOrUndefined(note), now: new Date(), ratesToBase: { ...d.exchangeRates.ratesToBase, ...enteredRates } }),
      )
    })
    if (ok) {
      toast({ tone: 'success', title: kind === 'complete' ? '全口座の残高を記録しました' : '残高を記録しました (部分)' })
      onClose()
    }
  }

  const renderRow = (account: Account) => {
    const last = latest.get(account.id)
    return (
      <div className="balance-row" key={account.id}>
        <div className="balance-row-label">
          <span className="balance-row-name">{account.name}</span>
          <span className="muted">
            {account.currency} · {ACCOUNT_TYPE_LABELS[account.type]}
            {last ? ` · 前回 ${f.money(last.amountMinor, account.currency)} (${f.date(last.date, 'short')})` : ' · 未記録'}
          </span>
          {errors[account.id] ? (
            <span className="field-error" role="alert">
              {errors[account.id]}
            </span>
          ) : null}
        </div>
        <div className="balance-row-inputs">
          {last ? (
            <button
              type="button"
              className="icon-button subtle"
              title="前回と同じ値を入れる"
              aria-label={`${account.name}: 前回と同じ値を入れる`}
              onClick={() => setValues((v) => ({ ...v, [account.id]: formatMinorPlain(last.amountMinor, account.currency) }))}
            >
              <Copy size={15} aria-hidden />
            </button>
          ) : null}
          <MoneyInput
            aria-label={`${account.name} の残高`}
            aria-invalid={errors[account.id] ? true : undefined}
            currency={account.currency}
            value={values[account.id] ?? ''}
            onChange={(value) => setValues((v) => ({ ...v, [account.id]: value }))}
            placeholder={last ? formatMinorPlain(last.amountMinor, account.currency) : '0'}
          />
          <input
            className="input note-input"
            aria-label={`${account.name} のメモ`}
            placeholder="メモ"
            value={notes[account.id] ?? ''}
            onChange={(e) => setNotes((n) => ({ ...n, [account.id]: e.target.value }))}
          />
        </div>
      </div>
    )
  }

  return (
    <Modal
      open
      size="lg"
      title="残高を更新"
      description="各口座の現在の残高を入力します。残高の変化は収入・支出としては扱われません。"
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={<FormFooter onCancel={onClose} submitLabel="記録する" />}
    >
      <FormGrid columns={3}>
        <Field label="記録日" error={errors.date}>
          {(props) => <TextInput {...props} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="全体のメモ (任意)" className="span-2">
          {(props) => <TextInput {...props} value={note} onChange={(e) => setNote(e.target.value)} placeholder="例: 月初の残高確認" />}
        </Field>
      </FormGrid>

      {active.length === 0 ? <p className="muted">先に口座を追加してください。</p> : null}
      {owned.length > 0 ? (
        <fieldset className="balance-group">
          <legend>保有資産の口座</legend>
          {owned.map(renderRow)}
        </fieldset>
      ) : null}
      {others.length > 0 ? (
        <fieldset className="balance-group">
          <legend>資産に含めない口座 (支払い管理用)</legend>
          {others.map(renderRow)}
        </fieldset>
      ) : null}

      {foreign.length > 0 ? (
        <fieldset className="balance-group">
          <legend>為替レート ({base} 換算、記録日時点)</legend>
          <div className="rate-grid">
            {foreign.map((currency) => (
              <Field key={currency} label={`1 ${currency} = ? ${base}`} error={errors[`rate-${currency}`]}>
                {(props) => (
                  <TextInput
                    {...props}
                    inputMode="decimal"
                    value={rates[currency] ?? ''}
                    onChange={(e) => setRates((r) => ({ ...r, [currency]: e.target.value }))}
                    placeholder={CURRENCY_NAMES[currency]}
                  />
                )}
              </Field>
            ))}
          </div>
          <p className="field-hint">記録日が現在のレート日付 ({f.date(data.exchangeRates.asOfDate)}) 以降なら、現在のレートも更新されます。</p>
        </fieldset>
      ) : null}

      <div className="live-total" aria-live="polite">
        <div>
          <span className="muted">保有現金の合計 ({base})</span>
          <strong>{liveTotal.totalMinor === null ? `${f.money(liveTotal.knownMinor, base)} (一部換算不可)` : f.money(liveTotal.totalMinor, base)}</strong>
        </div>
        <span className="muted">
          {liveTotal.filled} / {owned.length} 口座入力済み
        </span>
      </div>
      {errors.form ? (
        <p className="field-error" role="alert">
          {errors.form}
        </p>
      ) : null}
    </Modal>
  )
}

/** Record one account's balance as a partial observation. */
export function AccountBalanceModal({ account, onClose }: { account: Account; onClose: () => void }) {
  const { update } = useFinance()
  const { toast } = useFeedback()
  const today = useToday()
  const [date, setDate] = useState(today)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Errors>({})

  const submit = () => {
    const next: Errors = {}
    const dateError = validateDate(date, '記録日')
    if (dateError) next.date = dateError
    else if (date > today) next.date = '未来の日付は記録できません'
    const parsed = parseRequiredMoney(amount, account.currency, { allowNegative: true })
    if (parsed.error) next.amount = parsed.error
    setErrors(next)
    if (Object.keys(next).length > 0 || parsed.minor === null) return
    const amountMinor = parsed.minor
    const ok = update((d) =>
      addSnapshot(d, buildSnapshot(d, { asOfDate: date, balances: [{ accountId: account.id, amountMinor }], kind: 'partial', note: trimOrUndefined(note), now: new Date() })),
    )
    if (ok) {
      toast({ tone: 'success', title: `${account.name} の残高を記録しました` })
      onClose()
    }
  }

  return (
    <Modal
      open
      size="sm"
      title={`${account.name} の残高を記録`}
      description="この口座だけの部分的な記録になります。資産推移グラフには全口座の記録が使われます。"
      onClose={onClose}
      onSubmit={submit}
      footer={<FormFooter onCancel={onClose} submitLabel="記録する" />}
    >
      <FormGrid columns={1}>
        <Field label="記録日" error={errors.date}>
          {(props) => <TextInput {...props} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label={`残高 (${account.currency})`} error={errors.amount} hint="0 やマイナス (当座貸越など) も入力できます。">
          {(props) => <MoneyInput {...props} currency={account.currency} value={amount} onChange={setAmount} autoFocus />}
        </Field>
        <Field label="メモ (任意)">{(props) => <TextInput {...props} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </FormGrid>
    </Modal>
  )
}

/** Explicit correction of a historical snapshot, confirmed by the user. */
export function SnapshotEditModal({ snapshot, onClose }: { snapshot: BalanceSnapshot; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const { confirm, toast } = useFeedback()
  const today = useToday()
  const accounts = new Map(data.accounts.map((a) => [a.id, a]))
  const [date, setDate] = useState(snapshot.asOfDate)
  const [note, setNote] = useState(snapshot.note ?? '')
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      snapshot.balances.map((b) => [b.accountId, formatMinorPlain(b.amountMinor, accounts.get(b.accountId)?.currency ?? 'JPY')]),
    ),
  )
  const [errors, setErrors] = useState<Errors>({})

  const submit = async () => {
    const next: Errors = {}
    const dateError = validateDate(date, '記録日')
    if (dateError) next.date = dateError
    else if (date > today) next.date = '未来の日付は記録できません'
    const balances = snapshot.balances.map((entry) => {
      const currency = accounts.get(entry.accountId)?.currency ?? 'JPY'
      const parsed = parseRequiredMoney(values[entry.accountId] ?? '', currency, { allowNegative: true })
      if (parsed.error) next[entry.accountId] = parsed.error
      return { ...entry, amountMinor: parsed.minor ?? entry.amountMinor }
    })
    setErrors(next)
    if (Object.keys(next).length > 0) return
    const proceed = await confirm({
      title: '過去の記録を修正しますか？',
      message: '修正した値で残高・推移が再計算されます。修正日時が記録に残ります。',
      confirmLabel: '修正する',
    })
    if (!proceed) return
    const ok = update((d) => correctSnapshot(d, { ...snapshot, asOfDate: date, balances, note: trimOrUndefined(note) }, new Date()))
    if (ok) {
      toast({ tone: 'success', title: '記録を修正しました' })
      onClose()
    }
  }

  return (
    <Modal open title="残高記録の修正" onClose={onClose} onSubmit={() => void submit()} footer={<FormFooter onCancel={onClose} submitLabel="修正を保存" />}>
      <FormGrid>
        <Field label="記録日" error={errors.date}>
          {(props) => <TextInput {...props} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="メモ">{(props) => <TextInput {...props} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </FormGrid>
      <fieldset className="balance-group">
        <legend>{snapshot.kind === 'complete' ? '全口座の記録' : '部分的な記録'}</legend>
        {snapshot.balances.map((entry) => {
          const account = accounts.get(entry.accountId)
          const currency = account?.currency ?? 'JPY'
          return (
            <div className="balance-row" key={entry.accountId}>
              <div className="balance-row-label">
                <span className="balance-row-name">{account?.name ?? entry.accountId}</span>
                <span className="muted">{currency}</span>
                {errors[entry.accountId] ? <span className="field-error">{errors[entry.accountId]}</span> : null}
              </div>
              <div className="balance-row-inputs">
                <MoneyInput
                  aria-label={`${account?.name ?? entry.accountId} の残高`}
                  currency={currency}
                  value={values[entry.accountId] ?? ''}
                  onChange={(value) => setValues((v) => ({ ...v, [entry.accountId]: value }))}
                />
              </div>
            </div>
          )
        })}
      </fieldset>
    </Modal>
  )
}
