import { ChevronDown, ChevronUp, Info } from 'lucide-react'
import { useState } from 'react'
import type { AccountFunding } from '../../domain/funding'
import { useFormat } from '../../hooks/useFormat'
import { FLOW_FLAG_LABELS, REASON_LABELS, RECURRING_INCOME_HINT, SEVERITY_DESCRIPTIONS } from '../../i18n/ja'
import { SeverityBadge, Tag } from '../ui/Status'
import { fundingHeadline } from './paymentHelpers'

function FundingTimeline({ result }: { result: AccountFunding }) {
  const f = useFormat()
  const currency = result.currency
  return (
    <div className="table-scroll">
      <table className="data-table compact timeline-table">
        <thead>
          <tr>
            <th scope="col">日付</th>
            <th scope="col">内容</th>
            <th scope="col" className="num">
              金額
            </th>
            <th scope="col" className="num">
              予測残高
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="row-muted">
            <td>{result.observation ? f.date(result.observation.date, 'numeric') : '—'}</td>
            <td>記録済みの残高</td>
            <td className="num" />
            <td className="num">{result.observation ? f.money(result.observation.amountMinor, currency) : '未登録'}</td>
          </tr>
          {result.days.map((day) =>
            day.flows.map((flow, index) => (
              <tr key={`${day.date}-${flow.item.key}`} className={day.balanceMinor !== null && day.balanceMinor < 0 ? 'row-negative' : undefined}>
                <td>{index === 0 ? f.date(day.date, 'numeric') : ''}</td>
                <td>
                  <span className="cell-main">{flow.item.name}</span>
                  {flow.flags.map((flag) => (
                    <Tag key={flag} tone={flag === 'overdue' || flag === 'currencyMismatch' ? 'danger' : flag === 'estimated' ? 'info' : 'warn'}>
                      {FLOW_FLAG_LABELS[flag]}
                    </Tag>
                  ))}
                </td>
                <td className="num">{flow.deltaMinor === null ? '未確定' : f.money(flow.deltaMinor, currency, { signDisplay: 'exceptZero' })}</td>
                <td className="num">
                  {index === day.flows.length - 1 ? (day.balanceMinor === null ? '—' : f.money(day.balanceMinor, currency)) : ''}
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
      {result.excludedInflows.length > 0 ? (
        <p className="chart-note">
          <Info size={13} aria-hidden /> 未確定の入金 {result.excludedInflows.length} 件は、保守的な計算では含めていません。
          {result.excludedInflows.some((flow) => flow.item.source === 'recurring') ? RECURRING_INCOME_HINT : ''}
        </p>
      ) : null}
    </div>
  )
}

export function FundingCard({ result, defaultOpen = false }: { result: AccountFunding; defaultOpen?: boolean }) {
  const f = useFormat()
  const [open, setOpen] = useState(defaultOpen)
  const currency = result.currency
  return (
    <article className={`funding-card severity-${result.severity}`}>
      <header className="funding-card-header">
        <SeverityBadge severity={result.severity} />
        <div className="funding-card-title">
          <h3>{result.account.name}</h3>
          <p>{fundingHeadline(result, f)}</p>
        </div>
      </header>
      <dl className="funding-figures">
        <div>
          <dt>記録済み残高</dt>
          <dd>
            {result.observation ? f.money(result.observation.amountMinor, currency) : '未登録'}
            {result.observation ? <span className="muted"> ({f.date(result.observation.date, 'short')})</span> : null}
          </dd>
        </div>
        <div>
          <dt>期間内の引き落とし</dt>
          <dd>
            {f.money(result.totalKnownOutflowMinor, currency)}
            <span className="muted"> ({result.outflowCount}件)</span>
          </dd>
        </div>
        <div>
          <dt>最低予測残高</dt>
          <dd className={result.lowestBalanceMinor !== null && result.lowestBalanceMinor < 0 ? 'negative' : undefined}>
            {result.lowestBalanceMinor === null ? '—' : f.money(result.lowestBalanceMinor, currency)}
          </dd>
        </div>
        <div>
          <dt>必要な追加入金</dt>
          <dd className={result.fundingNeededMinor > 0 ? 'negative strong' : undefined}>
            {f.money(result.fundingNeededMinor, currency)}
          </dd>
        </div>
      </dl>
      {result.reasons.length > 0 ? (
        <ul className="reason-list">
          {result.reasons.map((reason) => (
            <li key={reason}>{REASON_LABELS[reason]}</li>
          ))}
        </ul>
      ) : null}
      {result.confidence === 'estimated' ? <p className="muted small">見込み額を含む計算です。</p> : null}
      {result.days.length > 0 ? (
        <>
          <button type="button" className="link-button disclosure" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
            {open ? '推移を閉じる' : '残高の推移を見る'}
          </button>
          {open ? <FundingTimeline result={result} /> : null}
        </>
      ) : null}
    </article>
  )
}

export function SeverityLegend() {
  return (
    <ul className="severity-legend">
      {(['critical', 'warning', 'planned', 'review', 'funded'] as const).map((severity) => (
        <li key={severity}>
          <SeverityBadge severity={severity} size="sm" />
          <span className="muted">{SEVERITY_DESCRIPTIONS[severity]}</span>
        </li>
      ))}
    </ul>
  )
}
