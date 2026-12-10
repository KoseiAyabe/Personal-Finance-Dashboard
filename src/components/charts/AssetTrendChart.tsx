import { LineChart as LineChartIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'
import type { HistorySeries } from '../../domain/assets'
import { currencyExponent } from '../../domain/currency'
import { minorToMajor } from '../../domain/money'
import { useFormat } from '../../hooks/useFormat'
import { EmptyState, Segmented } from '../ui/Panel'

interface ChartRow {
  date: string
  value: number | null
  minor: number | null
  converted: boolean
}

/**
 * Historical owned cash from complete snapshots. Each point uses the rates stored in its
 * snapshot. Single series: no legend box (the panel title names it); a table view is provided.
 */
export function AssetTrendChart({ series }: { series: HistorySeries }) {
  const f = useFormat()
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const currency = series.baseCurrency

  const rows = useMemo<ChartRow[]>(
    () =>
      series.points.map((point) => ({
        date: point.date,
        value: point.totalMinor === null ? null : minorToMajor(point.totalMinor, currency),
        minor: point.totalMinor,
        converted: point.converted,
      })),
    [series, currency],
  )

  if (rows.length === 0) {
    return (
      <EmptyState icon={LineChartIcon} title="まだ推移データがありません">
        全口座の残高をまとめて記録すると (完全なスナップショット)、ここに資産の推移が表示されます。
      </EmptyState>
    )
  }

  const majorToMinor = (major: number) => Math.round(major * 10 ** currencyExponent(currency))

  const renderTooltip = ({ active, payload }: TooltipContentProps) => {
    const row = payload?.[0]?.payload as ChartRow | undefined
    if (!active || !row) return null
    return (
      <div className="chart-tooltip">
        <span className="chart-tooltip-label">{f.date(row.date)}</span>
        <strong>{row.minor === null ? '算出不可 (レート不足)' : f.money(row.minor, currency)}</strong>
        {row.converted ? <span className="chart-tooltip-note">別の基準通貨の記録を換算</span> : null}
      </div>
    )
  }

  return (
    <div className="chart-block">
      <div className="chart-toolbar">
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
        <div className="chart-wrap" role="img" aria-label={`保有現金の推移 (${rows.length} 件の記録)`}>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={rows} margin={{ top: 12, right: 12, bottom: 4, left: 4 }}>
              <defs>
                <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.16} />
                  <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis
                dataKey="date"
                tickFormatter={(value: string) => f.date(value, 'short').slice(2)}
                tick={{ fill: 'var(--text-2)', fontSize: 12 }}
                axisLine={{ stroke: 'var(--chart-axis)' }}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                width={72}
                tickFormatter={(value: number) => f.money(majorToMinor(value), currency, { compact: true })}
                tick={{ fill: 'var(--text-2)', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                domain={['auto', 'auto']}
              />
              <Tooltip content={renderTooltip} cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }} />
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--series-1)"
                strokeWidth={2}
                fill="url(#trendFill)"
                connectNulls={false}
                dot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 }}
                activeDot={{ r: 5, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">記録日</th>
                <th scope="col" className="num">
                  保有現金 ({currency})
                </th>
                <th scope="col">備考</th>
              </tr>
            </thead>
            <tbody>
              {rows.toReversed().map((row) => (
                <tr key={row.date}>
                  <td>{f.date(row.date)}</td>
                  <td className="num">{row.minor === null ? '—' : f.money(row.minor, currency)}</td>
                  <td className="muted">{row.minor === null ? 'レート不足のため算出不可' : row.converted ? '換算値' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {series.excluded.length > 0 ? (
        <p className="chart-note">
          基準通貨が異なり換算レートのない記録 {series.excluded.length} 件はグラフから除外しています。
        </p>
      ) : null}
      {rows.some((row) => row.minor === null) ? (
        <p className="chart-note">為替レートが記録されていないスナップショットは、線が途切れて表示されます。</p>
      ) : null}
    </div>
  )
}
