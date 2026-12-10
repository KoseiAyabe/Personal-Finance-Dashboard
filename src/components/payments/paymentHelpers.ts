import { useMemo } from 'react'
import type { FundingMode, AccountFunding } from '../../domain/funding'
import type { PaymentItem } from '../../domain/items'
import type { useFormat } from '../../hooks/useFormat'
import { REASON_LABELS } from '../../i18n/ja'
import { useFinanceData } from '../../state/financeContext'

export function useNames() {
  const data = useFinanceData()
  return useMemo(() => {
    const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
    const cards = new Map(data.cards.map((c) => [c.id, c.name]))
    return {
      account: (id?: string) => (id ? (accounts.get(id) ?? '不明な口座') : ''),
      card: (id?: string) => (id ? (cards.get(id) ?? '不明なカード') : ''),
    }
  }, [data.accounts, data.cards])
}

export function itemTarget(item: PaymentItem, names: ReturnType<typeof useNames>): string {
  if (item.isCardCharge) return names.card(item.cardId)
  if (item.direction === 'transfer') return `${names.account(item.accountId)} → ${names.account(item.toAccountId)}`
  if (item.source === 'bill' || item.source === 'estimatedBill') return `${names.account(item.accountId)} から引き落とし`
  return names.account(item.accountId)
}

export function fundingHeadline(result: AccountFunding, f: ReturnType<typeof useFormat>): string {
  const { severity } = result
  if (result.shortageDate) {
    const when =
      result.daysUntilShortage !== null && result.daysUntilShortage <= 0
        ? '既に'
        : `${f.date(result.shortageDate, 'monthDay')} に`
    return `${when}残高不足 — ${f.money(result.fundingNeededMinor, result.currency)} の入金が必要です`
  }
  if (severity === 'critical') return '期限を過ぎた未払いがあります'
  if (severity === 'review') return result.reasons.map((r) => REASON_LABELS[r]).join(' / ')
  if (result.outflowCount === 0) return '期間内の引き落とし予定はありません'
  return `期間内の引き落とし ${result.outflowCount} 件の資金は確保されています`
}

export const FUNDING_MODE_OPTIONS: readonly { value: FundingMode; label: string }[] = [
  { value: 'conservative', label: '保守的 (確定入金のみ)' },
  { value: 'forecast', label: '入金予定を含む' },
]
