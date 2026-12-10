import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'
import type { HistorySeries } from '../../domain/assets'
import { currencyExponent, type CurrencyCode } from '../../domain/currency'
import { addMonthsToMonth, firstDayOfMonth, lastDayOfMonth, monthOf, type ISODate, type ISOMonth } from '../../domain/dates'
import type { Forecast } from '../../domain/forecast'
import { minorToMajor } from '../../domain/money'
import { useFormat } from '../../hooks/useFormat'
import { Segmented } from '../ui/Panel'

/** Months of recorded history shown before the forecast. */
const HISTORY_MONTHS = 12

type SeriesKey = 'actual' | 'conservative' | 'planned'

interface Row {
  t: number
  date: ISODate
  actual: number | null
  conservative: number | null
  planned: number | null
}

const SERIES: { key: SeriesKey; label: string; color: string; dashed: boolean }[] = [
  { key: 'actual', label: '実績 (全口座の記録)', color: 'var(--series-1)', dashed: false },
  { key: 'conservative', label: '予測: 確定した入金のみ', color: 'var(--series-1)', dashed: true },
  { key: 'planned', label: '予測: 入金予定を含む', color: 'var(--series-2)', dashed: true },
]

const toTime = (date: ISODate) => Date.parse(`${date}T00:00:00Z`)

/** Axis label for a month start, e.g. "26/03". */
const monthTick = (t: number) => {
  const iso = new Date(t).toISOString().slice(0, 7)
  return `${iso.slice(2, 4)}/${iso.slice(5, 7)}`
}

interface ForecastChartProps {
  history: HistorySeries
  conservative: Forecast
  planned: Forecast
  today: ISODate
  thresholdMinor: number | null
}

/**
 * Recorded cash (solid) next to the two forecast scenarios (dashed), on one axis in the base
 * currency. Projections start from today's latest balances and use the current exchange rates.
 */
