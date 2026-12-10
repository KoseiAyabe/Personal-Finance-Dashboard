import { CURRENCY_CODES, type CurrencyCode } from '../../domain/currency'
import type { AssetSummary } from '../../domain/assets'
import type { Account } from '../../domain/schema'
import { useFormat } from '../../hooks/useFormat'
import { CURRENCY_NAMES } from '../../i18n/ja'

const SLOT_COUNT = 8

/**
 * Stable color per currency (color follows the entity, never its rank): base currency first,
 * then other currencies used by the document in a fixed ISO order.
 */
function currencySlots(baseCurrency: CurrencyCode, accounts: Account[]): Map<CurrencyCode, number> {
  const used = new Set(accounts.map((a) => a.currency))
  const ordered = [baseCurrency, ...CURRENCY_CODES.filter((c) => c !== baseCurrency && used.has(c))]
  return new Map(ordered.map((code, index) => [code, Math.min(index, SLOT_COUNT - 1) + 1]))
}

/**
 * Part-to-whole beside its figures: a thin segmented bar (no text on it) above a list that
 * gives each currency's name, amounts and share.
 */
export function CurrencyBreakdown({ summary, accounts }: { summary: AssetSummary; accounts: Account[] }) {
  const f = useFormat()
  const slots = currencySlots(summary.baseCurrency, accounts)
  const parts = summary.byCurrency.filter((entry) => entry.share !== null && entry.share > 0)

  if (summary.byCurrency.length === 0) {
    return <p className="muted">残高を記録すると通貨別の構成が表示されます。</p>
  }

  return (
    <div className="breakdown">
      <div
        className="seg-bar"
        role="img"
        aria-label={parts.map((p) => `${p.currency} ${Math.round((p.share ?? 0) * 100)}%`).join('、')}
      >
        {parts.map((part) => (
          <span
            key={part.currency}
            className="seg-part"
            style={{ flexGrow: part.share ?? 0, background: `var(--series-${slots.get(part.currency) ?? 8})` }}
            title={`${part.currency}: ${Math.round((part.share ?? 0) * 1000) / 10}%`}
          />
        ))}
      </div>
      <ul className="legend-list">
        {summary.byCurrency.map((entry) => (
          <li key={entry.currency}>
            <span className="swatch" style={{ background: `var(--series-${slots.get(entry.currency) ?? 8})` }} aria-hidden />
            <span className="legend-name">
              <strong>{entry.currency}</strong>
              <span className="muted">{CURRENCY_NAMES[entry.currency]}</span>
            </span>
            <span className="legend-values">
              <span className="num">{f.money(entry.nativeMinor, entry.currency)}</span>
              {entry.currency !== summary.baseCurrency ? (
                <span className="muted num">
                  {entry.baseMinor === null ? 'レート未設定' : `≈ ${f.money(entry.baseMinor, summary.baseCurrency)}`}
                </span>
              ) : null}
            </span>
            <span className="legend-share num">{entry.share === null ? '—' : `${(entry.share * 100).toFixed(1)}%`}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
