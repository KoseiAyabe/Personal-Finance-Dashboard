import { AlertTriangle } from 'lucide-react'
import type { Forecast } from '../../domain/forecast'
import { useFormat } from '../../hooks/useFormat'
import { ACCOUNT_TYPE_LABELS } from '../../i18n/ja'
import { Tag } from '../ui/Status'

/** Consolidated monthly forecast: opening, in, out, fees/FX, closing, debt. */
export function ForecastTable({ forecast }: { forecast: Forecast }) {
  const f = useFormat()
  const currency = forecast.baseCurrency
  const hasDebts = forecast.debts.length > 0
  const dash = (minor: number, signed = false) => (minor === 0 ? '—' : f.money(minor, currency, signed ? { signDisplay: 'exceptZero' } : undefined))

  return (
    <div className="table-scroll">
      <table className="data-table compact forecast-table">
        <thead>
          <tr>
            <th scope="col">月</th>
            <th scope="col" className="num">
              月初
            </th>
            <th scope="col" className="num">
              入金
            </th>
            <th scope="col" className="num">
              出金
            </th>
            <th scope="col" className="num" title="振替手数料と、外貨の振替による為替・端数の差">
              手数料・為替差
            </th>
            <th scope="col" className="num">
              月末
            </th>
            <th scope="col" className="num">
              増減
            </th>
            {hasDebts ? (
              <th scope="col" className="num">
                負債残高
              </th>
            ) : null}
            <th scope="col">注記</th>
          </tr>
        </thead>
        <tbody>
          {forecast.months.map((m) => {
            const other = m.adjustmentMinor - m.feeMinor
            const net = m.closingMinor - m.openingMinor
            return (
              <tr key={m.month}>
                <th scope="row" className="nowrap">
                  {f.month(m.month)}
                </th>
                <td className="num">{f.money(m.openingMinor, currency)}</td>
                <td className="num">{dash(m.inflowMinor)}</td>
                <td className="num">{m.outflowMinor === 0 ? '—' : f.money(-m.outflowMinor, currency)}</td>
                <td className="num">{dash(other, true)}</td>
                <td className={`num strong${m.closingMinor < 0 ? ' negative' : ''}`}>
                  {m.closingMinor < 0 ? <AlertTriangle size={13} aria-label="残高不足" className="inline-icon" /> : null}
                  {f.money(m.closingMinor, currency)}
                </td>
                <td className={`num${net < 0 ? ' muted' : ''}`}>{dash(net, true)}</td>
                {hasDebts ? (
                  <td className="num">
                    {m.debtOutstandingMinor === null ? '換算不可' : f.money(m.debtOutstandingMinor, currency)}
                    {m.debtPrincipalMinor > 0 ? <span className="cell-sub">元本 {f.money(-m.debtPrincipalMinor, currency)}</span> : null}
                  </td>
                ) : null}
                <td>
                  <span className="tag-row">
                    {m.unknownCount > 0 ? <Tag tone="warn">金額未確定 {m.unknownCount} 件</Tag> : null}
                    {m.estimatedCount > 0 ? <Tag tone="info">見込み額 {m.estimatedCount} 件</Tag> : null}
                    {m.interestMinor > 0 ? (
                      <Tag tone="neutral">
                        利息 {f.money(m.interestMinor, currency)}
                        {m.interestEstimated ? ' (推定)' : ''}
                      </Tag>
                    ) : null}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Month-end balance of every account in its own currency; shortages are marked with an icon. */
export function AccountForecastTable({ forecast }: { forecast: Forecast }) {
  const f = useFormat()
  const rows = forecast.accounts.toSorted((a, b) => Number(b.consolidated) - Number(a.consolidated))
  return (
    <div className="table-scroll">
      <table className="data-table compact account-forecast">
        <thead>
          <tr>
            <th scope="col" className="sticky-col">
              口座
            </th>
            <th scope="col" className="num">
              起点の残高
            </th>
            {forecast.months.map((m) => (
              <th key={m.month} scope="col" className="num nowrap">
                {Number(m.month.slice(5))}月末
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.account.id} className={row.consolidated ? undefined : 'row-muted'}>
              <th scope="row" className="sticky-col">
                <span className="cell-main">{row.account.name}</span>
                <span className="cell-sub">
                  {ACCOUNT_TYPE_LABELS[row.account.type]} · {row.account.currency}
                  {!row.account.includeInAssets ? ' · 資産に含めない' : !row.consolidated ? ' · 合計から除外' : ''}
                </span>
              </th>
              {row.observation ? (
                <>
                  <td className="num">
                    {f.money(row.observation.amountMinor, row.account.currency)}
                    <span className="cell-sub">{f.date(row.observation.date, 'numeric')} 記録</span>
                  </td>
                  {row.months.map((m) => {
                    const short = m.lowestMinor < 0
                    // Only worth a second figure when the balance dips lower during the month than at its end.
                    const dippedMidMonth = short && m.lowestMinor < m.closingMinor
                    return (
                      <td key={m.month} className={`num${m.closingMinor < 0 ? ' negative' : ''}`}>
                        {short ? <AlertTriangle size={13} className="inline-icon warn-icon" aria-label="残高不足" /> : null}
                        {f.money(m.closingMinor, row.account.currency)}
                        {dippedMidMonth ? <span className="cell-sub negative">月内の最低 {f.money(m.lowestMinor, row.account.currency)}</span> : null}
                        {m.unknownCount > 0 ? <span className="cell-sub">未確定 {m.unknownCount} 件</span> : null}
                      </td>
                    )
                  })}
                </>
              ) : (
                <td className="muted" colSpan={forecast.months.length + 1}>
                  残高が未登録のため予測できません
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
