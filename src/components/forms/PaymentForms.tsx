import { useState } from 'react'
import { billingPeriod, defaultDueDate } from '../../domain/billing'
import type { CurrencyCode } from '../../domain/currency'
import { addMonthsToMonth, monthOf, type ISODate, type ISOMonth } from '../../domain/dates'
import { newId } from '../../domain/ids'
import type { PaymentItem } from '../../domain/items'
import { formatMinorPlain } from '../../domain/money'
import {
  markBillPaid,
  overrideOccurrence,
  restoreOccurrence,
  saveBill,
  saveCard,
  saveEvent,
  saveRule,
} from '../../domain/mutations'
import { occurrenceKey } from '../../domain/recurrence'
import type {
  BillStatus,
  Card,
  CardBill,
  EventDirection,
  EventStatus,
  Frequency,
  PaymentRoute,
  RecurringPayment,
  ScheduledEvent,
} from '../../domain/schema'
import { useFormat } from '../../hooks/useFormat'
import { useToday } from '../../hooks/useToday'
import { DIRECTION_LABELS, FREQUENCY_LABELS } from '../../i18n/ja'
import { useFinance, useFinanceData } from '../../state/financeContext'
import { Button } from '../ui/Button'
import { useFeedback } from '../ui/feedbackContext'
import { Checkbox, CurrencySelect, Field, FormGrid, MoneyInput, Select, TextArea, TextInput } from '../ui/fields'
import { Modal } from '../ui/Modal'
import { Segmented } from '../ui/Panel'
import { FormFooter } from './AccountForms'
import { DAY_OPTIONS, parseOptionalMoney, parseRequiredMoney, trimOrUndefined, validateDate, type Errors } from './formUtils'

function dayLabel(day: number) {
  return day === 31 ? '末日' : `${day}日`
}