export function ForecastChart({ history, conservative, planned, today, thresholdMinor }: ForecastChartProps) {
  const f = useFormat()
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const currency: CurrencyCode = conservative.baseCurrency
  const major = (minor: number | null) => (minor === null ? null : minorToMajor(minor, currency))
  const toMinor = (value: number) => Math.round(value * 10 ** currencyExponent(currency))

  const rows = useMemo<Row[]>(() => {
    const byTime = new Map<number, Row>()
    const at = (date: ISODate) => {
      const t = toTime(date)
      const row = byTime.get(t) ?? { t, date, actual: null, conservative: null, planned: null }
      byTime.set(t, row)
      return row
    }
    const firstMonth = conservative.months[0]?.month ?? monthOf(today)
    const historyStart = firstDayOfMonth(addMonthsToMonth(firstMonth, -HISTORY_MONTHS))
    if (history.baseCurrency === currency) {
      for (const point of history.points) {
        if (point.date >= historyStart && point.date <= today && point.totalMinor !== null) {
          at(point.date).actual = minorToMajor(point.totalMinor, currency)
        }
      }
    }
    const start = conservative.months[0]?.openingMinor ?? null
    if (start !== null && conservative.lowest !== null) {
      const anchor = at(today)
      anchor.conservative = minorToMajor(start, currency)
      anchor.planned = minorToMajor(start, currency)
      conservative.months.forEach((month, index) => {
        const row = at(lastDayOfMonth(month.month))
        row.conservative = minorToMajor(month.closingMinor, currency)
        const plannedMonth = planned.months[index]
        row.planned = plannedMonth ? minorToMajor(plannedMonth.closingMinor, currency) : null
      })
    }
    return [...byTime.values()].toSorted((a, b) => a.t - b.t)
  }, [history, conservative, planned, today, currency])

  const ticks = useMemo(() => {
    if (rows.length === 0) return []
    const first = monthOf((rows[0] as Row).date)
    const last = monthOf((rows.at(-1) as Row).date)
    const result: number[] = []
    for (let m: ISOMonth = addMonthsToMonth(first, 1); m <= last; m = addMonthsToMonth(m, 1)) result.push(toTime(firstDayOfMonth(m)))
    return result
  }, [rows])

  const axisMoney = (value: number) => f.money(toMinor(value), currency, { compact: true })

  const renderTooltip = ({ active, payload }: TooltipContentProps) => {
    const row = payload?.[0]?.payload as Row | undefined
    if (!active || !row) return null
    return (
      <div className="chart-tooltip">
        <span className="chart-tooltip-label">{row.date === today ? `${f.date(row.date)} (今日)` : f.date(row.date)}</span>
        {SERIES.map((series) =>
          row[series.key] === null ? null : (
            <span key={series.key} className="tooltip-series">
              <span className={`line-key${series.dashed ? ' dashed' : ''}`} style={{ borderTopColor: series.color }} aria-hidden />
              {series.label}
              <strong>{f.money(toMinor(row[series.key] as number), currency)}</strong>
            </span>
          ),
        )}
      </div>
    )
  }

  const tableMonths = useMemo(() => {
    const actualByMonth = new Map<ISOMonth, Row>()
    for (const row of rows) if (row.actual !== null) actualByMonth.set(monthOf(row.date), row)
    const months = new Set<ISOMonth>([...actualByMonth.keys(), ...conservative.months.map((m) => m.month)])
    return [...months].toSorted().map((month) => {
      const index = conservative.months.findIndex((m) => m.month === month)
      return {
        month,
        actual: actualByMonth.get(month) ?? null,
        conservative: index >= 0 ? (conservative.months[index]?.closingMinor ?? null) : null,
        planned: index >= 0 ? (planned.months[index]?.closingMinor ?? null) : null,
      }
    })
  }, [rows, conservative, planned])

  const thresholdMajor = major(thresholdMinor)

  return (
    <div className="chart-block">
      <div className="chart-head">
        {view === 'chart' ? (
          <ul className="legend-inline" aria-label="凡例">
            {SERIES.map((series) => (
              <li key={series.key}>
                <span className={`line-key${series.dashed ? ' dashed' : ''}`} style={{ borderTopColor: series.color }} aria-hidden />
                {series.label}
              </li>
            ))}
            {thresholdMajor !== null ? (
              <li>
                <span className="line-key dotted" aria-hidden />
                生活防衛資金の目安
              </li>
            ) : null}
          </ul>
        ) : null}
        <Segmented
          size="sm"
          label="表示形式"
          value={view}
          onChange={setView}
          options={[
            { value: 'chart', label: 'グラフ' },
            { value: 'table', label: '表' },
          ]}
        />
      </div>
      {view === 'chart' ? (
        <div className="chart-wrap" role="img" aria-label="保有現金の実績と、2つのシナリオによる月末残高の予測">
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={rows} margin={{ top: 16, right: 16, bottom: 4, left: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={['dataMin', 'dataMax']}
                ticks={ticks}
                tickFormatter={monthTick}
                tick={{ fill: 'var(--text-2)', fontSize: 12 }}
                axisLine={{ stroke: 'var(--chart-axis)' }}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                width={72}
                tickFormatter={axisMoney}
                tick={{ fill: 'var(--text-2)', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                domain={['auto', 'auto']}
              />
              <Tooltip content={renderTooltip} cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }} />
              <ReferenceLine
                x={toTime(today)}
                stroke="var(--chart-axis)"
                strokeDasharray="2 3"
                label={{ value: '今日', position: 'insideTopLeft', fill: 'var(--text-2)', fontSize: 11 }}
              />
              {thresholdMajor !== null ? <ReferenceLine y={thresholdMajor} stroke="var(--text-3)" strokeDasharray="1 4" strokeWidth={2} ifOverflow="extendDomain" /> : null}
              {SERIES.map((series) => (
                <Line
                  key={series.key}
                  dataKey={series.key}
                  name={series.label}
                  type="linear"
                  stroke={series.color}
                  strokeWidth={2}
                  strokeDasharray={series.dashed ? '6 4' : undefined}
                  connectNulls
                  dot={{ r: 4, fill: series.dashed ? 'var(--surface)' : series.color, stroke: series.color, strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: series.color, stroke: 'var(--surface)', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table compact">
            <thead>
              <tr>
                <th scope="col">月</th>
                <th scope="col" className="num">
                  実績 (月内最後の記録)
                </th>
                <th scope="col" className="num">
                  予測: 確定のみ
                </th>
                <th scope="col" className="num">
                  予測: 入金予定を含む
                </th>
              </tr>
            </thead>
            <tbody>
              {tableMonths.map((row) => (
                <tr key={row.month}>
                  <th scope="row">{f.month(row.month)}</th>
                  <td className="num">
                    {row.actual?.actual != null ? (
                      <>
                        {f.money(toMinor(row.actual.actual), currency)}
                        <span className="muted small"> ({f.date(row.actual.date, 'numeric')})</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="num">{row.conservative === null ? '—' : f.money(row.conservative, currency)}</td>
                  <td className="num">{row.planned === null ? '—' : f.money(row.planned, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="chart-note">
        予測は月末の残高です。実績は全口座の記録 (記録時のレート)、予測は現在のレート ({f.date(conservative.rateDate, 'short')}) で換算しています。
      </p>
    </div>
  )
}
