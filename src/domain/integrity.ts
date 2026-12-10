import type { FinanceData } from './schema'

export interface IntegrityIssue {
  path: string
  message: string
}

function findDuplicates(ids: string[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id)
    seen.add(id)
  }
  return [...duplicates]
}

/**
 * Referential-integrity and cross-record rules that a schema alone cannot express.
 * Any issue makes a file invalid for loading or saving.
 */
export function checkIntegrity(data: FinanceData): IntegrityIssue[] {
  const issues: IntegrityIssue[] = []
  const add = (path: string, message: string) => issues.push({ path, message })

  const collections = {
    accounts: data.accounts,
    balanceHistory: data.balanceHistory,
    cards: data.cards,
    cardBills: data.cardBills,
    recurringPayments: data.recurringPayments,
    scheduledEvents: data.scheduledEvents,
    debts: data.debts,
    goals: data.goals,
  }
  for (const [key, items] of Object.entries(collections)) {
    for (const dup of findDuplicates(items.map((item) => item.id))) {
      add(key, `ID が重複しています: ${dup}`)
    }
  }

  const accounts = new Map(data.accounts.map((a) => [a.id, a]))
  const cards = new Map(data.cards.map((c) => [c.id, c]))
  const rules = new Map(data.recurringPayments.map((r) => [r.id, r]))
  const base = data.settings.baseCurrency

  const baseRate = data.exchangeRates.ratesToBase[base]
  if (baseRate !== undefined && baseRate !== 1) {
    add('exchangeRates.ratesToBase', `基準通貨 ${base} のレートは 1 である必要があります`)
  }

  data.balanceHistory.forEach((snapshot, i) => {
    const seen = new Set<string>()
    snapshot.balances.forEach((entry, j) => {
      if (!accounts.has(entry.accountId)) {
        add(`balanceHistory[${i}].balances[${j}]`, `存在しない口座を参照しています: ${entry.accountId}`)
      }
      if (seen.has(entry.accountId)) {
        add(`balanceHistory[${i}].balances[${j}]`, `同じスナップショットに同じ口座が重複しています: ${entry.accountId}`)
      }
      seen.add(entry.accountId)
    })
    const snapshotBaseRate = snapshot.ratesToBase[snapshot.baseCurrency]
    if (snapshotBaseRate !== undefined && snapshotBaseRate !== 1) {
      add(`balanceHistory[${i}].ratesToBase`, '基準通貨のレートは 1 である必要があります')
    }
  })

  data.cards.forEach((card, i) => {
    const account = accounts.get(card.paymentAccountId)
    if (!account) {
      add(`cards[${i}]`, `存在しない引き落とし口座を参照しています: ${card.paymentAccountId}`)
    } else if (account.currency !== card.currency) {
      add(`cards[${i}]`, `カード「${card.name}」の通貨は引き落とし口座の通貨 (${account.currency}) と一致させてください`)
    }
  })

  const billKeys = new Set<string>()
  data.cardBills.forEach((bill, i) => {
    const card = cards.get(bill.cardId)
    if (!card) add(`cardBills[${i}]`, `存在しないカードを参照しています: ${bill.cardId}`)
    const account = accounts.get(bill.paymentAccountId)
    if (!account) {
      add(`cardBills[${i}]`, `存在しない口座を参照しています: ${bill.paymentAccountId}`)
    } else if (account.currency !== bill.currency) {
      add(`cardBills[${i}]`, `請求の通貨は引き落とし口座の通貨 (${account.currency}) と一致させてください`)
    }
    const key = `${bill.cardId}|${bill.billingMonth}`
    if (billKeys.has(key)) add(`cardBills[${i}]`, `同じカード・締め月の請求が重複しています: ${bill.billingMonth}`)
    billKeys.add(key)
  })

  data.recurringPayments.forEach((rule, i) => {
    if (rule.route === 'account') {
      const account = rule.accountId ? accounts.get(rule.accountId) : undefined
      if (!account) add(`recurringPayments[${i}]`, `存在しない口座を参照しています: ${rule.accountId ?? '-'}`)
      else if (account.currency !== rule.currency) {
        add(`recurringPayments[${i}]`, `「${rule.name}」の通貨は口座の通貨 (${account.currency}) と一致させてください`)
      }
    } else if (!rule.cardId || !cards.has(rule.cardId)) {
      add(`recurringPayments[${i}]`, `存在しないカードを参照しています: ${rule.cardId ?? '-'}`)
    }
    if (rule.direction === 'transfer' && rule.toAccountId) {
      const destination = accounts.get(rule.toAccountId)
      if (!destination) add(`recurringPayments[${i}]`, `存在しない振替先口座を参照しています: ${rule.toAccountId}`)
      else if (destination.currency !== rule.currency) {
        add(`recurringPayments[${i}]`, `「${rule.name}」の振替先は、振替元と同じ通貨 (${rule.currency}) の口座にしてください`)
      }
    }
  })

  const occurrenceKeys = new Set<string>()
  data.scheduledEvents.forEach((event, i) => {
    const account = accounts.get(event.accountId)
    if (!account) add(`scheduledEvents[${i}]`, `存在しない口座を参照しています: ${event.accountId}`)
    else if (account.currency !== event.currency) {
      add(`scheduledEvents[${i}]`, `「${event.name}」の通貨は口座の通貨 (${account.currency}) と一致させてください`)
    }
    if (event.toAccountId && !accounts.has(event.toAccountId)) {
      add(`scheduledEvents[${i}]`, `存在しない振替先口座を参照しています: ${event.toAccountId}`)
    }
    if (event.sourceRuleId && !rules.has(event.sourceRuleId)) {
      add(`scheduledEvents[${i}]`, `存在しない定期の予定を参照しています: ${event.sourceRuleId}`)
    }
    if (event.occurrenceKey) {
      if (occurrenceKeys.has(event.occurrenceKey)) {
        add(`scheduledEvents[${i}]`, `同じ回の上書きが重複しています: ${event.occurrenceKey}`)
      }
      occurrenceKeys.add(event.occurrenceKey)
    }
    if (event.debtId && !data.debts.some((d) => d.id === event.debtId)) {
      add(`scheduledEvents[${i}]`, `存在しない負債を参照しています: ${event.debtId}`)
    }
  })

  data.debts.forEach((debt, i) => {
    if (debt.linkedPaymentRuleId && !rules.has(debt.linkedPaymentRuleId)) {
      add(`debts[${i}]`, `存在しない定期の予定を参照しています: ${debt.linkedPaymentRuleId}`)
    }
  })

  data.goals.forEach((goal, i) => {
    for (const accountId of goal.linkedAccountIds) {
      if (!accounts.has(accountId)) add(`goals[${i}]`, `存在しない口座を参照しています: ${accountId}`)
    }
  })

  return issues
}
