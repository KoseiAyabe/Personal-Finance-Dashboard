import { CalendarPlus, CheckCircle2, Plus, Receipt } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CardsPanel } from '../components/payments/CardsPanel'
import { FundingCard, SeverityLegend } from '../components/payments/FundingPanel'
import { FUNDING_MODE_OPTIONS } from '../components/payments/paymentHelpers'
import { PaymentCalendar } from '../components/payments/PaymentCalendar'
import { PaymentList } from '../components/payments/PaymentList'
import { usePaymentModals } from '../components/payments/PaymentModals'
import { EventsPanel, RecurringPanel } from '../components/payments/RulesPanel'
import { Button } from '../components/ui/Button'
import { EmptyState, PageHeader, Panel, Segmented } from '../components/ui/Panel'
import { computeFunding, type FundingMode } from '../domain/funding'
import { useToday } from '../hooks/useToday'
import { useFinanceData } from '../state/financeContext'

const HORIZONS = [
  { value: '14', label: '14日' },
  { value: '30', label: '30日' },
  { value: '60', label: '60日' },
  { value: '90', label: '90日' },
] as const

const TABS = [
  { value: 'calendar', label: 'カレンダー' },
  { value: 'list', label: '一覧' },
  { value: 'cards', label: 'カード・請求' },
  { value: 'recurring', label: '定期の予定' },
  { value: 'events', label: '単発の予定' },
] as const

type Tab = (typeof TABS)[number]['value']
type Horizon = (typeof HORIZONS)[number]['value']

export function PaymentsPage() {
  const data = useFinanceData()
  const today = useToday()
  const payments = usePaymentModals()
  const [mode, setMode] = useState<FundingMode>('conservative')
  const [horizon, setHorizon] = useState<Horizon>('30')
  const [tab, setTab] = useState<Tab>('calendar')

  const funding = useMemo(() => computeFunding(data, { today, horizonDays: Number(horizon), mode }), [data, today, horizon, mode])
  const shown = funding.filter((r) => r.outflowCount > 0 || r.reasons.length > 0 || r.excludedInflows.length > 0)
  const shortageKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const result of funding) {
      for (const day of result.days) {
        if (day.balanceMinor !== null && day.balanceMinor < 0) for (const flow of day.flows) keys.add(flow.item.key)
      }
    }
    return keys
  }, [funding])

  return (
    <>
      <PageHeader
        title="支払い"
        description="カードの請求、定期の予定、単発の予定をまとめて管理し、引き落とし口座ごとの資金をチェックします。"
        actions={
          <>
            <Button icon={Receipt} onClick={() => payments.open({ kind: 'bill' })} disabled={data.cards.length === 0}>
              請求を追加
            </Button>
            <Button icon={Plus} onClick={() => payments.open({ kind: 'rule' })} disabled={data.accounts.length === 0}>
              定期の予定を追加
            </Button>
            <Button variant="primary" icon={CalendarPlus} onClick={() => payments.open({ kind: 'event' })} disabled={data.accounts.length === 0}>
              単発の予定を追加
            </Button>
          </>
        }
      />

      <Panel
        title="資金準備アラート"
        subtitle="口座ごとに、最新の残高から今後の引き落としを日付順に差し引いて計算します (同じ日の引き落としは合算)。"
        actions={
          <div className="panel-controls">
            <Segmented size="sm" label="計算方法" value={mode} onChange={setMode} options={FUNDING_MODE_OPTIONS} />
            <Segmented size="sm" label="期間" value={horizon} onChange={setHorizon} options={HORIZONS} />
          </div>
        }
      >
        {mode === 'forecast' ? (
          <p className="notice notice-info">未確定の入金予定・振替を含めた見通しです。入金が遅れた場合に備え、保守的な計算も確認してください。</p>
        ) : null}
        {shown.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="期間内の引き落とし予定はありません">
            カードの請求や定期の予定を登録すると、口座ごとの資金状況が表示されます。
          </EmptyState>
        ) : (
          <div className="funding-grid">
            {shown.map((result) => (
              <FundingCard key={result.account.id} result={result} defaultOpen={result.severity === 'critical' || result.severity === 'warning'} />
            ))}
          </div>
        )}
        <details className="legend-details">
          <summary>判定の基準</summary>
          <SeverityLegend />
          <p className="muted small">
            「緊急」は {data.settings.criticalDays} 日以内、「注意」は {data.settings.alertDays} 日以内の残高不足 (設定で変更できます)。
            金額未確定・残高未登録・古い残高がある場合は「資金確保」とせず「要確認」と表示します。通知はアプリを開いている間の表示のみです。
          </p>
        </details>
      </Panel>

      <div className="tabs-bar">
        <Segmented label="表示" value={tab} onChange={setTab} options={TABS} />
      </div>

      {tab === 'calendar' ? <PaymentCalendar onOpen={(item) => payments.open({ kind: 'item', item })} shortageKeys={shortageKeys} /> : null}
      {tab === 'list' ? <PaymentList onOpen={(item) => payments.open({ kind: 'item', item })} shortageKeys={shortageKeys} /> : null}
      {tab === 'cards' ? <CardsPanel open={payments.open} /> : null}
      {tab === 'recurring' ? <RecurringPanel open={payments.open} /> : null}
      {tab === 'events' ? <EventsPanel open={payments.open} /> : null}

      {payments.element}
    </>
  )
}