export function CardFormModal({ card, onClose }: { card?: Card; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const accounts = data.accounts.filter((a) => !a.archived || a.id === card?.paymentAccountId)
  const [name, setName] = useState(card?.name ?? '')
  const [paymentAccountId, setPaymentAccountId] = useState(card?.paymentAccountId ?? accounts[0]?.id ?? '')
  const [closingDay, setClosingDay] = useState(card?.closingDay?.toString() ?? '')
  const [paymentDay, setPaymentDay] = useState(card?.paymentDay?.toString() ?? '27')
  const [offset, setOffset] = useState(card?.paymentMonthOffset?.toString() ?? '1')
  const [note, setNote] = useState(card?.note ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const account = data.accounts.find((a) => a.id === paymentAccountId)

  const submit = () => {
    const next: Errors = {}
    if (!name.trim()) next.name = 'カード名を入力してください'
    if (!account) next.account = '引き落とし口座を選択してください'
    setErrors(next)
    if (Object.keys(next).length > 0 || !account) return
    const ok = update((d) =>
      saveCard(d, {
        id: card?.id ?? newId(),
        name: name.trim(),
        currency: account.currency,
        paymentAccountId,
        closingDay: closingDay ? Number(closingDay) : undefined,
        paymentDay: Number(paymentDay),
        paymentMonthOffset: Number(offset),
        archived: card?.archived ?? false,
        note: trimOrUndefined(note),
      }),
    )
    if (ok) onClose()
  }

  return (
    <Modal
      open
      title={card ? 'カードを編集' : 'カードを追加'}
      description="カード番号・有効期限・セキュリティコードは入力しないでください。"
      onClose={onClose}
      onSubmit={submit}
      footer={<FormFooter onCancel={onClose} />}
    >
      <FormGrid>
        <Field label="カード名" error={errors.name} className="span-2">
          {(props) => <TextInput {...props} value={name} onChange={(e) => setName(e.target.value)} placeholder="例: メインカード" autoFocus />}
        </Field>
        <Field label="引き落とし口座" error={errors.account} hint={account ? `請求通貨: ${account.currency} (口座の通貨と同じ)` : undefined} className="span-2">
          {(props) => (
            <Select {...props} value={paymentAccountId} onChange={(e) => setPaymentAccountId(e.target.value)}>
              {accounts.length === 0 ? <option value="">口座がありません</option> : null}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="締め日" hint="未設定の場合、定期支出から請求額を推定せず、請求の登録をお願いします。">
          {(props) => (
            <Select {...props} value={closingDay} onChange={(e) => setClosingDay(e.target.value)}>
              <option value="">未設定</option>
              {DAY_OPTIONS.map((day) => (
                <option key={day} value={day}>
                  {dayLabel(day)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="引き落とし日">
          {(props) => (
            <div className="inline-fields">
              <Select {...props} value={offset} onChange={(e) => setOffset(e.target.value)} aria-label="引き落とし月">
                <option value="0">当月</option>
                <option value="1">翌月</option>
                <option value="2">翌々月</option>
                <option value="3">3か月後</option>
              </Select>
              <Select value={paymentDay} onChange={(e) => setPaymentDay(e.target.value)} aria-label="引き落とし日">
                {DAY_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    {dayLabel(day)}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </Field>
        <p className="field-hint span-2">祝日による引き落とし日の変更は自動では反映されません。実際の日付は各請求で修正できます。</p>
        <Field label="メモ (任意)" className="span-2">
          {(props) => <TextArea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </FormGrid>
    </Modal>
  )
}

export interface BillPreset {
  cardId: string
  billingMonth: ISOMonth
  amountMinor?: number | null
}

const BILL_STATUS_OPTIONS: { value: BillStatus; label: string }[] = [
  { value: 'estimated', label: '見込み (金額未確定・概算)' },
  { value: 'confirmed', label: '確定 (明細で確認済み)' },
  { value: 'paid', label: '支払済み' },
  { value: 'cancelled', label: '取消 (請求なし)' },
]

export function BillFormModal({ bill, preset, onClose }: { bill?: CardBill; preset?: BillPreset; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const today = useToday()
  const f = useFormat()
  const cards = data.cards.filter((c) => !c.archived || c.id === bill?.cardId || c.id === preset?.cardId)
  const initialCardId = bill?.cardId ?? preset?.cardId ?? cards[0]?.id ?? ''
  const initialCard = data.cards.find((c) => c.id === initialCardId)
  const initialMonth = bill?.billingMonth ?? preset?.billingMonth ?? addMonthsToMonth(monthOf(today), -1)
  const [cardId, setCardId] = useState(initialCardId)
  const [billingMonth, setBillingMonth] = useState(initialMonth)
  const [dueDate, setDueDate] = useState(bill?.dueDate ?? (initialCard ? defaultDueDate(initialCard, initialMonth) : today))
  const [dueTouched, setDueTouched] = useState(Boolean(bill))
  const card = data.cards.find((c) => c.id === cardId)
  const currency: CurrencyCode = bill?.currency ?? data.accounts.find((a) => a.id === card?.paymentAccountId)?.currency ?? 'JPY'
  const initialAmount = bill?.amountMinor ?? preset?.amountMinor ?? null
  const [amount, setAmount] = useState(initialAmount === null ? '' : formatMinorPlain(initialAmount, currency))
  const [status, setStatus] = useState<BillStatus>(bill?.status ?? (preset?.amountMinor ? 'estimated' : 'confirmed'))
  const [paidDate, setPaidDate] = useState(bill?.paidDate ?? today)
  const [note, setNote] = useState(bill?.note ?? '')
  const [errors, setErrors] = useState<Errors>({})

  const applyDefaultDue = (nextCardId: string, nextMonth: string) => {
    const nextCard = data.cards.find((c) => c.id === nextCardId)
    if (!dueTouched && nextCard && /^\d{4}-\d{2}$/.test(nextMonth)) setDueDate(defaultDueDate(nextCard, nextMonth))
  }

  const period = card && /^\d{4}-\d{2}$/.test(billingMonth) ? billingPeriod(card, billingMonth) : null

  const submit = () => {
    const next: Errors = {}
    if (!card) next.card = 'カードを選択してください'
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)) next.billingMonth = '締め月を選択してください'
    const dueError = validateDate(dueDate, '引き落とし日')
    if (dueError) next.dueDate = dueError
    const parsed = parseOptionalMoney(amount, currency)
    if (parsed.error) next.amount = parsed.error
    else if (parsed.minor === null && (status === 'confirmed' || status === 'paid')) next.amount = '確定・支払済みの請求には金額が必要です'
    if (status === 'paid') {
      const paidError = validateDate(paidDate, '支払日')
      if (paidError) next.paidDate = paidError
    }
    setErrors(next)
    if (Object.keys(next).length > 0 || !card) return
    const ok = update((d) =>
      saveBill(d, {
        id: bill?.id ?? newId(),
        cardId: card.id,
        billingMonth,
        dueDate,
        amountMinor: parsed.minor,
        currency,
        paymentAccountId: bill && bill.cardId === card.id ? bill.paymentAccountId : card.paymentAccountId,
        status,
        paidDate: status === 'paid' ? paidDate : undefined,
        note: trimOrUndefined(note),
      }),
    )
    if (ok) onClose()
  }

  return (
    <Modal
      open
      title={bill ? '請求を編集' : '請求を追加'}
      description="明細で確定した金額と、実際の引き落とし日を入力します。金額が分からない場合は空欄 (未確定) にできます。"
      onClose={onClose}
      onSubmit={submit}
      footer={<FormFooter onCancel={onClose} />}
    >
      {cards.length === 0 ? <p className="muted">先にカードを追加してください。</p> : null}
      <FormGrid>
        <Field label="カード" error={errors.card}>
          {(props) => (
            <Select
              {...props}
              value={cardId}
              onChange={(e) => {
                setCardId(e.target.value)
                applyDefaultDue(e.target.value, billingMonth)
              }}
              disabled={Boolean(bill)}
            >
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="締め月"
          error={errors.billingMonth}
          hint={period ? `利用期間: ${f.date(period.start, 'short')} 〜 ${f.date(period.end, 'short')}` : '締め日が未設定のカードです'}
        >
          {(props) => (
            <TextInput
              {...props}
              type="month"
              value={billingMonth}
              onChange={(e) => {
                setBillingMonth(e.target.value)
                applyDefaultDue(cardId, e.target.value)
              }}
            />
          )}
        </Field>
        <Field label="引き落とし日" error={errors.dueDate} hint="祝日の場合などは実際の日付に修正してください。">
          {(props) => (
            <TextInput
              {...props}
              type="date"
              value={dueDate}
              onChange={(e) => {
                setDueDate(e.target.value)
                setDueTouched(true)
              }}
            />
          )}
        </Field>
        <Field label={`請求額 (${currency})`} error={errors.amount} hint="空欄 = 未確定 (0 円としては扱いません)">
          {(props) => <MoneyInput {...props} currency={currency} value={amount} onChange={setAmount} placeholder="未確定" />}
        </Field>
        <Field label="状態">
          {(props) => (
            <Select {...props} value={status} onChange={(e) => setStatus(e.target.value as BillStatus)}>
              {BILL_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {status === 'paid' ? (
          <Field label="支払日" error={errors.paidDate}>
            {(props) => <TextInput {...props} type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />}
          </Field>
        ) : (
          <div />
        )}
        <Field label="メモ (任意)" className="span-2" hint="外貨建ての利用は、引き落とし通貨の金額で登録し、元の金額はメモに残してください。">
          {(props) => <TextArea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </FormGrid>
    </Modal>
  )
}

type RuleDirection = RecurringPayment['direction']

const RULE_DIRECTION_OPTIONS: { value: RuleDirection; label: string }[] = [
  { value: 'expense', label: '定期支出' },
  { value: 'income', label: '定期収入' },
  { value: 'transfer', label: '定期振替' },
]

const RULE_NAME_PLACEHOLDERS: Record<RuleDirection, string> = {
  expense: '例: 家賃、動画配信サービス',
  income: '例: 給与 (手取り)',
  transfer: '例: 返済口座へ補充',
}

export function RecurringFormModal({ rule, onClose }: { rule?: RecurringPayment; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const today = useToday()
  const accounts = data.accounts.filter((a) => !a.archived || a.id === rule?.accountId || a.id === rule?.toAccountId)
  const cards = data.cards.filter((c) => !c.archived || c.id === rule?.cardId)
  const [name, setName] = useState(rule?.name ?? '')
  const [direction, setDirection] = useState<RuleDirection>(rule?.direction ?? 'expense')
  const [route, setRoute] = useState<PaymentRoute>(rule?.route ?? 'account')
  const [accountId, setAccountId] = useState(rule?.accountId ?? accounts[0]?.id ?? '')
  const [toAccountId, setToAccountId] = useState(rule?.toAccountId ?? '')
  const [cardId, setCardId] = useState(rule?.cardId ?? cards[0]?.id ?? '')
  const account = data.accounts.find((a) => a.id === accountId)
  const card = data.cards.find((c) => c.id === cardId)
  // A recurring transfer stays in one currency, so only accounts in the source's currency can receive it.
  const destinations = accounts.filter((a) => a.id !== accountId && a.currency === account?.currency)
  const destinationId = destinations.some((a) => a.id === toAccountId) ? toAccountId : (destinations[0]?.id ?? '')
  const [cardCurrency, setCardCurrency] = useState<CurrencyCode>(rule?.route === 'card' ? rule.currency : (card?.currency ?? data.settings.baseCurrency))
  const currency: CurrencyCode = route === 'account' ? (account?.currency ?? data.settings.baseCurrency) : cardCurrency
  const [amount, setAmount] = useState(rule ? formatMinorPlain(rule.amountMinor, rule.currency) : '')
  const [frequency, setFrequency] = useState<Frequency>(rule?.frequency ?? 'monthly')
  const [startDate, setStartDate] = useState(rule?.startDate ?? today)
  const [endDate, setEndDate] = useState(rule?.endDate ?? '')
  const [category, setCategory] = useState(rule?.category === 'other' ? '' : (rule?.category ?? ''))
  const [active, setActive] = useState(rule?.active ?? true)
  const [confirmedIncome, setConfirmedIncome] = useState(rule?.confirmedIncome === true)
  const [fee, setFee] = useState(rule?.feeMinor ? formatMinorPlain(rule.feeMinor, rule.currency) : '')
  const [note, setNote] = useState(rule?.note ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const categories = [...new Set(data.recurringPayments.map((r) => r.category).filter((c) => c && c !== 'other'))]
  const effectiveRoute: PaymentRoute = direction === 'expense' ? route : 'account'
  const transfer = direction === 'transfer'
  // Overrides keep the kind they were made with (see saveRule), so the kind is fixed once one exists.
  const kindLocked = rule !== undefined && data.scheduledEvents.some((e) => e.sourceRuleId === rule.id)
  const startDay = Number(startDate.slice(8, 10))

  const submit = () => {
    const next: Errors = {}
    if (kindLocked && direction !== rule?.direction) {
      next.direction = '個別に変更した回があるため、種類は変更できません。変更した回を元に戻すか、新しく登録してください。'
    }
    if (!name.trim()) next.name = '名前を入力してください'
    const parsed = parseRequiredMoney(amount, currency)
    if (parsed.error) next.amount = parsed.error
    const startError = validateDate(startDate, '開始日')
    if (startError) next.startDate = startError
    if (endDate) {
      const endError = validateDate(endDate, '終了日')
      if (endError) next.endDate = endError
      else if (endDate < startDate) next.endDate = '終了日は開始日以降にしてください'
    }
    if (effectiveRoute === 'account' && !account) next.target = '口座を選択してください'
    if (effectiveRoute === 'card' && !card) next.target = 'カードを選択してください'
    let feeMinor: number | undefined
    if (transfer) {
      if (!destinationId) next.toAccount = '同じ通貨の口座がありません。先に振替先の口座を登録してください'
      if (fee.trim()) {
        const parsedFee = parseRequiredMoney(fee, currency)
        if (parsedFee.error) next.fee = parsedFee.error
        feeMinor = parsedFee.minor ?? undefined
      }
    }
    setErrors(next)
    if (Object.keys(next).length > 0 || parsed.minor === null) return
    const ok = update((d) =>
      saveRule(d, {
        id: rule?.id ?? newId(),
        name: name.trim(),
        direction,
        amountMinor: parsed.minor ?? 0,
        currency,
        frequency,
        startDate,
        endDate: endDate || undefined,
        route: effectiveRoute,
        accountId: effectiveRoute === 'account' ? accountId : undefined,
        cardId: effectiveRoute === 'card' ? cardId : undefined,
        toAccountId: transfer ? destinationId : undefined,
        feeMinor: transfer ? feeMinor : undefined,
        category: category.trim() || 'other',
        active,
        confirmedIncome: direction === 'income' && confirmedIncome ? true : undefined,
        note: trimOrUndefined(note),
      }),
    )
    if (ok) onClose()
  }

  return (
    <Modal open title={rule ? '定期の予定を編集' : '定期の予定を追加'} onClose={onClose} onSubmit={submit} footer={<FormFooter onCancel={onClose} />}>
      <FormGrid>
        <div className="span-2">
          <Segmented
            label="種類"
            value={direction}
            onChange={setDirection}
            options={RULE_DIRECTION_OPTIONS}
          />
          {errors.direction ? (
            <p className="field-error" role="alert">
              {errors.direction}
            </p>
          ) : null}
        </div>
        <Field label="名前" error={errors.name} className="span-2">
          {(props) => <TextInput {...props} value={name} onChange={(e) => setName(e.target.value)} placeholder={RULE_NAME_PLACEHOLDERS[direction]} autoFocus />}
        </Field>
        {direction === 'expense' ? (
          <Field label="支払い方法">
            {(props) => (
              <Select {...props} value={route} onChange={(e) => setRoute(e.target.value as PaymentRoute)}>
                <option value="account">口座から引き落とし</option>
                <option value="card">カード払い</option>
              </Select>
            )}
          </Field>
        ) : null}
        <Field
          label={effectiveRoute === 'card' ? 'カード' : direction === 'income' ? '入金先の口座' : transfer ? '振替元の口座' : '引き落とし口座'}
          error={errors.target}
          className={direction === 'income' ? 'span-2' : undefined}
        >
          {(props) =>
            effectiveRoute === 'card' ? (
              <Select {...props} value={cardId} onChange={(e) => setCardId(e.target.value)}>
                {cards.length === 0 ? <option value="">カードがありません</option> : null}
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            ) : (
              <Select {...props} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </Select>
            )
          }
        </Field>
        {transfer ? (
          <Field label="振替先の口座" error={errors.toAccount} hint={`振替元と同じ通貨 (${currency}) の口座から選びます。`}>
            {(props) => (
              <Select {...props} value={destinationId} onChange={(e) => setToAccountId(e.target.value)}>
                {destinations.length === 0 ? <option value="">同じ通貨の口座がありません</option> : null}
                {destinations.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.includeInAssets ? '' : ' — 資産外'}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        <Field label={`金額 (${currency})`} error={errors.amount}>
          {(props) => <MoneyInput {...props} currency={currency} value={amount} onChange={setAmount} />}
        </Field>
        {transfer ? (
          <Field label={`手数料 (${currency}、任意)`} error={errors.fee} hint="毎回、振替元から差し引きます。">
            {(props) => <MoneyInput {...props} currency={currency} value={fee} onChange={setFee} placeholder="0" />}
          </Field>
        ) : effectiveRoute === 'card' ? (
          <Field label="通貨" hint="外貨のサブスクは現在のレートで請求額を推定します。">
            {(props) => <CurrencySelect {...props} value={cardCurrency} onChange={setCardCurrency} />}
          </Field>
        ) : (
          <Field label="通貨" hint="口座の通貨で固定されます。">
            {(props) => <TextInput {...props} value={currency} disabled />}
          </Field>
        )}
        <Field label="頻度">
          {(props) => (
            <Select {...props} value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
              {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="開始日 (初回の日付)"
          error={errors.startDate}
          hint={frequency === 'monthly' && startDay >= 29 ? `${startDay}日がない月は月末に繰り上げます。` : undefined}
        >
          {(props) => <TextInput {...props} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />}
        </Field>
        <Field label="終了日 (任意・この日を含む)" error={errors.endDate} hint="分割払いの最終回など">
          {(props) => <TextInput {...props} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />}
        </Field>
        <Field label="カテゴリ (任意)">
          {(props) => (
            <>
              <TextInput {...props} value={category} onChange={(e) => setCategory(e.target.value)} list="rule-categories" placeholder="例: サブスク" />
              <datalist id="rule-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        {transfer ? (
          <p className="notice notice-info span-2">
            自分の口座どうしの振替です。毎回、振替元から差し引き、振替先への入金として数えます。確定した入金だけを数える保守的な計算 (資金アラート・資金計画) でも数えます。
          </p>
        ) : null}
        {direction === 'income' ? (
          <div className="span-2">
            <Checkbox
              checked={confirmedIncome}
              onChange={setConfirmedIncome}
              label="確定した収入として扱う"
              description="給与など、金額と入金日が決まっている収入に使います。オンにすると、確定した入金だけを数える保守的な計算 (資金アラート・資金計画) にも含めます。金額や日付が変わる月は、その回だけ編集してください。"
            />
          </div>
        ) : null}
        <div className="span-2">
          <Checkbox checked={active} onChange={setActive} label="有効" description="オフにすると予定が生成されなくなります (過去の記録は残ります)。" />
        </div>
        <Field label="メモ (任意)" className="span-2">
          {(props) => <TextArea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </FormGrid>
    </Modal>
  )
}

const EVENT_STATUS_OPTIONS: Record<EventDirection, { value: EventStatus; label: string }[]> = {
  expense: [
    { value: 'planned', label: '予定 (未確定)' },
    { value: 'confirmed', label: '確定' },
    { value: 'paid', label: '支払済み' },
    { value: 'cancelled', label: '取消' },
  ],
  income: [
    { value: 'planned', label: '予定 (未確定)' },
    { value: 'confirmed', label: '確定' },
    { value: 'paid', label: '入金済み' },
    { value: 'cancelled', label: '取消' },
  ],
  transfer: [
    { value: 'planned', label: '予定' },
    { value: 'confirmed', label: '確定' },
    { value: 'paid', label: '振替済み' },
    { value: 'cancelled', label: '取消' },
  ],
}

export function EventFormModal({
  event,
  direction: presetDirection,
  onClose,
}: {
  event?: ScheduledEvent
  direction?: EventDirection
  onClose: () => void
}) {
  const data = useFinanceData()
  const { update } = useFinance()
  const today = useToday()
  const accounts = data.accounts.filter((a) => !a.archived || a.id === event?.accountId || a.id === event?.toAccountId)
  const [direction, setDirection] = useState<EventDirection>(event?.direction ?? presetDirection ?? 'expense')
  const [name, setName] = useState(event?.name ?? '')
  const [dueDate, setDueDate] = useState(event?.dueDate ?? today)
  const [accountId, setAccountId] = useState(event?.accountId ?? accounts[0]?.id ?? '')
  const [toAccountId, setToAccountId] = useState(event?.toAccountId ?? accounts[1]?.id ?? '')
  const account = data.accounts.find((a) => a.id === accountId)
  const toAccount = data.accounts.find((a) => a.id === toAccountId)
  const currency: CurrencyCode = account?.currency ?? data.settings.baseCurrency
  const [amount, setAmount] = useState(event?.amountMinor != null ? formatMinorPlain(event.amountMinor, event.currency) : '')
  const [toAmount, setToAmount] = useState(
    event?.toAmountMinor != null && event.toCurrency ? formatMinorPlain(event.toAmountMinor, event.toCurrency) : '',
  )
  const [fee, setFee] = useState(event?.feeMinor ? formatMinorPlain(event.feeMinor, event.currency) : '')
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'planned')
  const [paidDate, setPaidDate] = useState(event?.paidDate ?? today)
  const [category, setCategory] = useState(event?.category ?? '')
  const [debtId, setDebtId] = useState(event?.debtId ?? '')
  const [interest, setInterest] = useState(event?.interestMinor ? formatMinorPlain(event.interestMinor, event.currency) : '')
  const [note, setNote] = useState(event?.note ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const crossCurrency = direction === 'transfer' && toAccount !== undefined && toAccount.currency !== currency

  const submit = () => {
    const next: Errors = {}
    if (!name.trim()) next.name = '名前を入力してください'
    const dueError = validateDate(dueDate)
    if (dueError) next.dueDate = dueError
    if (!account) next.account = '口座を選択してください'
    const parsed = parseOptionalMoney(amount, currency)
    if (parsed.error) next.amount = parsed.error
    else if (parsed.minor === null && status === 'paid') next.amount = '完了済みにするには金額が必要です'
    let toAmountMinor: number | null | undefined
    let feeMinor: number | undefined
    if (direction === 'transfer') {
      if (!toAccount) next.toAccount = '振替先を選択してください'
      else if (toAccount.id === accountId) next.toAccount = '振替元と異なる口座を選択してください'
      if (crossCurrency && toAccount) {
        const parsedTo = parseOptionalMoney(toAmount, toAccount.currency)
        if (parsedTo.error) next.toAmount = parsedTo.error
        toAmountMinor = parsedTo.minor
      }
      if (fee.trim()) {
        const parsedFee = parseRequiredMoney(fee, currency)
        if (parsedFee.error) next.fee = parsedFee.error
        feeMinor = parsedFee.minor ?? undefined
      }
    }
    let interestMinor: number | undefined
    if (direction === 'expense' && debtId && interest.trim()) {
      const parsedInterest = parseRequiredMoney(interest, currency)
      if (parsedInterest.error) next.interest = parsedInterest.error
      else if (parsed.minor !== null && (parsedInterest.minor ?? 0) > parsed.minor) next.interest = '利息は支払額以下にしてください'
      interestMinor = parsedInterest.minor ?? undefined
    }
    if (status === 'paid') {
      const paidError = validateDate(paidDate, '完了日')
      if (paidError) next.paidDate = paidError
    }
    setErrors(next)
    if (Object.keys(next).length > 0 || !account) return
    const ok = update((d) =>
      saveEvent(d, {
        id: event?.id ?? newId(),
        name: name.trim(),
        direction,
        dueDate,
        amountMinor: parsed.minor,
        currency,
        accountId,
        status,
        paidDate: status === 'paid' ? paidDate : undefined,
        sourceRuleId: event?.sourceRuleId,
        occurrenceKey: event?.occurrenceKey,
        toAccountId: direction === 'transfer' ? toAccountId : undefined,
        toAmountMinor: direction === 'transfer' && crossCurrency ? (toAmountMinor ?? null) : undefined,
        toCurrency: direction === 'transfer' && toAccount ? toAccount.currency : undefined,
        feeMinor: direction === 'transfer' ? feeMinor : undefined,
        debtId: direction === 'expense' && debtId ? debtId : undefined,
        interestMinor: direction === 'expense' && debtId ? interestMinor : undefined,
        category: trimOrUndefined(category),
        note: trimOrUndefined(note),
      }),
    )
    if (ok) onClose()
  }

  return (
    <Modal open title={event ? '単発の予定を編集' : '単発の予定を追加'} onClose={onClose} onSubmit={submit} footer={<FormFooter onCancel={onClose} />}>
      <FormGrid>
        {!event ? (
          <div className="span-2">
            <Segmented
              label="種類"
              value={direction}
              onChange={(value) => {
                setDirection(value)
                if (status === 'paid') setStatus('planned')
              }}
              options={(['expense', 'income', 'transfer'] as const).map((value) => ({ value, label: DIRECTION_LABELS[value] }))}
            />
          </div>
        ) : null}
        <Field label="名前" error={errors.name} className="span-2">
          {(props) => (
            <TextInput
              {...props}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={direction === 'income' ? '例: 業務委託の報酬' : direction === 'transfer' ? '例: 引き落とし口座へ資金移動' : '例: 年会費、保険料'}
              autoFocus
            />
          )}
        </Field>
        <Field label={direction === 'income' ? '入金予定日' : direction === 'transfer' ? '振替日' : '支払日'} error={errors.dueDate}>
          {(props) => <TextInput {...props} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}
        </Field>
        <Field label={direction === 'income' ? '入金先の口座' : direction === 'transfer' ? '振替元の口座' : '支払う口座'} error={errors.account}>
          {(props) => (
            <Select {...props} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={`金額 (${currency})`} error={errors.amount} hint="空欄 = 金額未確定">
          {(props) => <MoneyInput {...props} currency={currency} value={amount} onChange={setAmount} placeholder="未確定" />}
        </Field>
        <Field label="状態">
          {(props) => (
            <Select {...props} value={status} onChange={(e) => setStatus(e.target.value as EventStatus)}>
              {EVENT_STATUS_OPTIONS[direction].map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {direction === 'transfer' ? (
          <>
            <Field label="振替先の口座" error={errors.toAccount}>
              {(props) => (
                <Select {...props} value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                  {accounts
                    .filter((a) => a.id !== accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency}){a.includeInAssets ? '' : ' — 資産外'}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <Field label={`手数料 (${currency}、任意)`} error={errors.fee}>
              {(props) => <MoneyInput {...props} currency={currency} value={fee} onChange={setFee} placeholder="0" />}
            </Field>
            {crossCurrency && toAccount ? (
              <Field label={`入金額 (${toAccount.currency})`} error={errors.toAmount} hint="通貨が異なる振替は、着金額を入力してください。" className="span-2">
                {(props) => <MoneyInput {...props} currency={toAccount.currency} value={toAmount} onChange={setToAmount} placeholder="未確定" />}
              </Field>
            ) : null}
          </>
        ) : null}
        {status === 'paid' ? (
          <Field label="完了日" error={errors.paidDate}>
            {(props) => <TextInput {...props} type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />}
          </Field>
        ) : null}
        {direction === 'expense' && data.debts.length > 0 ? (
          <>
            <Field label="負債の返済 (任意)">
              {(props) => (
                <Select {...props} value={debtId} onChange={(e) => setDebtId(e.target.value)}>
                  <option value="">関連付けない</option>
                  {data.debts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {debtId ? (
              <Field label={`うち利息 (${currency})`} error={errors.interest} hint="残りは元本の返済として扱います。">
                {(props) => <MoneyInput {...props} currency={currency} value={interest} onChange={setInterest} placeholder="0" />}
              </Field>
            ) : null}
          </>
        ) : null}
        <Field label="カテゴリ (任意)">
          {(props) => <TextInput {...props} value={category} onChange={(e) => setCategory(e.target.value)} />}
        </Field>
        <Field label="メモ (任意)" className="span-2">
          {(props) => <TextArea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </FormGrid>
    </Modal>
  )
}

const PAID_LABELS: Record<EventDirection, string> = { expense: '支払済み', income: '入金済み', transfer: '振替済み' }

/** Edit, move, skip or complete ONE occurrence of a recurring rule (stored as an override). */
export function OccurrenceModal({ rule, originalDate, onClose }: { rule: RecurringPayment; originalDate: ISODate; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const { toast } = useFeedback()
  const today = useToday()
  const f = useFormat()
  const key = occurrenceKey(rule.id, originalDate)
  const existing = data.scheduledEvents.find((e) => e.occurrenceKey === key)
  const card = rule.cardId ? data.cards.find((c) => c.id === rule.cardId) : undefined
  const fundingAccount = data.accounts.find((a) => a.id === (rule.route === 'account' ? rule.accountId : card?.paymentAccountId))
  const amountEditable = rule.route === 'account' || fundingAccount?.currency === rule.currency
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? originalDate)
  const [amount, setAmount] = useState(formatMinorPlain(existing?.amountMinor ?? rule.amountMinor, rule.currency))
  const [status, setStatus] = useState<EventStatus>(existing?.status === 'cancelled' ? 'confirmed' : (existing?.status ?? 'confirmed'))
  const [paidDate, setPaidDate] = useState(existing?.paidDate ?? today)
  const [errors, setErrors] = useState<Errors>({})

  const apply = (changes: Parameters<typeof overrideOccurrence>[3], message: string) => {
    const ok = update((d) => overrideOccurrence(d, rule, originalDate, changes))
    if (ok) {
      toast({ tone: 'success', title: message })
      onClose()
    }
  }

  const submit = () => {
    const next: Errors = {}
    const dueError = validateDate(dueDate)
    if (dueError) next.dueDate = dueError
    const parsed = amountEditable ? parseRequiredMoney(amount, rule.currency) : { minor: null, error: null }
    if (parsed.error) next.amount = parsed.error
    if (status === 'paid') {
      const paidError = validateDate(paidDate, '支払日')
      if (paidError) next.paidDate = paidError
    }
    setErrors(next)
    if (Object.keys(next).length > 0) return
    apply(
      {
        dueDate,
        ...(amountEditable ? { amountMinor: parsed.minor } : {}),
        status,
        paidDate: status === 'paid' ? paidDate : undefined,
      },
      'この回の予定を更新しました',
    )
  }

  return (
    <Modal
      open
      size="sm"
      title={`${rule.name} — ${f.date(originalDate)} の回`}
      description="この回だけを変更します。他の回や定期の予定の設定は変わりません。"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          {existing ? (
            <Button
              variant="ghost"
              onClick={() => {
                const ok = update((d) => restoreOccurrence(d, key))
                if (ok) {
                  toast({ tone: 'success', title: '元の予定に戻しました' })
                  onClose()
                }
              }}
            >
              元に戻す
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => apply({ status: 'cancelled', paidDate: undefined }, 'この回をスキップしました')}>
            この回をスキップ
          </Button>
          <Button variant="primary" type="submit">
            保存
          </Button>
        </>
      }
    >
      {existing?.status === 'cancelled' ? <p className="notice notice-info">この回は現在スキップされています。保存すると予定に戻ります。</p> : null}
      <FormGrid columns={1}>
        <Field label="日付" error={errors.dueDate}>
          {(props) => <TextInput {...props} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}
        </Field>
        <Field
          label={`金額 (${rule.currency})`}
          error={errors.amount}
          hint={amountEditable ? undefined : '外貨のカード利用は金額を変更できません。請求額で調整してください。'}
        >
          {(props) => <MoneyInput {...props} currency={rule.currency} value={amount} onChange={setAmount} disabled={!amountEditable} />}
        </Field>
        <Field label="状態">
          {(props) => (
            <Select {...props} value={status} onChange={(e) => setStatus(e.target.value as EventStatus)}>
              <option value="confirmed">予定どおり</option>
              <option value="paid">{PAID_LABELS[rule.direction]}</option>
            </Select>
          )}
        </Field>
        {status === 'paid' ? (
          <Field label="完了日" error={errors.paidDate} hint="残高は自動では変わりません。必要に応じて残高を更新してください。">
            {(props) => <TextInput {...props} type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />}
          </Field>
        ) : null}
      </FormGrid>
    </Modal>
  )
}

/** Mark a bill or event as paid. Never changes an observed balance. */
export function MarkPaidModal({ item, onClose }: { item: PaymentItem; onClose: () => void }) {
  const data = useFinanceData()
  const { update } = useFinance()
  const { toast } = useFeedback()
  const today = useToday()
  const f = useFormat()
  const [paidDate, setPaidDate] = useState(item.date <= today ? item.date : today)
  const [error, setError] = useState<string | null>(null)
  const accountName = data.accounts.find((a) => a.id === item.accountId)?.name ?? '口座'

  const submit = () => {
    const dateError = validateDate(paidDate, '支払日')
    setError(dateError)
    if (dateError) return
    let ok = false
    if (item.billId) {
      const billId = item.billId
      ok = update((d) => markBillPaid(d, billId, paidDate))
    } else if (item.eventId) {
      const eventId = item.eventId
      ok = update((d) => {
        const event = d.scheduledEvents.find((e) => e.id === eventId)
        if (!event) return d
        return saveEvent(d, { ...event, status: 'paid', paidDate })
      })
    } else if (item.ruleId && item.originalDate) {
      const rule = data.recurringPayments.find((r) => r.id === item.ruleId)
      const originalDate = item.originalDate
      if (rule) ok = update((d) => overrideOccurrence(d, rule, originalDate, { status: 'paid', paidDate }))
    }
    if (ok) {
      toast({
        tone: 'success',
        title: `${PAID_LABELS[item.direction]}にしました`,
        message: `${accountName} の残高は自動では変わりません。引き落とし後に残高を記録してください。`,
      })
      onClose()
    }
  }

  return (
    <Modal
      open
      size="sm"
      title={`${PAID_LABELS[item.direction]}にする`}
      description={`${item.name} — ${f.maybeMoney(item.amountMinor, item.currency)}`}
      onClose={onClose}
      onSubmit={submit}
      footer={<FormFooter onCancel={onClose} submitLabel="記録する" />}
    >
      <Field label="完了日" error={error} hint="記録日以降の完了分は、次に残高を記録するまで予測から差し引かれます。">
        {(props) => <TextInput {...props} type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />}
      </Field>
    </Modal>
  )
}
