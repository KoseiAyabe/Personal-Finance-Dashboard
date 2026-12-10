import { Archive, Download, FolderOpen, Save, X } from 'lucide-react'
import { useState } from 'react'
import { ImportExportPanel } from '../components/ImportExportPanel'
import { Button } from '../components/ui/Button'
import { useFeedback } from '../components/ui/feedbackContext'
import { CurrencySelect, Field, FormGrid, MoneyInput, Select, TextInput } from '../components/ui/fields'
import { PageHeader, Panel } from '../components/ui/Panel'
import { parseOptionalMoney, parseRate, validateDate, type Errors } from '../components/forms/formUtils'
import { CURRENCY_CODES, type CurrencyCode } from '../domain/currency'
import { formatMinorPlain } from '../domain/money'
import { changeBaseCurrency, updateExchangeRates, updateSettings } from '../domain/mutations'
import { useFormat } from '../hooks/useFormat'
import { useToday } from '../hooks/useToday'
import { CURRENCY_NAMES, LOCALE_OPTIONS } from '../i18n/ja'
import { useFinance, useFinanceData } from '../state/financeContext'

export function SettingsPage() {
  return (
    <>
      <PageHeader title="設定" description="基準通貨、表示形式、為替レート、アラートの基準、ファイルの保存とバックアップ。" />
      <div className="settings-grid">
        <FilePanel />
        <GeneralSettings />
        <RatesSettings />
        <ImportExportPanel />
      </div>
    </>
  )
}

function FilePanel() {
  const { source, save, saveAs, openFile, exportCopy, exportBackup, closeDocument, fsaSupported, lastSavedAt, dirty } = useFinance()
  const f = useFormat()
  const name = source?.kind === 'file' || source?.kind === 'copy' ? source.name : source?.kind === 'demo' ? 'デモデータ (保存先なし)' : '新規 (未保存)'
  return (
    <Panel title="データファイル" subtitle="すべてのデータはこの 1 つの JSON ファイルに保存されます。">
      <dl className="detail-list">
        <div>
          <dt>ファイル</dt>
          <dd>{name}</dd>
        </div>
        <div>
          <dt>状態</dt>
          <dd>{dirty ? '未保存の変更があります' : lastSavedAt ? `保存済み (${f.date(lastSavedAt.toISOString().slice(0, 10))})` : '変更なし'}</dd>
        </div>
        <div>
          <dt>保存方式</dt>
          <dd>
            {source?.kind === 'file'
              ? '開いたファイルに上書き保存'
              : fsaSupported
                ? '保存時に保存先を選択'
                : 'コピーのダウンロードのみ (このブラウザは上書き保存に未対応)'}
          </dd>
        </div>
      </dl>
      <div className="button-row">
        {fsaSupported ? (
          <>
            <Button variant="primary" icon={Save} onClick={() => void save()}>
              {source?.kind === 'file' ? '保存' : '名前を付けて保存'}
            </Button>
            {source?.kind === 'file' ? <Button onClick={() => void saveAs()}>別名で保存</Button> : null}
          </>
        ) : null}
        <Button icon={Download} onClick={exportCopy}>
          コピーをダウンロード
        </Button>
        <Button icon={Archive} onClick={exportBackup}>
          日付付きバックアップ
        </Button>
        <Button icon={FolderOpen} onClick={() => void openFile()}>
          別のファイルを開く
        </Button>
        <Button variant="ghost" icon={X} onClick={() => void closeDocument()}>
          閉じる
        </Button>
      </div>
      <ul className="note-list">
        <li>ファイルはプレーンテキストの JSON で、暗号化されません。共有フォルダや公開リポジトリに置かないでください。</li>
        <li>インポートや大きな変更の前には「日付付きバックアップ」を書き出すことをおすすめします。</li>
        <li>ページを再読み込みすると、ファイルをもう一度開く必要があります (ブラウザにデータは保存されません)。</li>
      </ul>
    </Panel>
  )
}

function intIn(value: string, min: number, max: number): number | null {
  const n = Number(value)
  return Number.isInteger(n) && n >= min && n <= max ? n : null
}

