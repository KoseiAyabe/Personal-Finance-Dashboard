/**
 * Japanese UI labels for enum-like values, centralized so an English dictionary can be added
 * later without touching domain code. Free-form copy lives next to its component.
 */
import type { CurrencyCode } from '../domain/currency'
import type { FlowFlag, ReviewReason, Severity } from '../domain/funding'
import type { EmergencyFundStatus, GoalStatus } from '../domain/goals'
import type { Certainty, ItemDirection, ItemStatus } from '../domain/items'
import type { MoneyParseError } from '../domain/money'
import type { AccountType, Frequency } from '../domain/schema'

export const NAV_LABELS = {
  dashboard: 'ダッシュボード',
  accounts: '口座・残高',
  payments: '支払い',
  planning: '資金計画',
  settings: '設定',
} as const

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  bank: '銀行',
  wallet: 'ウォレット',
  cash: '現金',
  other: 'その他',
}

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: '緊急',
  warning: '注意',
  planned: '予定',
  review: '要確認',
  funded: '資金確保',
}

export const SEVERITY_DESCRIPTIONS: Record<Severity, string> = {
  critical: '期限超過、または数日以内に残高不足',
  warning: '1週間以内に残高不足',
  planned: '期間内に残高不足の見込み',
  review: '情報が不足しているため判断できません',
  funded: '期間内の引き落とし資金は確保済み',
}

export const REASON_LABELS: Record<ReviewReason, string> = {
  overdue: '期限を過ぎた未払いがあります',
  noBalance: '残高が未登録です',
  staleBalance: '残高の記録が古くなっています',
  unknownAmount: '金額が未確定の支払いがあります',
  needsReconciliation: '残高記録日以前の支払いが未照合です',
  cardBillNeeded: '締め日未設定のカードの請求額が未登録です',
  currencyMismatch: '口座と異なる通貨の支払いがあります',
}

export const FLOW_FLAG_LABELS: Record<FlowFlag, string> = {
  overdue: '期限超過',
  reconcile: '要照合',
  sameDay: '記録日と同日',
  paidAfterObservation: '支払済み (残高未反映)',
  unknownAmount: '金額未確定',
  currencyMismatch: '通貨不一致',
  estimated: '見込み額',
}

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  scheduled: '定期',
  estimated: '見込み',
  planned: '予定',
  confirmed: '確定',
  paid: '支払済み',
  cancelled: '取消',
}

export function itemStatusLabel(status: ItemStatus, direction: ItemDirection): string {
  if (status === 'paid' && direction === 'income') return '入金済み'
  if (status === 'paid' && direction === 'transfer') return '振替済み'
  return ITEM_STATUS_LABELS[status]
}

export const CERTAINTY_LABELS: Record<Certainty, string> = {
  confirmed: '確定額',
  estimated: '見込み額',
  unknown: '金額未確定',
}

export const DIRECTION_LABELS: Record<ItemDirection, string> = {
  income: '収入',
  expense: '支出',
  transfer: '振替',
}

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  weekly: '毎週',
  monthly: '毎月',
  yearly: '毎年',
}

export const CURRENCY_NAMES: Record<CurrencyCode, string> = {
  JPY: '日本円',
  USD: '米ドル',
  EUR: 'ユーロ',
  GBP: '英ポンド',
  CAD: 'カナダドル',
  AUD: '豪ドル',
  NZD: 'NZドル',
  CHF: 'スイスフラン',
  SGD: 'シンガポールドル',
  HKD: '香港ドル',
  KRW: '韓国ウォン',
  CNY: '人民元',
}

export const MONEY_ERRORS: Record<MoneyParseError, string> = {
  empty: '金額を入力してください',
  invalid: '数値で入力してください',
  precision: 'この通貨で使える小数桁数を超えています',
  range: '金額が大きすぎます',
}

export const LOCALE_OPTIONS = [
  { value: 'ja-JP', label: '日本語 (ja-JP)' },
  { value: 'en-US', label: 'English (en-US)' },
  { value: 'en-GB', label: 'English (en-GB)' },
  { value: 'en-CA', label: 'English (en-CA)' },
  { value: 'en-NZ', label: 'English (en-NZ)' },
] as const

export const GOAL_STATUS: Record<GoalStatus, { label: string; tone: Severity | 'neutral' }> = {
  achieved: { label: '達成', tone: 'funded' },
  onTrack: { label: '順調', tone: 'funded' },
  behind: { label: '不足の見込み', tone: 'warning' },
  noDeadline: { label: '期日なし', tone: 'neutral' },
  noProjection: { label: '予測期間外', tone: 'neutral' },
  unlinked: { label: '口座が未設定', tone: 'review' },
  incomplete: { label: 'データ不足', tone: 'review' },
}

export const EMERGENCY_STATUS: Record<EmergencyFundStatus, { label: string; tone: Severity }> = {
  notSet: { label: '未設定', tone: 'review' },
  unknown: { label: '算出できません', tone: 'review' },
  ok: { label: '目安以上', tone: 'funded' },
  projectedBelow: { label: '下回る見込み', tone: 'warning' },
  below: { label: '目安を下回っています', tone: 'critical' },
}

/** Shown where expected recurring income was left out of a conservative calculation. */
export const RECURRING_INCOME_HINT = '給与などの定期収入は、定期支払いの設定で「確定した収入として扱う」をオンにすると含めます。'
