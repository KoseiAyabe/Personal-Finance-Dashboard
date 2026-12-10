import { AlertTriangle, CalendarPlus, Info, LineChart } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CashflowBars } from '../components/charts/CashflowBars'
import { ForecastChart } from '../components/charts/ForecastChart'
import { DebtFormModal, GoalFormModal } from '../components/forms/PlanningForms'
import { usePaymentModals } from '../components/payments/PaymentModals'
import { FUNDING_MODE_OPTIONS } from '../components/payments/paymentHelpers'
import { DebtsPanel, GoalsPanel } from '../components/planning/DebtGoalPanels'
import { AccountForecastTable, ForecastTable } from '../components/planning/ForecastTables'
import { Button } from '../components/ui/Button'
import { Select } from '../components/ui/fields'
import { EmptyState, PageHeader, Panel, Segmented } from '../components/ui/Panel'
import { ToneBadge } from '../components/ui/Status'
import { computeHistory } from '../domain/assets'
import { computeForecast, MAX_FORECAST_MONTHS, type ForecastScenario } from '../domain/forecast'
import { emergencyFund, goalProgress } from '../domain/goals'
import type { Debt, Goal } from '../domain/schema'
import { useFormat } from '../hooks/useFormat'
import type { Route } from '../hooks/useHashRoute'
import { useToday } from '../hooks/useToday'
import { EMERGENCY_STATUS, RECURRING_INCOME_HINT } from '../i18n/ja'
import { useFinanceData } from '../state/financeContext'

const MONTH_OPTIONS = Array.from({ length: MAX_FORECAST_MONTHS }, (_, i) => i + 1)

