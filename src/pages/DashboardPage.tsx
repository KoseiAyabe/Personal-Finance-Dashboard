import { AlertTriangle, ArrowRight, CalendarCheck2, Landmark, Receipt, RefreshCw, Save } from 'lucide-react'
import { useMemo, useState } from 'react'
import { AssetTrendChart } from '../components/charts/AssetTrendChart'
import { CurrencyBreakdown } from '../components/charts/CurrencyBreakdown'
import { BalanceUpdateModal } from '../components/forms/AccountForms'
import { fundingHeadline } from '../components/payments/paymentHelpers'
import { ItemRow } from '../components/payments/ItemRow'
import { usePaymentModals } from '../components/payments/PaymentModals'
import { Button } from '../components/ui/Button'
import { EmptyState, PageHeader, Panel } from '../components/ui/Panel'
import { SeverityBadge, Tag } from '../components/ui/Status'
import { computeAssetSummary, computeHistory, type AssetRow } from '../domain/assets'
import { addDays, diffDays } from '../domain/dates'
import { computeFunding } from '../domain/funding'
import type { PaymentItem } from '../domain/items'
import { sumConverted } from '../domain/money'
import { isCashOutflow, listPaymentItems, overdueItems } from '../domain/payments'
import { useFormat } from '../hooks/useFormat'
import type { Route } from '../hooks/useHashRoute'
import { useToday } from '../hooks/useToday'
import { useFinance, useFinanceData } from '../state/financeContext'

const HORIZON_DAYS = 30

