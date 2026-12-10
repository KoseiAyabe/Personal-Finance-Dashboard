import {
  AlertOctagon,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  CircleHelp,
  CreditCard,
  Repeat,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { Severity } from '../../domain/funding'
import type { ItemDirection, ItemStatus } from '../../domain/items'
import { SEVERITY_LABELS, itemStatusLabel } from '../../i18n/ja'

const SEVERITY_ICONS: Record<Severity, LucideIcon> = {
  critical: AlertOctagon,
  warning: AlertTriangle,
  planned: CalendarClock,
  review: CircleHelp,
  funded: CheckCircle2,
}

/** Severity is always shown as icon + text, never color alone. */
export function SeverityBadge({ severity, size = 'md' }: { severity: Severity; size?: 'sm' | 'md' }) {
  const Icon = SEVERITY_ICONS[severity]
  return (
    <span className={`status status-${severity} status-${size}`}>
      <Icon size={size === 'sm' ? 13 : 15} aria-hidden />
      {SEVERITY_LABELS[severity]}
    </span>
  )
}

export function SeverityIcon({ severity, size = 18 }: { severity: Severity; size?: number }) {
  const Icon = SEVERITY_ICONS[severity]
  return <Icon size={size} className={`severity-icon severity-${severity}`} aria-hidden />
}

const ITEM_STATUS_ICONS: Record<ItemStatus, LucideIcon> = {
  scheduled: Repeat,
  estimated: CircleDashed,
  planned: CircleDot,
  confirmed: CheckCircle2,
  paid: CheckCircle2,
  cancelled: XCircle,
}

export function ItemStatusBadge({ status, direction }: { status: ItemStatus; direction: ItemDirection }) {
  const Icon = ITEM_STATUS_ICONS[status]
  return (
    <span className={`tag tag-${status}`}>
      <Icon size={12} aria-hidden />
      {itemStatusLabel(status, direction)}
    </span>
  )
}

export function CardChargeTag() {
  return (
    <span className="tag tag-card" title="カード利用分。銀行口座からは請求として引き落とされます">
      <CreditCard size={12} aria-hidden />
      カード利用
    </span>
  )
}

export function Tag({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'info' | 'warn' | 'danger' | 'good' }) {
  return <span className={`tag tag-tone-${tone}`}>{children}</span>
}

/** A status with a custom label, styled and iconified like the severity of the same tone. */
export function ToneBadge({ tone, label, size = 'md' }: { tone: Severity | 'neutral'; label: string; size?: 'sm' | 'md' }) {
  const Icon = tone === 'neutral' ? CircleDashed : SEVERITY_ICONS[tone]
  return (
    <span className={`status status-${tone} status-${size}`}>
      <Icon size={size === 'sm' ? 13 : 15} aria-hidden />
      {label}
    </span>
  )
}
