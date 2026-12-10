import { FilePlus2, FolderOpen, Lock, MonitorSmartphone, ShieldCheck, Sparkles, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { BrandMark } from '../components/AppShell'
import { Button } from '../components/ui/Button'
import { CurrencySelect, Field, Select } from '../components/ui/fields'
import type { CurrencyCode } from '../domain/currency'
import { LOCALE_OPTIONS } from '../i18n/ja'
import { useFinance } from '../state/financeContext'

export function WelcomePage() {
  const { createNew, openFile, openDemo, fsaSupported } = useFinance()
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>('JPY')
  const [locale, setLocale] = useState('ja-JP')

  return (
    <div className="welcome">
      <header className="welcome-hero">
        <BrandMark />
        <h1>Personal Finance Dashboard</h1>
        <p>
          複数の銀行口座・カード・通貨をひとつのファイルで管理し、
          <br className="wide-only" />
          「今いくらあるか」「何の支払いが来るか」「残高は足りるか」をすぐに確認できます。
        </p>
      </header>

      <div className="welcome-actions">
        <section className="action-card">
          <div className="action-icon">
            <FilePlus2 size={22} aria-hidden />
          </div>
          <h2>新しく始める</h2>
          <p>空のデータで始めます。最初の保存時に保存場所を選びます。</p>
          <div className="action-fields">
            <Field label="基準通貨" hint="合計額の表示に使う通貨。あとから変更すると為替の再入力が必要です。">
              {(props) => <CurrencySelect {...props} value={baseCurrency} onChange={setBaseCurrency} />}
            </Field>
            <Field label="表示形式">
              {(props) => (
                <Select {...props} value={locale} onChange={(event) => setLocale(event.target.value)}>
                  {LOCALE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Button variant="primary" onClick={() => void createNew(baseCurrency, locale)}>
            新規データを作成
          </Button>
        </section>

        <section className="action-card">
          <div className="action-icon">
            <FolderOpen size={22} aria-hidden />
          </div>
          <h2>ファイルを開く</h2>
          <p>
            保存済みの <code>finance.json</code> を開きます。
            {fsaSupported ? '保存すると同じファイルに上書きされます。' : 'このブラウザでは上書き保存はできず、コピーのダウンロードになります。'}
          </p>
          <Button variant="secondary" icon={FolderOpen} onClick={() => void openFile()}>
            ファイルを選択
          </Button>
        </section>

        <section className="action-card">
          <div className="action-icon accent">
            <Sparkles size={22} aria-hidden />
          </div>
          <h2>デモを見る</h2>
          <p>架空のサンプルデータで機能を試せます。あなたのファイルが上書きされることはありません。</p>
          <Button variant="secondary" icon={Sparkles} onClick={() => void openDemo()}>
            デモデータで試す
          </Button>
        </section>
      </div>

      <ul className="privacy-notes">
        <li>
          <WifiOff size={16} aria-hidden />
          サーバー・クラウド・外部サービスへの通信はありません。オフラインで動作します。
        </li>
        <li>
          <ShieldCheck size={16} aria-hidden />
          口座番号・カード番号・パスワードは不要です。入力しないでください。
        </li>
        <li>
          <Lock size={16} aria-hidden />
          データはプレーンな JSON ファイルで、このアプリでは暗号化されません。保存場所に注意してください。
        </li>
        <li>
          <MonitorSmartphone size={16} aria-hidden />
          {fsaSupported
            ? 'このブラウザはファイルの上書き保存に対応しています。'
            : '上書き保存にはデスクトップ版の Chrome / Edge を推奨します。'}
        </li>
      </ul>
    </div>
  )
}