function GeneralSettings() {
  const data = useFinanceData()
  const { update } = useFinance()
  const { confirm, toast } = useFeedback()
  const today = useToday()
  const s = data.settings
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>(s.baseCurrency)
  const [locale, setLocale] = useState(s.locale)
  const [alertDays, setAlertDays] = useState(String(s.alertDays))
  const [criticalDays, setCriticalDays] = useState(String(s.criticalDays))
  const [staleDays, setStaleDays] = useState(String(s.staleBalanceDays))
  const [forecastMonths, setForecastMonths] = useState(String(s.forecastMonths))
  const [emergency, setEmergency] = useState(s.emergencyFundMinor !== undefined ? formatMinorPlain(s.emergencyFundMinor, s.baseCurrency) : '')
  const [errors, setErrors] = useState<Errors>({})


  const submit = async () => {
    const next: Errors = {}
    const a = intIn(alertDays, 0, 90)
    const c = intIn(criticalDays, 0, 90)
    const st = intIn(staleDays, 1, 365)
    const fm = intIn(forecastMonths, 1, 12)
    if (a === null) next.alertDays = '0〜90 の整数で入力してください'
    if (c === null) next.criticalDays = '0〜90 の整数で入力してください'
    else if (a !== null && c > a) next.criticalDays = '「注意」の日数以下にしてください'
    if (st === null) next.staleDays = '1〜365 の整数で入力してください'
    if (fm === null) next.forecastMonths = '1〜12 の整数で入力してください'
    const parsedEmergency = parseOptionalMoney(emergency, s.baseCurrency)
    if (parsedEmergency.error) next.emergency = parsedEmergency.error
    setErrors(next)
    if (Object.keys(next).length > 0 || a === null || c === null || st === null || fm === null) return

    if (baseCurrency !== s.baseCurrency) {
      const ok = await confirm({
        title: `基準通貨を ${baseCurrency} に変更しますか？`,
        message:
          '現在の為替レートはリセットされ、各通貨のレートを再入力する必要があります。過去の記録は記録時の基準通貨とレートのまま保持され、換算できない記録は推移グラフから除外されます。生活防衛資金の目標額もリセットされます。',
        confirmLabel: '変更する',
      })
      if (!ok) return
    }
    const saved = update((d) => {
      const withSettings = updateSettings(d, {
        ...d.settings,
        locale,
        alertDays: a,
        criticalDays: c,
        staleBalanceDays: st,
        forecastMonths: fm,
        emergencyFundMinor: parsedEmergency.minor ?? undefined,
      })
      return changeBaseCurrency(withSettings, baseCurrency, today)
    })
    if (saved) toast({ tone: 'success', title: '設定を更新しました' })
  }

  return (
    <Panel title="基本設定">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        noValidate
      >
        <FormGrid>
          <Field label="基準通貨" hint="合計額の表示通貨。">
            {(props) => <CurrencySelect {...props} value={baseCurrency} onChange={setBaseCurrency} />}
          </Field>
          <Field label="表示形式 (日付・金額)">
            {(props) => (
              <Select {...props} value={locale} onChange={(e) => setLocale(e.target.value)}>
                {LOCALE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="「注意」とする日数" error={errors.alertDays} hint="この日数以内に残高不足になる場合">
            {(props) => <TextInput {...props} inputMode="numeric" value={alertDays} onChange={(e) => setAlertDays(e.target.value)} />}
          </Field>
          <Field label="「緊急」とする日数" error={errors.criticalDays}>
            {(props) => <TextInput {...props} inputMode="numeric" value={criticalDays} onChange={(e) => setCriticalDays(e.target.value)} />}
          </Field>
          <Field label="残高を「古い」とみなす日数" error={errors.staleDays}>
            {(props) => <TextInput {...props} inputMode="numeric" value={staleDays} onChange={(e) => setStaleDays(e.target.value)} />}
          </Field>
          <Field label="資金計画の期間 (月)" error={errors.forecastMonths}>
            {(props) => <TextInput {...props} inputMode="numeric" value={forecastMonths} onChange={(e) => setForecastMonths(e.target.value)} />}
          </Field>
          <Field label={`生活防衛資金の目安 (${s.baseCurrency}、任意)`} error={errors.emergency} className="span-2">
            {(props) => <MoneyInput {...props} currency={s.baseCurrency} value={emergency} onChange={setEmergency} placeholder="未設定" />}
          </Field>
        </FormGrid>
        <div className="form-actions">
          <Button variant="primary" type="submit">
            設定を保存
          </Button>
        </div>
      </form>
    </Panel>
  )
}

function RatesSettings() {
  const data = useFinanceData()
  const { update } = useFinance()
  const { toast } = useFeedback()
  const f = useFormat()
  const base = data.settings.baseCurrency
  const used = new Set(data.accounts.map((a) => a.currency))
  for (const rule of data.recurringPayments) used.add(rule.currency)
  for (const goal of data.goals) used.add(goal.currency)
  for (const debt of data.debts) used.add(debt.currency)
  const initial = CURRENCY_CODES.filter((c) => c !== base && (used.has(c) || data.exchangeRates.ratesToBase[c] !== undefined))
  const [currencies, setCurrencies] = useState<CurrencyCode[]>(initial)
  const [asOfDate, setAsOfDate] = useState(data.exchangeRates.asOfDate)
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.map((c) => [c, data.exchangeRates.ratesToBase[c]?.toString() ?? ''])),
  )
  const [errors, setErrors] = useState<Errors>({})
  const addable = CURRENCY_CODES.filter((c) => c !== base && !currencies.includes(c))

  const submit = () => {
    const next: Errors = {}
    const dateError = validateDate(asOfDate, 'レートの日付')
    if (dateError) next.date = dateError
    const ratesToBase: Partial<Record<CurrencyCode, number>> = { [base]: 1 }
    for (const currency of currencies) {
      const parsed = parseRate(values[currency] ?? '')
      if (parsed.error) next[currency] = parsed.error
      else if (parsed.rate !== null) ratesToBase[currency] = parsed.rate
    }
    setErrors(next)
    if (Object.keys(next).length > 0) return
    if (update((d) => updateExchangeRates(d, { asOfDate, ratesToBase }))) toast({ tone: 'success', title: '為替レートを更新しました' })
  }

  return (
    <Panel
      title="為替レート"
      subtitle={`1 単位の外貨が何 ${base} か。過去の記録は記録時のレートを保持するため、ここを変えても履歴は変わりません。`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        noValidate
      >
        <FormGrid columns={3}>
          <Field label="レートの日付" error={errors.date}>
            {(props) => <TextInput {...props} type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} />}
          </Field>
          <Field label={`${base} (基準通貨)`}>{(props) => <TextInput {...props} value="1" disabled />}</Field>
          {currencies.map((currency) => (
            <Field key={currency} label={`1 ${currency} =`} error={errors[currency]} hint={values[currency] ? undefined : '未設定 (合計が不完全になります)'}>
              {(props) => (
                <div className="money-input">
                  <input
                    {...props}
                    className="input"
                    inputMode="decimal"
                    value={values[currency] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [currency]: e.target.value }))}
                    placeholder={CURRENCY_NAMES[currency]}
                  />
                  <span className="money-input-currency">{base}</span>
                </div>
              )}
            </Field>
          ))}
        </FormGrid>
        <div className="form-actions">
          {addable.length > 0 ? (
            <Select
              aria-label="通貨を追加"
              value=""
              onChange={(e) => {
                const code = e.target.value as CurrencyCode
                if (code) setCurrencies((list) => [...list, code])
              }}
              className="inline-select"
            >
              <option value="">通貨を追加…</option>
              {addable.map((c) => (
                <option key={c} value={c}>
                  {c} — {CURRENCY_NAMES[c]}
                </option>
              ))}
            </Select>
          ) : null}
          <Button variant="primary" type="submit">
            レートを保存
          </Button>
        </div>
        <p className="muted small">
          現在のレート日付: {f.date(data.exchangeRates.asOfDate)}。レートは自動取得しません (外部サービスに接続しないため)。
        </p>
      </form>
    </Panel>
  )
}
