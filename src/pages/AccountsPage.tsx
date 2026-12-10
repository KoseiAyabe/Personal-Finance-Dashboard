import { Archive, ArchiveRestore, History, Landmark, Pencil, Plus, RefreshCw, Trash2, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { AccountBalanceModal, AccountFormModal, BalanceUpdateModal, SnapshotEditModal } from '../components/forms/AccountForms'
import { Button, IconButton } from '../components/ui/Button'
import { useFeedback } from '../components/ui/feedbackContext'
import { Modal } from '../components/ui/Modal'
import { EmptyState, PageHeader, Panel } from '../components/ui/Panel'
import { Tag } from '../components/ui/Status'
import { computeAssetSummary, snapshotTotal } from '../domain/assets'
import { diffDays } from '../domain/dates'
import { accountUsage, deleteAccount, deleteSnapshot, setAccountArchived } from '../domain/mutations'
import { latestObservations, observationsForAccount } from '../domain/observations'
import type { Account, BalanceSnapshot } from '../domain/schema'
import { useFormat } from '../hooks/useFormat'
import { useToday } from '../hooks/useToday'
import { ACCOUNT_TYPE_LABELS } from '../i18n/ja'
import { useFinance, useFinanceData } from '../state/financeContext'

interface Section {
  label: string | null
  accounts: Account[]
}

function groupAccounts(accounts: Account[]): Section[] {
  const sections: Section[] = []
  const byGroup = new Map<string, Section>()
  for (const account of accounts) {
    if (!account.group) {
      sections.push({ label: null, accounts: [account] })
      continue
    }
    let section = byGroup.get(account.group)
    if (!section) {
      section = { label: account.group, accounts: [] }
      byGroup.set(account.group, section)
      sections.push(section)
    }
    section.accounts.push(account)
  }
  return sections
}

export function AccountsPage() {
  const data = useFinanceData()
  const { update } = useFinance()
  const { confirm, toast } = useFeedback()
  const today = useToday()
  const f = useFormat()
  const [editing, setEditing] = useState<Account | 'new' | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [recordFor, setRecordFor] = useState<Account | null>(null)
  const [historyFor, setHistoryFor] = useState<Account | null>(null)
  const [correcting, setCorrecting] = useState<BalanceSnapshot | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const base = data.settings.baseCurrency
  const latest = useMemo(() => latestObservations(data.balanceHistory), [data.balanceHistory])
  const summary = useMemo(() => computeAssetSummary(data, today), [data, today])
  const baseById = new Map([...summary.rows, ...summary.excludedRows].map((row) => [row.account.id, row.baseMinor]))
  const accountsById = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts])

  const active = data.accounts.filter((a) => !a.archived)
  const archived = data.accounts.filter((a) => a.archived)
  const snapshots = data.balanceHistory.toSorted((a, b) => b.asOfDate.localeCompare(a.asOfDate) || b.recordedAt.localeCompare(a.recordedAt))

  const toggleArchive = async (account: Account) => {
    if (!account.archived) {
      const ok = await confirm({
        title: `「${account.name}」をアーカイブしますか？`,
        message: 'アーカイブした口座は合計や新しい支払いの選択肢から外れます。過去の記録は残り、いつでも元に戻せます。',
        confirmLabel: 'アーカイブ',
      })
      if (!ok) return
    }
    update((d) => setAccountArchived(d, account.id, !account.archived))
  }

  const remove = async (account: Account) => {
    const ok = await confirm({
      title: `「${account.name}」を削除しますか？`,
      message: 'この口座は記録や支払いに使われていないため削除できます。この操作は元に戻せません。',
      confirmLabel: '削除',
      tone: 'danger',
    })
    if (ok && update((d) => deleteAccount(d, account.id))) toast({ tone: 'success', title: '口座を削除しました' })
  }

  const removeSnapshot = async (snapshot: BalanceSnapshot) => {
    const ok = await confirm({
      title: `${f.date(snapshot.asOfDate)} の記録を削除しますか？`,
      message: '残高の履歴から完全に削除されます。誤った記録の場合は「修正」を使うこともできます。この操作は元に戻せません (保存前ならファイルを開き直すと戻せます)。',
      confirmLabel: '削除',
      tone: 'danger',
    })
    if (ok && update((d) => deleteSnapshot(d, snapshot.id))) toast({ tone: 'success', title: '記録を削除しました' })
  }

  const renderAccountRow = (account: Account, grouped: boolean) => {
    const observation = latest.get(account.id)
    const baseMinor = baseById.get(account.id)
    const usage = accountUsage(data, account.id)
    const unused = Object.values(usage).every((count) => count === 0)
    const stale = observation ? diffDays(observation.date, today) > data.settings.staleBalanceDays : false
    return (
      <tr key={account.id} className={grouped ? 'row-grouped' : undefined}>
        <th scope="row">
          <span className="cell-main">{account.name}</span>
          <span className="cell-sub">
            {ACCOUNT_TYPE_LABELS[account.type]} · {account.currency}
            {!account.includeInAssets ? <Tag tone="info">資産に含めない</Tag> : null}
            {account.archived ? <Tag>アーカイブ</Tag> : null}
          </span>
        </th>
        <td className="num">{observation ? f.money(observation.amountMinor, account.currency) : <span className="muted">未記録</span>}</td>
        <td className="num muted hide-sm">
          {account.currency === base || !observation ? '' : baseMinor == null ? 'レート未設定' : `≈ ${f.money(baseMinor, base)}`}
        </td>
        <td className="hide-sm">
          {observation ? (
            <span className="cell-sub-inline">
              {f.date(observation.date, 'short')}
              {stale ? <Tag tone="warn">古い</Tag> : null}
            </span>
          ) : (
            '—'
          )}
        </td>
        <td className="row-actions">
          {!account.archived ? <IconButton icon={Wallet} label={`${account.name} の残高を記録`} onClick={() => setRecordFor(account)} /> : null}
          <IconButton icon={History} label={`${account.name} の履歴`} onClick={() => setHistoryFor(account)} />
          <IconButton icon={Pencil} label={`${account.name} を編集`} onClick={() => setEditing(account)} />
          <IconButton
            icon={account.archived ? ArchiveRestore : Archive}
            label={account.archived ? `${account.name} を元に戻す` : `${account.name} をアーカイブ`}
            onClick={() => void toggleArchive(account)}
          />
          {unused ? <IconButton icon={Trash2} label={`${account.name} を削除`} onClick={() => void remove(account)} /> : null}
        </td>
      </tr>
    )
  }

  const renderSections = (accounts: Account[]) =>
    groupAccounts(accounts).map((section, index) =>
      section.label ? (
        <tbody key={`g-${section.label}`} className="table-section">
          <tr>
            <th colSpan={5} scope="rowgroup" className="section-label">
              {section.label}
            </th>
          </tr>
          {section.accounts.map((account) => renderAccountRow(account, true))}
        </tbody>
      ) : (
        <tbody key={`a-${section.accounts[0]?.id ?? index}`}>{section.accounts.map((account) => renderAccountRow(account, false))}</tbody>
      ),
    )

  return (
    <>
      <PageHeader
        title="口座・残高"
        description="残高は「その日に確認した値」の記録です。残高の差から支出を推測することはありません。"
        actions={
          <>
            <Button icon={Plus} onClick={() => setEditing('new')}>
              口座を追加
            </Button>
            <Button variant="primary" icon={RefreshCw} onClick={() => setBulkOpen(true)} disabled={active.length === 0}>
              残高を一括更新
            </Button>
          </>
        }
      />

      <Panel title="口座" subtitle={`${active.length} 件の有効な口座`} flush>
        {active.length === 0 ? (
          <EmptyState
            icon={Landmark}
            title="口座がまだありません"
            action={
              <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
                口座を追加
              </Button>
            }
          >
            銀行口座、マルチ通貨ウォレットの各通貨、現金などを登録します。口座番号は不要です。
          </EmptyState>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">口座</th>
                  <th scope="col" className="num">
                    最新の残高
                  </th>
                  <th scope="col" className="num hide-sm">
                    {base} 換算
                  </th>
                  <th scope="col" className="hide-sm">
                    記録日
                  </th>
                  <th scope="col" className="col-actions">
                    <span className="visually-hidden">操作</span>
                  </th>
                </tr>
              </thead>
              {renderSections(active)}
            </table>
          </div>
        )}
        {archived.length > 0 ? (
          <div className="panel-footer">
            <button type="button" className="link-button" onClick={() => setShowArchived((v) => !v)} aria-expanded={showArchived}>
              アーカイブ済みの口座 ({archived.length})
            </button>
            {showArchived ? (
              <div className="table-scroll">
                <table className="data-table">{renderSections(archived)}</table>
              </div>
            ) : null}
          </div>
        ) : null}
      </Panel>

      <Panel title="残高の記録履歴" subtitle="全口座の記録 (完全) だけが資産推移グラフに使われます。各記録は記録時の為替レートを保持します。" flush>
        {snapshots.length === 0 ? (
          <EmptyState icon={History} title="記録はまだありません">
            「残高を一括更新」から、全口座の残高をまとめて記録できます。
          </EmptyState>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">記録日</th>
                  <th scope="col">種類</th>
                  <th scope="col" className="num">
                    合計 (記録時レート)
                  </th>
                  <th scope="col" className="hide-sm">
                    メモ
                  </th>
                  <th scope="col" className="col-actions">
                    <span className="visually-hidden">操作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {snapshots.map((snapshot) => {
                  const total = snapshotTotal(snapshot, accountsById)
                  return (
                    <tr key={snapshot.id}>
                      <th scope="row">
                        <span className="cell-main">{f.date(snapshot.asOfDate)}</span>
                        {snapshot.correctedAt ? <span className="cell-sub">修正済み</span> : null}
                      </th>
                      <td>
                        {snapshot.kind === 'complete' ? <Tag tone="good">全口座</Tag> : <Tag>部分 ({snapshot.balances.length}口座)</Tag>}
                      </td>
                      <td className="num">
                        {snapshot.kind === 'partial'
                          ? <span className="muted">—</span>
                          : total.totalMinor === null
                            ? <span className="muted">レート不足</span>
                            : f.money(total.totalMinor, snapshot.baseCurrency)}
                      </td>
                      <td className="muted hide-sm">{snapshot.note ?? ''}</td>
                      <td className="row-actions">
                        <IconButton icon={Pencil} label={`${f.date(snapshot.asOfDate)} の記録を修正`} onClick={() => setCorrecting(snapshot)} />
                        <IconButton icon={Trash2} label={`${f.date(snapshot.asOfDate)} の記録を削除`} onClick={() => void removeSnapshot(snapshot)} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {editing ? <AccountFormModal account={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} /> : null}
      {bulkOpen ? <BalanceUpdateModal onClose={() => setBulkOpen(false)} /> : null}
      {recordFor ? <AccountBalanceModal account={recordFor} onClose={() => setRecordFor(null)} /> : null}
      {correcting ? <SnapshotEditModal snapshot={correcting} onClose={() => setCorrecting(null)} /> : null}
      {historyFor ? (
        <Modal open title={`${historyFor.name} の残高履歴`} onClose={() => setHistoryFor(null)}>
          <AccountHistory account={historyFor} />
        </Modal>
      ) : null}
    </>
  )
}

function AccountHistory({ account }: { account: Account }) {
  const data = useFinanceData()
  const f = useFormat()
  const observations = observationsForAccount(data.balanceHistory, account.id)
  if (observations.length === 0) return <p className="muted">まだ記録がありません。</p>
  return (
    <div className="table-scroll">
      <table className="data-table compact">
        <thead>
          <tr>
            <th scope="col">記録日</th>
            <th scope="col" className="num">
              残高 ({account.currency})
            </th>
            <th scope="col">種類</th>
            <th scope="col">メモ</th>
          </tr>
        </thead>
        <tbody>
          {observations.map((o) => (
            <tr key={`${o.snapshotId}`}>
              <td>{f.date(o.date)}</td>
              <td className="num">{f.money(o.amountMinor, account.currency)}</td>
              <td>{o.kind === 'complete' ? '全口座' : '個別'}</td>
              <td className="muted">{o.note ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
