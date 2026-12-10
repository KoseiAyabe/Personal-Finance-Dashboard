import { z } from 'zod'
import { CURRENCY_CODES } from './currency'
import { isValidISODate, isValidISOMonth } from './dates'

/** Current on-disk schema version. Bump and add a migration when the format changes. */
export const SCHEMA_VERSION = 1

const id = z.string().trim().min(1).max(120)
const name = z.string().trim().min(1).max(80)
const note = z.string().max(500).optional()
const isoDate = z.string().refine(isValidISODate, { message: 'YYYY-MM-DD 形式の有効な日付が必要です' })
const isoMonth = z.string().refine(isValidISOMonth, { message: 'YYYY-MM 形式の月が必要です' })
const timestamp = z.iso.datetime()
const minor = z.number().int().refine(Number.isSafeInteger, { message: '金額が安全な整数範囲を超えています' })
const nonNegativeMinor = minor.refine((v) => v >= 0, { message: '金額は 0 以上である必要があります' })
const dayOfMonth = z.number().int().min(1).max(31)

export const currencySchema = z.enum(CURRENCY_CODES)
export const ratesToBaseSchema = z.partialRecord(currencySchema, z.number().positive().finite())

export const settingsSchema = z
  .object({
    baseCurrency: currencySchema,
    locale: z.string().min(2).max(35),
    alertDays: z.number().int().min(0).max(90).default(7),
    criticalDays: z.number().int().min(0).max(90).default(3),
    forecastMonths: z.number().int().min(1).max(12).default(6),
    emergencyFundMinor: nonNegativeMinor.optional(),
    /** Balances older than this many days are treated as stale ("needs review"). */
    staleBalanceDays: z.number().int().min(1).max(365).default(31),
  })
  .refine((s) => s.criticalDays <= s.alertDays, {
    message: 'criticalDays は alertDays 以下である必要があります',
    path: ['criticalDays'],
  })

export const exchangeRatesSchema = z.object({
  asOfDate: isoDate,
  ratesToBase: ratesToBaseSchema,
})

export const accountTypeSchema = z.enum(['bank', 'wallet', 'cash', 'other'])

export const accountSchema = z.object({
  id,
  name,
  type: accountTypeSchema,
  currency: currencySchema,
  archived: z.boolean().default(false),
  includeInAssets: z.boolean().default(true),
  /** Provider label shared by per-currency entries of one multi-currency wallet. */
  group: z.string().trim().max(80).optional(),
  note,
})

export const balanceEntrySchema = z.object({
  accountId: id,
  amountMinor: minor,
  note,
})

export const snapshotKindSchema = z.enum(['complete', 'partial'])

export const balanceSnapshotSchema = z.object({
  id,
  asOfDate: isoDate,
  recordedAt: timestamp,
  baseCurrency: currencySchema,
  ratesToBase: ratesToBaseSchema,
  balances: z.array(balanceEntrySchema).min(1),
  /** complete = every active owned account observed; partial = individual updates. */
  kind: snapshotKindSchema.default('complete'),
  note,
  correctedAt: timestamp.optional(),
})

export const cardSchema = z.object({
  id,
  name,
  currency: currencySchema,
  paymentAccountId: id,
  paymentDay: dayOfMonth,
  /** Statement closing day; 31 means the last day of the month. Optional. */
  closingDay: dayOfMonth.optional(),
  /** Months between statement closing month and debit month (typically 1). */
  paymentMonthOffset: z.number().int().min(0).max(3).default(1),
  archived: z.boolean().default(false),
  note,
})

export const billStatusSchema = z.enum(['estimated', 'confirmed', 'paid', 'cancelled'])

export const cardBillSchema = z.object({
  id,
  cardId: id,
  /** Statement closing month (`YYYY-MM`). One bill per card and month. */
  billingMonth: isoMonth,
  dueDate: isoDate,
  /** null = amount not known yet (never treated as zero). */
  amountMinor: nonNegativeMinor.nullable(),
  currency: currencySchema,
  paymentAccountId: id,
  status: billStatusSchema,
  paidDate: isoDate.optional(),
  note,
})