export function DashboardPage({ navigate }: { navigate: (route: Route) => void }) {
  const data = useFinanceData()
  const { save, source, fsaSupported } = useFinance()
  const today = useToday()
  const f = useFormat()
  const payments = usePaymentModals()
  const [showBalanceUpdate, setShowBalanceUpdate] = useState(false)
  const base = data.settings.baseCurrency
  const rates = data.exchangeRates.ratesToBase

  const summary = useMemo(() => computeAssetSummary(data, today), [data, today])
  const history = useMemo(() => computeHistory(data), [data])
  const funding = useMemo(() => computeFunding(data, { today, horizonDays: HORIZON_DAYS, mode: 'conservative' }), [data, today])
  const upcoming = useMemo(
    () =>
      listPaymentItems(data, today, addDays(today, HORIZON_DAYS)).filter(
        (item) => isCashOutflow(item) && item.status !== 'cancelled' && item.status !== 'paid',
      ),
    [data, today],
  )
  const overdue = useMemo(() => overdueItems(data, today), [data, today])

  const shortageKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const result of funding) {
      for (const day of result.days) {
        if (day.balanceMinor !== null && day.balanceMinor < 0) for (const flow of day.flows) keys.add(flow.item.key)
      }
    }
    return keys
  }, [funding])

  const confirmed = upcoming.filter((item) => item.certainty === 'confirmed')
  const estimated = upcoming.filter((item) => item.certainty !== 'confirmed')
  const totalOf = (items: PaymentItem[]) =>
    sumConverted(
      items.filter((i) => i.amountMinor !== null).map((i) => ({ minor: i.amountMinor ?? 0, currency: i.currency })),
      base,
      base,
      rates,
    )
  const confirmedTotal = totalOf(confirmed)
  const estimatedTotal = totalOf(estimated)
  const unknownCount = estimated.filter((i) => i.amountMinor === null).length

  const alerts = funding.filter((r) => r.severity !== 'funded' && (r.outflowCount > 0 || r.reasons.length > 0))
  const fundedCount = funding.filter((r) => r.severity === 'funded' && r.outflowCount > 0).length

  const debtTotal =
    data.debts.length > 0
      ? sumConverted(
          data.debts.map((d) => ({ minor: d.outstandingPrincipalMinor, currency: d.currency })),
          base,
          base,
          rates,
        )
      : null
  const cashLessDebt =
    debtTotal && summary.totalBaseMinor !== null && debtTotal.totalMinor !== null ? summary.totalBaseMinor - debtTotal.totalMinor : null

  if (data.accounts.length === 0) {
    return (
      <>
        <PageHeader title="ダッシュボード" />
        <Panel>
          <EmptyState
            icon={Landmark}
            title="まずは口座を登録しましょう"
            action={
              <Button variant="primary" onClick={() => navigate('accounts')}>
                口座を追加する
              </Button>
            }
          >
            銀行口座・ウォレット・現金を登録して残高を記録すると、合計資産や支払いの資金状況が表示されます。
          </EmptyState>
        </Panel>
      </>
    )
  }

  return (
    <>
      <PageHeader title="ダッシュボード" description={`${f.date(today)} 時点`} />

      <div className="dashboard-top">
        <div className="dashboard-main">
          <section className="panel hero">
            <div className="hero-head">
              <span className="hero-label">保有現金の合計</span>
              <span className="hero-currency">{base}</span>
            </div>
            {summary.totalBaseMinor !== null ? (
              <p className="hero-value">{f.money(summary.totalBaseMinor, base)}</p>
            ) : (
              <div>
                <p className="hero-value incomplete">—</p>
                <p className="hero-partial">
                  <AlertTriangle size={15} aria-hidden /> 一部のデータが不足しているため合計を確定できません (判明分 {f.money(summary.knownBaseMinor, base)})
                </p>
              </div>
            )}
            <div className="hero-meta">
              <span className="meta-chip">最終更新 {summary.lastBalanceDate ? f.date(summary.lastBalanceDate) : '未記録'}</span>
              {summary.oldestBalanceDate && summary.oldestBalanceDate !== summary.lastBalanceDate ? (
                <span className="meta-chip">最も古い残高 {f.date(summary.oldestBalanceDate)}</span>
              ) : null}
              <span className={`meta-chip${summary.rateStale ? ' warn' : ''}`}>
                為替 {f.date(summary.rateDate)}
                {summary.rateStale ? ' (古い)' : ''}
              </span>
            </div>
            {summary.missingBalanceAccountIds.length > 0 || summary.missingRateCurrencies.length > 0 || summary.staleAccountIds.length > 0 ? (
              <ul className="hero-warnings">
                {summary.missingBalanceAccountIds.length > 0 ? (
                  <li>
                    残高未登録: {summary.rows.filter((r) => r.nativeMinor === null).map((r) => r.account.name).join('、')}
                  </li>
                ) : null}
                {summary.missingRateCurrencies.length > 0 ? (
                  <li>為替レート未設定: {summary.missingRateCurrencies.join('、')} (設定ページで入力してください)</li>
                ) : null}
                {summary.staleAccountIds.length > 0 ? (
                  <li>
                    {data.settings.staleBalanceDays}日以上更新されていない残高: {summary.rows.filter((r) => r.stale).map((r) => r.account.name).join('、')}
                  </li>
                ) : null}
              </ul>
            ) : null}
            <div className="hero-actions">
              <Button variant="primary" icon={RefreshCw} onClick={() => setShowBalanceUpdate(true)}>
                残高を更新
              </Button>
              <Button icon={Receipt} onClick={() => payments.open({ kind: 'bill' })} disabled={data.cards.length === 0}>
                請求を追加
              </Button>
              <Button variant="ghost" icon={Save} onClick={() => void save()}>
                {source?.kind === 'file' ? '保存' : fsaSupported ? '名前を付けて保存' : 'コピーを保存'}
              </Button>
            </div>
          </section>

          <div className="kpi-row">
            <div className="kpi">
              <span className="kpi-label">30日以内の確定した支払い</span>
              <span className="kpi-value">{confirmedTotal.totalMinor === null ? '換算不可' : f.money(confirmedTotal.totalMinor, base)}</span>
              <span className="kpi-sub">{confirmed.length} 件</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">30日以内の見込み・未確定</span>
              <span className="kpi-value">
                {estimatedTotal.totalMinor === null ? '換算不可' : `≈ ${f.money(estimatedTotal.totalMinor, base)}`}
              </span>
              <span className="kpi-sub">
                {estimated.length} 件{unknownCount > 0 ? ` (うち金額未確定 ${unknownCount} 件)` : ''}
              </span>
            </div>
            {debtTotal ? (
              <>
                <div className="kpi">
                  <span className="kpi-label">記録済みの負債残高</span>
                  <span className="kpi-value">{debtTotal.totalMinor === null ? '換算不可' : f.money(debtTotal.totalMinor, base)}</span>
                  <span className="kpi-sub">{data.debts.length} 件 · 登録分のみ</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">現金 − 記録済み負債</span>
                  <span className="kpi-value">{cashLessDebt === null ? '—' : f.money(cashLessDebt, base)}</span>
                  <span className="kpi-sub">純資産ではありません (未登録の負債・資産は含まない)</span>
                </div>
              </>
            ) : (
              <div className="kpi">
                <span className="kpi-label">期限超過の未払い</span>
                <span className="kpi-value">{overdue.length} 件</span>
                <span className="kpi-sub">{overdue.length > 0 ? '支払済みにするか日付を確認' : '問題ありません'}</span>
              </div>
            )}
          </div>
        </div>

        <Panel
          title="資金アラート"
          subtitle={`今後${HORIZON_DAYS}日 · 確定した入金のみで計算`}
          actions={
            <Button variant="ghost" size="sm" onClick={() => navigate('payments')}>
              詳細 <ArrowRight size={14} aria-hidden />
            </Button>
          }
          className="alerts-panel"
        >
          {alerts.length === 0 ? (
            fundedCount > 0 ? (
              <div className="all-clear">
                <SeverityBadge severity="funded" />
                <p>今後{HORIZON_DAYS}日の引き落とし資金は、{fundedCount}口座すべてで確保されています。</p>
              </div>
            ) : (
              <p className="muted">今後{HORIZON_DAYS}日の引き落とし予定はありません。</p>
            )
          ) : (
            <ul className="alert-list">
              {alerts.map((result) => (
                <li key={result.account.id}>
                  <button type="button" className="alert-row" onClick={() => navigate('payments')}>
                    <SeverityBadge severity={result.severity} size="sm" />
                    <span className="alert-text">
                      <strong>{result.account.name}</strong>
                      <span>{fundingHeadline(result, f)}</span>
                    </span>
                  </button>
                </li>
              ))}
              {fundedCount > 0 ? <li className="muted small">ほか {fundedCount} 口座は資金確保済み</li> : null}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid grid-main-side">
        <Panel title="保有現金の推移" subtitle="全口座を記録した時点の合計 (記録時のレートで換算)">
          <AssetTrendChart series={history} />
        </Panel>
        <Panel title="通貨別の構成" subtitle={`現在のレート (${f.date(summary.rateDate, 'short')}) で換算`}>
          <CurrencyBreakdown summary={summary} accounts={data.accounts} />
        </Panel>
      </div>

      <div className="grid grid-2">
        <Panel
          title={`今後${HORIZON_DAYS}日の引き落とし`}
          subtitle="カード利用は請求としてまとめて表示"
          flush
          actions={
            <Button variant="ghost" size="sm" onClick={() => navigate('payments')}>
              すべて <ArrowRight size={14} aria-hidden />
            </Button>
          }
        >
          {overdue.length === 0 && upcoming.length === 0 ? (
            <EmptyState icon={CalendarCheck2} title="予定されている引き落としはありません">
              カードの請求や定期支払いを登録すると、ここに表示されます。
            </EmptyState>
          ) : (
            <div className="item-groups">
              {overdue.length > 0 ? (
                <ItemGroup title="期限超過" tone="danger" items={overdue} onOpen={(item) => payments.open({ kind: 'item', item })} shortageKeys={shortageKeys} />
              ) : null}
              {confirmed.length > 0 ? (
                <ItemGroup title="確定" items={confirmed} onOpen={(item) => payments.open({ kind: 'item', item })} shortageKeys={shortageKeys} />
              ) : null}
              {estimated.length > 0 ? (
                <ItemGroup title="見込み・未確定" items={estimated} onOpen={(item) => payments.open({ kind: 'item', item })} shortageKeys={shortageKeys} />
              ) : null}
            </div>
          )}
        </Panel>
        <Panel title="口座別の残高" subtitle="最新の記録 · 外貨は現在のレートで換算" flush>
          <BalanceTable rows={summary.rows} excludedRows={summary.excludedRows} today={today} />
        </Panel>
      </div>

      {showBalanceUpdate ? <BalanceUpdateModal onClose={() => setShowBalanceUpdate(false)} /> : null}
      {payments.element}
    </>
  )
}

function ItemGroup({
  title,
  items,
  onOpen,
  shortageKeys,
  tone,
}: {
  title: string
  items: PaymentItem[]
  onOpen: (item: PaymentItem) => void
  shortageKeys: Set<string>
  tone?: 'danger'
}) {
  return (
    <section className="item-group">
      <h3 className={`item-group-title${tone ? ` tone-${tone}` : ''}`}>
        {title} <span className="count">{items.length}</span>
      </h3>
      <ul className="item-list">
        {items.map((item) => (
          <ItemRow key={item.key} item={item} onClick={() => onOpen(item)} shortage={shortageKeys.has(item.key)} />
        ))}
      </ul>
    </section>
  )
}

function BalanceTable({ rows, excludedRows, today }: { rows: AssetRow[]; excludedRows: AssetRow[]; today: string }) {
  const f = useFormat()
  const data = useFinanceData()
  const base = data.settings.baseCurrency
  const renderRow = (row: AssetRow) => (
    <tr key={row.account.id}>
      <th scope="row">
        <span className="cell-main">{row.account.name}</span>
        <span className="cell-sub">
          {row.observation ? `${f.date(row.observation.date, 'short')} (${diffDays(row.observation.date, today)}日前)` : '未記録'}
          {row.stale ? <Tag tone="warn">古い</Tag> : null}
          {row.observation?.kind === 'partial' ? <Tag>個別更新</Tag> : null}
        </span>
      </th>
      <td className="num">{row.nativeMinor === null ? '—' : f.money(row.nativeMinor, row.account.currency)}</td>
      <td className="num muted">
        {row.account.currency === base ? '' : row.baseMinor === null ? (row.nativeMinor === null ? '' : 'レート未設定') : `≈ ${f.money(row.baseMinor, base)}`}
      </td>
    </tr>
  )
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">口座</th>
            <th scope="col" className="num">
              残高
            </th>
            <th scope="col" className="num">
              {base} 換算
            </th>
          </tr>
        </thead>
        <tbody>{rows.map(renderRow)}</tbody>
        {excludedRows.length > 0 ? (
          <tbody className="table-section">
            <tr>
              <th colSpan={3} scope="rowgroup" className="section-label">
                資産に含めない口座
              </th>
            </tr>
            {excludedRows.map(renderRow)}
          </tbody>
        ) : null}
      </table>
    </div>
  )
}