export function PlanningPage({ navigate }: { navigate: (route: Route) => void }) {
  const data = useFinanceData()
  const today = useToday()
  const f = useFormat()
  const payments = usePaymentModals()
  const [months, setMonths] = useState(data.settings.forecastMonths)
  const [scenario, setScenario] = useState<ForecastScenario>('conservative')
  const [debtEditing, setDebtEditing] = useState<Debt | 'new' | null>(null)
  const [goalEditing, setGoalEditing] = useState<Goal | 'new' | null>(null)
  const base = data.settings.baseCurrency

  const conservative = useMemo(() => computeForecast(data, { today, months, scenario: 'conservative' }), [data, today, months])
  const planned = useMemo(() => computeForecast(data, { today, months, scenario: 'forecast' }), [data, today, months])
  const history = useMemo(() => computeHistory(data), [data])
  const forecast = scenario === 'conservative' ? conservative : planned
  const goals = useMemo(() => data.goals.map((goal) => goalProgress(data, goal, today, forecast)), [data, today, forecast])
  const emergency = emergencyFund(data.settings.emergencyFundMinor, forecast)

  const header = (
    <PageHeader
      title="資金計画"
      description="残高の記録と、登録済みの支払い・収入・振替の予定から、今後の手元資金を月ごとに見積もります。"
      actions={
        <Button icon={CalendarPlus} onClick={() => payments.open({ kind: 'event', direction: 'income' })}>
          収入・支出の予定を追加
        </Button>
      }
    />
  )

  const modals = (
    <>
      {debtEditing ? <DebtFormModal debt={debtEditing === 'new' ? undefined : debtEditing} onClose={() => setDebtEditing(null)} /> : null}
      {goalEditing ? <GoalFormModal goal={goalEditing === 'new' ? undefined : goalEditing} onClose={() => setGoalEditing(null)} /> : null}
      {payments.element}
    </>
  )

  if (forecast.lowest === null) {
    return (
      <>
        {header}
        <Panel>
          <EmptyState icon={LineChart} title="予測の起点になる残高がありません" action={<Button onClick={() => navigate('accounts')}>口座・残高へ</Button>}>
            資産に含める口座の残高を記録すると、月ごとの見通しを表示します。
          </EmptyState>
        </Panel>
        {modals}
      </>
    )
  }

  const last = forecast.months.at(-1)
  const startMinor = forecast.months[0]?.openingMinor ?? 0
  const endMinor = last?.closingMinor ?? 0
  const emergencyStatus = EMERGENCY_STATUS[emergency.status]
  const unknownTotal = forecast.months.reduce((sum, m) => sum + m.unknownCount, 0)
  const shortAccounts = forecast.accounts.filter((a) => a.shortageDate !== null).length
  const excludesRecurringIncome = forecast.accounts.some((a) => a.consolidated && a.excludedInflows.some((flow) => flow.item.source === 'recurring'))
  const scenarioLabel = FUNDING_MODE_OPTIONS.find((o) => o.value === scenario)?.label ?? ''

  return (
    <>
      {header}

      <div className="planning-controls" role="group" aria-label="予測の条件">
        <Segmented label="シナリオ" value={scenario} onChange={setScenario} options={FUNDING_MODE_OPTIONS} />
        <label className="planning-period">
          <span>期間</span>
          <Select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
            {MONTH_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}か月
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="kpi-row planning-kpis">
        <div className="kpi">
          <span className="kpi-label">現在の保有現金</span>
          <span className="kpi-value">{f.money(startMinor, base)}</span>
          <span className="kpi-sub">各口座の最新の記録から{forecast.excluded.length > 0 ? ` (${forecast.excluded.length} 口座を除外)` : ''}</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">{last ? `${f.month(last.month)}末の見込み` : '期間末の見込み'}</span>
          <span className={`kpi-value${endMinor < 0 ? ' negative' : ''}`}>{f.money(endMinor, base)}</span>
          <span className="kpi-sub">現在から {f.money(endMinor - startMinor, base, { signDisplay: 'exceptZero' })}</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">最も少ない月末残高</span>
          <span className={`kpi-value${forecast.lowest.minor < 0 ? ' negative' : ''}`}>{f.money(forecast.lowest.minor, base)}</span>
          <span className="kpi-sub">
            {forecast.lowest.minor < 0 ? (
              <>
                <AlertTriangle size={12} aria-hidden className="inline-icon" />
                {f.month(forecast.lowest.month)}末に不足の見込み
              </>
            ) : shortAccounts > 0 ? (
              <>
                {f.month(forecast.lowest.month)}末 ·{' '}
                <AlertTriangle size={12} aria-hidden className="inline-icon warn-icon" />
                {shortAccounts} 口座で残高不足
              </>
            ) : (
              `${f.month(forecast.lowest.month)}末`
            )}
          </span>
        </div>
        <div className="kpi">
          <span className="kpi-label">生活防衛資金</span>
          <span className="kpi-value kpi-badge">
            <ToneBadge tone={emergencyStatus.tone} label={emergencyStatus.label} />
          </span>
          <span className="kpi-sub">
            {emergency.thresholdMinor === null ? (
              <button type="button" className="link-button" onClick={() => navigate('settings')}>
                設定で目安を入力
              </button>
            ) : emergency.status === 'projectedBelow' && emergency.firstBelow ? (
              `目安 ${f.money(emergency.thresholdMinor, base)} · ${f.month(emergency.firstBelow.month)}末に下回る`
            ) : (
              `目安 ${f.money(emergency.thresholdMinor, base)}`
            )}
          </span>
        </div>
      </div>

      <Panel title="保有現金の実績と予測" subtitle="実績は実線、予測は点線。2つのシナリオを並べて表示します。">
        <ForecastChart history={history} conservative={conservative} planned={planned} today={today} thresholdMinor={emergency.thresholdMinor} />
      </Panel>

      <Panel title="月ごとの見通し" subtitle={`${scenarioLabel} · 自分の口座間の振替は入出金に含めません`}>
        <CashflowBars forecast={forecast} />
        <ForecastTable forecast={forecast} />
        <ul className="planning-notes">
          <li>
            <Info size={13} aria-hidden />
            為替レートは {f.date(forecast.rateDate)} の値で固定して換算しています。
          </li>
          {scenario === 'conservative' && forecast.excludedInflowCount > 0 ? (
            <li>
              <Info size={13} aria-hidden />
              確定していない入金 {forecast.excludedInflowCount} 件 (計 {f.money(forecast.excludedInflowMinor, base)}) は含めていません。「入金予定を含む」で確認できます。
              {excludesRecurringIncome ? RECURRING_INCOME_HINT : null}
            </li>
          ) : null}
          {unknownTotal > 0 ? (
            <li>
              <AlertTriangle size={13} aria-hidden />
              金額が未確定の予定 {unknownTotal} 件は計算に含めていません (0 円とはみなしません)。
            </li>
          ) : null}
          {forecast.excluded.map(({ account, reason }) => (
            <li key={account.id}>
              <AlertTriangle size={13} aria-hidden />
              {account.name}: {reason === 'noBalance' ? '残高が未登録のため' : `${account.currency} の為替レートがないため`}合計から除外しています。
            </li>
          ))}
          <li>
            <Info size={13} aria-hidden />
            食費などの日々の支出は、定期支払い (例: 生活費 毎月) として登録した分だけが予測に含まれます。
          </li>
        </ul>
      </Panel>

      <Panel title="口座別の月末残高" subtitle="各口座の通貨で表示。月の途中で一時的に不足する場合は最低残高も表示します。" flush>
        <AccountForecastTable forecast={forecast} />
      </Panel>

      <div className="grid grid-2">
        <DebtsPanel debts={forecast.debts} onEdit={(debt) => setDebtEditing(debt ?? 'new')} />
        <GoalsPanel goals={goals} onEdit={(goal) => setGoalEditing(goal ?? 'new')} />
      </div>

      {modals}
    </>
  )
}