export const frequencySchema = z.enum(['weekly', 'monthly', 'yearly'])
export const routeSchema = z.enum(['account', 'card'])
export const recurringDirectionSchema = z.enum(['expense', 'income', 'transfer'])

export const recurringPaymentSchema = z
  .object({
    id,
    name,
    direction: recurringDirectionSchema.default('expense'),
    amountMinor: nonNegativeMinor,
    currency: currencySchema,
    frequency: frequencySchema,
    startDate: isoDate,
    /** Inclusive. */
    endDate: isoDate.optional(),
    route: routeSchema,
    accountId: id.optional(),
    cardId: id.optional(),
    category: z.string().trim().max(40).default('other'),
    active: z.boolean().default(true),
    /**
     * Income only: each occurrence counts as confirmed (e.g. a salary with a fixed amount and
     * date), so the conservative view includes it. Omitted = expected income only.
     */
    confirmedIncome: z.boolean().optional(),
    /**
     * Transfer only: the account receiving the money. It has the source account's currency, so
     * the same amount arrives. Each occurrence counts as confirmed on both sides.
     */
    toAccountId: id.optional(),
    /** Transfer only: fee charged to the source account per occurrence, in its currency. */
    feeMinor: nonNegativeMinor.optional(),
    note,
  })
  .superRefine((rule, ctx) => {
    if (rule.route === 'account' && !rule.accountId) {
      ctx.addIssue({ code: 'custom', message: '引き落とし口座が必要です', path: ['accountId'] })
    }
    if (rule.route === 'card' && !rule.cardId) {
      ctx.addIssue({ code: 'custom', message: 'カードが必要です', path: ['cardId'] })
    }
    if (rule.route === 'card' && rule.direction === 'income') {
      ctx.addIssue({ code: 'custom', message: '収入はカード経由にできません', path: ['route'] })
    }
    if (rule.direction === 'transfer') {
      if (rule.route !== 'account') ctx.addIssue({ code: 'custom', message: '振替はカード経由にできません', path: ['route'] })
      if (!rule.toAccountId) ctx.addIssue({ code: 'custom', message: '振替先の口座が必要です', path: ['toAccountId'] })
      else if (rule.toAccountId === rule.accountId) {
        ctx.addIssue({ code: 'custom', message: '振替元と振替先が同じです', path: ['toAccountId'] })
      }
    } else {
      if (rule.toAccountId) ctx.addIssue({ code: 'custom', message: '振替先は振替にだけ指定できます', path: ['toAccountId'] })
      if (rule.feeMinor !== undefined) ctx.addIssue({ code: 'custom', message: '手数料は振替にだけ指定できます', path: ['feeMinor'] })
    }
    if (rule.endDate && rule.endDate < rule.startDate) {
      ctx.addIssue({ code: 'custom', message: '終了日は開始日以降にしてください', path: ['endDate'] })
    }
  })

export const eventDirectionSchema = z.enum(['income', 'expense', 'transfer'])
export const eventStatusSchema = z.enum(['planned', 'confirmed', 'paid', 'cancelled'])

