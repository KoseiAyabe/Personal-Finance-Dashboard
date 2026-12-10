import { addDays, addMonthsToMonth, clampedDate, monthOf, type ISODate, type ISOMonth } from './dates'
import { cardChargesBetween, type PaymentItem } from './items'
import { convertMinorExact, roundHalfAwayFromZero } from './money'
import type { Card, FinanceData } from './schema'

/**
 * Card billing model:
 * - billingMonth = statement closing month (`YYYY-MM`).
 * - A charge on day d belongs to the statement closing in its own month when d <= closingDay
 *   (clamped to the month's last day), otherwise to the next month's statement.
 * - The default debit date is paymentDay of (billingMonth + paymentMonthOffset), clamped.
 *   Public holidays are NOT adjusted: users enter the issuer-confirmed date on the bill.
 */
export function hasClosingMapping(card: Card): boolean {
  return card.closingDay !== undefined
}

export function billingMonthForCharge(card: Card, chargeDate: ISODate): ISOMonth | null {
  if (card.closingDay === undefined) return null
  const month = monthOf(chargeDate)
  return chargeDate <= clampedDate(month, card.closingDay) ? month : addMonthsToMonth(month, 1)
}

export function defaultDueDate(card: Card, billingMonth: ISOMonth): ISODate {
  return clampedDate(addMonthsToMonth(billingMonth, card.paymentMonthOffset), card.paymentDay)
}

/** Charge dates covered by the statement closing in `billingMonth` (inclusive), or null without a closing day. */
export function billingPeriod(card: Card, billingMonth: ISOMonth): { start: ISODate; end: ISODate } | null {
  if (card.closingDay === undefined) return null
  const end = clampedDate(billingMonth, card.closingDay)
  const start = addDays(clampedDate(addMonthsToMonth(billingMonth, -1), card.closingDay), 1)
  return { start, end }
}

/** Billing months whose default debit date falls in [from, to]. */
export function billingMonthsDueBetween(card: Card, from: ISODate, to: ISODate): ISOMonth[] {
  const months: ISOMonth[] = []
  const last = monthOf(to)
  for (let dueMonth = monthOf(from); dueMonth <= last; dueMonth = addMonthsToMonth(dueMonth, 1)) {
    const billingMonth = addMonthsToMonth(dueMonth, -card.paymentMonthOffset)
    const due = defaultDueDate(card, billingMonth)
    if (due >= from && due <= to) months.push(billingMonth)
  }
  return months
}

/**
 * Generated bill estimates from card-linked recurring charges, for billing months that have
 * no explicit bill. An explicit bill (estimated, confirmed, paid or cancelled) always replaces
 * the estimate, so the underlying charges are never counted twice.
 */
export function estimatedCardBills(data: FinanceData, from: ISODate, to: ISODate): PaymentItem[] {
  const { baseCurrency } = data.settings
  const rates = data.exchangeRates.ratesToBase
  const items: PaymentItem[] = []
  for (const card of data.cards) {
    if (card.archived || !hasClosingMapping(card)) continue
    for (const billingMonth of billingMonthsDueBetween(card, from, to)) {
      if (data.cardBills.some((bill) => bill.cardId === card.id && bill.billingMonth === billingMonth)) continue
      const period = billingPeriod(card, billingMonth)
      if (!period) continue
      const charges = cardChargesBetween(data, period.start, period.end).filter(
        (item) => item.cardId === card.id && item.direction === 'expense',
      )
      if (charges.length === 0) continue
      let exact: number | null = 0
      for (const charge of charges) {
        const converted =
          charge.amountMinor === null
            ? null
            : convertMinorExact(charge.amountMinor, charge.currency, card.currency, baseCurrency, rates)
        exact = converted === null || exact === null ? null : exact + converted
      }
      const amountMinor = exact === null ? null : roundHalfAwayFromZero(exact)
      items.push({
        key: `est:${card.id}:${billingMonth}`,
        source: 'estimatedBill',
        date: defaultDueDate(card, billingMonth),
        name: card.name,
        direction: 'expense',
        amountMinor,
        currency: card.currency,
        accountId: card.paymentAccountId,
        cardId: card.id,
        status: 'estimated',
        certainty: amountMinor === null ? 'unknown' : 'estimated',
        isCardCharge: false,
        billingMonth,
        estimateChargeCount: charges.length,
      })
    }
  }
  return items
}

/**
 * Card charges on cards without a closing day: they cannot be mapped to a bill, so they are
 * shown separately and the user is asked to enter the bill amount/date instead of guessing.
 */
export function unmappedCardCharges(data: FinanceData, from: ISODate, to: ISODate): PaymentItem[] {
  const unmapped = new Set(data.cards.filter((card) => !card.archived && !hasClosingMapping(card)).map((c) => c.id))
  return cardChargesBetween(data, from, to).filter((item) => item.cardId !== undefined && unmapped.has(item.cardId))
}
