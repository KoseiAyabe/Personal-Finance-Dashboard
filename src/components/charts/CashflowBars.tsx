import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'
import { currencyExponent } from '../../domain/currency'
import type { Forecast } from '../../domain/forecast'
import { minorToMajor } from '../../domain/money'
import { useFormat } from '../../hooks/useFormat'

interface Row {
  month: string
  label: string
  inflow: number
  outflow: number
  inflowMinor: number
  outflowMinor: number
  netMinor: number
}

const SERIES = [
  { key: 'inflow', label: '入金', color: 'var(--series-1)' },
  { key: 'outflow', label: '出金 (手数料を含む)', color: 'var(--series-2)' },
] as const

/** Projected money in vs money out per month (selected scenario). Transfers between own accounts are excluded. */
export function CashflowBars({ forecast }: { forecast: Forecast }) {
  const f = useFormat()
  const currency = forecast.baseCurrency
  const rows: Row[] = forecast.months.map((m) => {
    const outflowMinor = m.outflowMinor + m.feeMinor
    return {
      month: m.month,
      label: `${Number(m.month.slice(5))}月`,
      inflow: minorToMajor(m.inflowMinor, currency),
      outflow: minorToMajor(outflowMinor, currency),
      inflowMinor: m.inflowMinor,
      outflowMinor,
      netMinor: m.closingMinor - m.openingMinor,
    }
  })

  const renderTooltip = ({ active, payload }: TooltipContentProps) => {
    const row = payload?.[0]?.payload as Row | undefined
    if (!active || !row) return null
    return (
      <div className="chart-tooltip">
        <span className="chart-tooltip-label">{f.month(row.month)}</span>
        <span className="tooltip-series">
          <span className="swatch" style={{ background: SERIES[0].color }} aria-hidden />
          入金 <strong>{f.money(row.inflowMinor, currency)}</strong>
        </span>
        <span className="tooltip-series">
          <span className="swatch" style={{ background: SERIES[1].color }} aria-hidden />
          出金 <strong>{f.money(row.outflowMinor, currency)}</strong>
        </span>
        <span className="chart-tooltip-note">増減 {f.money(row.netMinor, currency, { signDisplay: 'exceptZero' })}</span>
      </div>
    )
  }

  return (
    <div className="chart-block">
      <ul className="legend-inline" aria-label="凡例">
        {SERIES.map((series) => (
          <li key={series.key}>
            <span className="swatch" style={{ background: series.color }} aria-hidden />
            {series.label}
          </li>
        ))}
      </ul>
      <div className="chart-wrap short" role="img" aria-label="月ごとの入金と出金の見込み (数値は下の表にあります)">
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={rows} margin={{ top: 12, right: 12, bottom: 4, left: 4 }} barGap={2} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="label" tick={{ fill: 'var(--text-2)', fontSize: 12 }} axisLine={{ stroke: 'var(--chart-axis)' }} tickLine={false} />
            <YAxis
              width={72}
              tickFormatter={(value: number) => f.money(Math.round(value * 10 ** currencyExponent(currency)), currency, { compact: true })}
              tick={{ fill: 'var(--text-2)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={renderTooltip} cursor={{ fill: 'var(--hover)' }} />
            {SERIES.map((series) => (
              <Bar key={series.key} dataKey={series.key} name={series.label} fill={series.color} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