export const scheduledEventSchema = z
  .object({
    id,
    name,
    direction: eventDirectionSchema,
    dueDate: isoDate,
    /** null = unknown amount. For transfers: amount leaving the source account. */
    amountMinor: nonNegativeMinor.nullable(),
    currency: currencySchema,
    accountId: id,
    status: eventStatusSchema,
    paidDate: isoDate.optional(),
    /** Set when this event overrides one occurrence of a recurring rule. */
    sourceRuleId: id.optional(),
    /** `${ruleId}:${originalDate}` — stable key of the overridden occurrence. */
    occurrenceKey: z.string().max(200).optional(),
    toAccountId: id.optional(),
    toAmountMinor: nonNegativeMinor.nullable().optional(),
    toCurrency: currencySchema.optional(),
    /** Explicit transfer fee charged to the source account, in its currency. */
    feeMinor: nonNegativeMinor.optional(),
    /** P1: debt repayment linkage. interestMinor is the interest part of amountMinor. */
    debtId: id.optional(),
    interestMinor: nonNegativeMinor.optional(),
    category: z.string().trim().max(40).optional(),
    note,
  })
  .superRefine((event, ctx) => {
    if (event.direction === 'transfer' && !event.toAccountId) {
      ctx.addIssue({ code: 'custom', message: '振替先の口座が必要です', path: ['toAccountId'] })
    }
    if (event.direction === 'transfer' && event.toAccountId === event.accountId) {
      ctx.addIssue({ code: 'custom', message: '振替元と振替先が同じです', path: ['toAccountId'] })
    }
    if ((event.sourceRuleId && !event.occurrenceKey) || (!event.sourceRuleId && event.occurrenceKey)) {
      ctx.addIssue({ code: 'custom', message: 'sourceRuleId と occurrenceKey は両方必要です', path: ['occurrenceKey'] })
    }
    if (event.interestMinor !== undefined && event.amountMinor !== null && event.interestMinor > event.amountMinor) {
      ctx.addIssue({ code: 'custom', message: '利息が支払額を超えています', path: ['interestMinor'] })
    }
  })

export const debtSchema = z.object({
  id,
  name,
  currency: currencySchema,
  outstandingPrincipalMinor: nonNegativeMinor,
  asOfDate: isoDate,
  /** Annual nominal rate in percent (e.g. 1.5 = 1.5%). Used only for clearly-labelled estimates. */
  annualInterestRate: z.number().min(0).max(100).optional(),
  minimumPaymentMinor: nonNegativeMinor.optional(),
  linkedPaymentRuleId: id.optional(),
  targetPayoffDate: isoDate.optional(),
  note,
})

export const goalSchema = z.object({
  id,
  name,
  targetMinor: nonNegativeMinor,
  currency: currencySchema,
  targetDate: isoDate.optional(),
  linkedAccountIds: z.array(id).default([]),
  note,
})

export const financeDataSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  settings: settingsSchema,
  exchangeRates: exchangeRatesSchema,
  accounts: z.array(accountSchema),
  balanceHistory: z.array(balanceSnapshotSchema),
  cards: z.array(cardSchema),
  cardBills: z.array(cardBillSchema),
  recurringPayments: z.array(recurringPaymentSchema),
  scheduledEvents: z.array(scheduledEventSchema),
  debts: z.array(debtSchema).default([]),
  goals: z.array(goalSchema).default([]),
})

export type Settings = z.infer<typeof settingsSchema>
export type ExchangeRates = z.infer<typeof exchangeRatesSchema>
export type AccountType = z.infer<typeof accountTypeSchema>
export type Account = z.infer<typeof accountSchema>
export type BalanceEntry = z.infer<typeof balanceEntrySchema>
export type SnapshotKind = z.infer<typeof snapshotKindSchema>
export type BalanceSnapshot = z.infer<typeof balanceSnapshotSchema>
export type Card = z.infer<typeof cardSchema>
export type BillStatus = z.infer<typeof billStatusSchema>
export type CardBill = z.infer<typeof cardBillSchema>
export type Frequency = z.infer<typeof frequencySchema>
export type PaymentRoute = z.infer<typeof routeSchema>
export type RecurringPayment = z.infer<typeof recurringPaymentSchema>
export type EventDirection = z.infer<typeof eventDirectionSchema>
export type EventStatus = z.infer<typeof eventStatusSchema>
export type ScheduledEvent = z.infer<typeof scheduledEventSchema>
export type Debt = z.infer<typeof debtSchema>
export type Goal = z.infer<typeof goalSchema>
export type FinanceData = z.infer<typeof financeDataSchema>
