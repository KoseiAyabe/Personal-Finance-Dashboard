# Personal Finance Dashboard — Requirements

- Status: Draft / MVP specification
- Version: 1.0
- Target: Local-first, single-user personal finance application
- UI language: Japanese by default; English-ready

## 1. Purpose

Build a lightweight personal finance dashboard for people who manage money across multiple bank accounts, cards and currencies. The app must answer three questions: how much money do I have now, what payments are coming up, and how will my cash position change over time?

The primary workflow is periodic balance reconciliation and upcoming payment management, not recording every purchase. The application must run locally, work offline after installation, and store financial data in a human-readable JSON file. The source code should be suitable for a public repository without disclosing personal financial information.

## 2. Scope and priorities

| Priority | Features |
| --- | --- |
| P0 — MVP | Local JSON open/save, account CRUD, multi-currency balances, balance snapshots, dashboard charts, cards and bills, recurring payments, payment calendar/list, account-level funding alerts |
| P1 — next iteration | Monthly cash-flow forecasts, income schedules, debt tracking, savings goals, CSV snapshot import, JSON backup/export improvements, ICS export |
| P2 — optional | Scenario comparison, localization UI, automatic FX retrieval (opt-in), desktop packaging, OS-level reminders |

Do not build authentication, cloud synchronization, a database, bank integrations, transaction scraping, payment execution, or a mandatory daily expense ledger. Do not require external services at runtime. Complete P0 before P1; avoid expanding scope merely to polish the MVP.

## 3. Technical architecture

- React + TypeScript (strict mode) + Vite.
- CSS or Tailwind CSS; choose one straightforward styling approach. Use Recharts for charts and Lucide React for icons.
- React state/context and pure domain functions; no heavy state library unless justified.
- Browser File System Access API as the preferred persistence adapter on desktop Chrome/Edge (`localhost` secure context). Feature-detect API availability.
- Fallback: standard file input for import and Blob download for export. Clearly distinguish exporting a copy from overwriting the original file.
- No backend, database, telemetry, analytics, external fonts, or CDN dependencies at runtime. All runtime assets must be bundled locally.
- `npm install`, `npm run dev`, `npm run build`, `npm run test`, `npm run lint` should be documented and functional. Use Vitest for domain tests.
- Suggested structure:

```text
src/
  components/       # reusable UI
  pages/            # dashboard, accounts, payments, planning, settings
  domain/           # types, schemas, money, dates, recurrence, forecasts
  services/         # file persistence, import/export
  hooks/
  styles/
  App.tsx
  main.tsx
examples/
  finance.example.json
  snapshots.example.csv
tests/
requirements.md
README.md
.gitignore
```

## 4. Persistence and privacy

### 4.1 File workflow

- Start with a welcome screen: create new data file, open existing file, or explore synthetic demo data.
- Use a single `finance.json` file as the source of truth. Never silently create or overwrite the user's file.
- Validate JSON at runtime (e.g. Zod) before replacing the in-memory state. Reject malformed files and unsupported schema versions with actionable errors. Preserve the currently open data on failure.
- Track dirty state; display file name, last successful save time and save status. Explicit Save / Save As actions and Cmd/Ctrl+S. Warn on navigation/close with unsaved changes where supported.
- File writes must await completion of `createWritable`, `write`, and `close`; never report success prematurely. On failure keep dirty state and allow retry/export. If permission is lost, request permission through a user gesture or offer Save As.
- Do not require IndexedDB or localStorage for financial data. File handles need not persist across reloads in MVP. Optional browser preferences may contain non-sensitive UI settings only.
- Export a dated JSON backup on demand; recommend backups before migration/import. Document that files are plain text and not encrypted by the app.
- Do not store real data under `public/` or bundle it into production assets. Never log financial payloads to the console. No account numbers, card numbers, CVV, credentials or tokens are required.

### 4.2 Public repository

Include only synthetic examples and fixtures. Use `.gitignore` before creating private data:

```gitignore
node_modules/
dist/
coverage/
data/
backups/
private/
finance.json
finance-*.json
*.private.json
*.private.csv
.env
.env.*
!.env.example
.DS_Store
```

Keep example files in `examples/` with names such as `finance.example.json` (not matched by private-file patterns). Prefer keeping real files outside the repository entirely. `.gitignore` does not remove tracked files or protect previously committed data; review staged changes and history before publishing. Do not include real balances, names, screenshots, exported statements, logs, or personal file paths in docs, tests or commits. Do not ask an AI coding agent to read real financial files. License selection is up to the repository owner; do not assume a license.

## 5. Domain model

Use stable UUIDs, referential integrity, and versioned schemas. Store dates as `YYYY-MM-DD` calendar dates; timestamps as ISO 8601 UTC. Store money in integer minor units (JPY 0 decimal places; USD/CAD/NZD/AUD/EUR 2). Validate safe integer range and currency precision. Format with Intl.NumberFormat. FX rates are positive decimal values representing base-currency units per one major unit of source currency; convert via currency exponents and round once to base minor units per displayed aggregate policy. Document rounding behavior and test it.

### 5.1 Entities

| Entity | Required fields / semantics |
| --- | --- |
| Settings | baseCurrency, locale, alertDays (default 7), criticalDays (default 3), forecastMonths (default 6), optional emergencyFundMinor |
| Account | id, name, type (`bank`, `wallet`, `cash`, `other`), currency, archived, includeInAssets; optional group/name for multi-currency wallets |
| BalanceSnapshot | id, asOfDate, recordedAt, balances [{accountId, amountMinor}], ratesToBase, baseCurrency; immutable historical observation except explicit correction |
| Card | id, name, currency, paymentAccountId, paymentDay, optional closingDay, paymentMonthOffset, archived; no card numbers |
| CardBill | id, cardId, billingMonth (`YYYY-MM`), dueDate, amountMinor (nullable if unknown), currency, paymentAccountId, status (`estimated`, `confirmed`, `paid`, `cancelled`), optional paidDate |
| RecurringPayment | id, name, amountMinor, currency, frequency, startDate, optional endDate, route (`account` or `card`), accountId or cardId, category, active; recurrence rules below |
| ScheduledEvent | id, name, direction (`income`, `expense`, `transfer`), dueDate, amountMinor (nullable for unknown), currency, accountId, status, optional sourceRuleId, occurrenceKey; transfer destination/amount as applicable |
| Debt (P1) | id, name, currency, outstandingPrincipalMinor, asOfDate, optional annualInterestRate, minimumPaymentMinor, linkedPaymentRuleId, targetPayoffDate |
| Goal (P1) | id, name, targetMinor, currency, targetDate, optional linkedAccountIds; no automatic earmarking unless explicitly configured |

A multi-currency wallet is represented by separate account entries per currency sharing a group label. A card is a payment instrument, not a cash asset. A credit limit is not an asset. Accounts excluded from assets can still be used for tracking payments (e.g. a third-party funding account); show them separately and exclude them from owned cash totals.

### 5.2 Example root JSON (synthetic)

```json
{
  "schemaVersion": 1,
  "settings": {
    "baseCurrency": "JPY",
    "locale": "ja-JP",
    "alertDays": 7,
    "criticalDays": 3,
    "forecastMonths": 6,
    "emergencyFundMinor": 200000
  },
  "exchangeRates": {"asOfDate": "2026-01-01", "ratesToBase": {"JPY": 1, "CAD": 100, "NZD": 80}},
  "accounts": [
    {"id": "demo-bank-1", "name": "Example Bank", "type": "bank", "currency": "JPY", "archived": false, "includeInAssets": true},
    {"id": "demo-bank-2", "name": "Example Foreign Bank", "type": "bank", "currency": "CAD", "archived": false, "includeInAssets": true}
  ],
  "balanceHistory": [
    {"id": "demo-snapshot-1", "asOfDate": "2026-01-01", "recordedAt": "2026-01-01T12:00:00Z", "baseCurrency": "JPY", "ratesToBase": {"JPY": 1, "CAD": 100}, "balances": [{"accountId": "demo-bank-1", "amountMinor": 100000}, {"accountId": "demo-bank-2", "amountMinor": 25000}]}
  ],
  "cards": [],
  "cardBills": [],
  "recurringPayments": [],
  "scheduledEvents": [],
  "debts": [],
  "goals": []
}
```

The example is illustrative; implementation must provide a canonical schema and valid fixture. Use UUIDs for newly created records (synthetic fixture IDs may be replaced with UUIDs). Derive current balance from the latest observation per account; do not maintain a second mutable balance field. Archive referenced accounts/cards instead of deleting historical records. Validate foreign keys and prevent new payment assignments to archived accounts. Account currency cannot be changed after monetary history exists; create a replacement account instead.

## 6. Screens and functional requirements

### 6.1 Dashboard (P0)

- Show total owned cash assets in base currency, account balances in native and base currencies, currency composition, historical cash asset trend, and upcoming payments requiring attention.
- Display last balance update, FX rate date, stale/missing rate warnings, and oldest account observation date. Missing balances/rates must not silently become zero; mark totals as incomplete.
- Separate confirmed payments and estimated payments. Display reported debts and cash less recorded liabilities when debt data exists (P1); never label an incomplete liability figure as full net worth.
- Provide quick actions: update balances, add bill, open/save data file.
- Charts: historical line chart and currency composition donut/bar chart; accessible numerical table as fallback. Historical values use each snapshot's stored rates; do not rewrite history with today's rate. If a historical base currency differs, segment the chart or explicitly convert using available historical cross rates; never mix incomparable values silently.

### 6.2 Accounts (P0)

- Create/edit/archive accounts; group wallet balances by provider; choose currency and ownership inclusion.
- Bulk balance entry with date, native currency input, validation and optional notes. Support zero and negative balances (e.g. overdraft).
- Save a complete portfolio snapshot from bulk entry; individual updates may create partial observations. Distinguish partial observations from complete snapshots; historical portfolio trend uses complete snapshots only unless clearly labeled otherwise.
- Allow correction of historical observations with confirmation. No silent deletion of history. Show account history and latest observation date.
- Changes to balances are observations, not income or expenses. Do not infer spending from balance differences alone.

### 6.3 Payments (P0)

- Card CRUD: name, currency, linked funding account, usual closing date and debit day. Require bill currency to match funding account currency for MVP; cross-currency settlement can be entered manually as a funding-currency bill with original amount in a note.
- Create monthly card bills, input confirmed charge and actual debit date, edit estimate, mark paid/cancelled. Unknown bill amount is not zero. Enforce one bill per card/billing month for MVP.
- Default bill date may be generated using paymentDay and month offset; actual date is editable. Do not claim automatic public-holiday adjustment; users enter the issuer-confirmed date.
- Recurring payments: weekly, monthly, yearly, one-time (via ScheduledEvent). Optional end date inclusive. Examples: rent, subscriptions, installment repayments, annual card fees.
- Calendar month view plus accessible sorted list with date, amount, currency, linked account/card, status, and funding warning. Filters: account, date range, status.
- For recurrence, use stable rule ID + scheduled date as occurrence key. Editing an occurrence must override rather than duplicate it; cancelling an occurrence must suppress regeneration. Monthly day 29–31 clamps to the last valid day of each month without drifting subsequent months; yearly Feb 29 clamps to Feb 28 in non-leap years. Generate occurrences only for the requested date window.
- Card-linked subscriptions/instalments contribute to estimated card spending, not direct bank debits. If a confirmed card bill exists for a billing period, it replaces estimates for that bill. Do not add the underlying purchases to the cash-flow debit again. If closing-date mapping is unavailable, display expected card charges separately and request a bill amount/date rather than guessing.
- Marking a bill paid must not silently mutate an observed bank balance; record paid date and ask for a fresh balance observation if needed.

### 6.4 Funding alerts (P0)

Compute per funding account, in its native currency. For each account, start from its most recent balance observation; process outstanding cash obligations chronologically, including all earlier obligations before later ones. Combine same-day debits; do not rely on intraday ordering. Credit card bills are bank obligations, not the card purchases behind them.

- Conservative view excludes expected/unconfirmed income. Optional forecast view (P1) includes planned income and explicit transfers, separately labeled.
- Outstanding obligations predating or on the observation date require reconciliation; never silently assume they are already reflected in the balance. Paid events on/before the balance observation are not deducted again. Paid events after the latest observation are deducted once in the projection until reconciled. If same-day timing is ambiguous, ask user to reconcile or use a documented conservative assumption and flag it.
- Show cumulative projected balance, earliest shortage date, minimum additional funding needed to cover obligations through the selected date, and whether estimates/unknowns affect confidence.
- Severity: overdue unresolved or shortage within criticalDays = critical; shortage within alertDays = warning; later shortage = planned; no known shortage = funded only if balances/rates/amounts are sufficiently complete. Unknown amount or stale balance = needs review, not a green assurance.
- Use local calendar dates, not UTC midnight parsing. Do not move a date due to timezone changes. Recalculate on opening the app, after edits, and when the local date changes while open.
- No bank actions or automatic transfers. Alerts are in-app only in P0. Browser-closed notification is not guaranteed; no promise of background reminders.

### 6.5 Planning (P1)

- Add dated income, expense and transfer events; optional recurring income. Define income as spendable/net amount or explicitly separate tax reserves; do not assume tax rates or residency.
- Project monthly opening cash, inflows, outflows, closing cash and debt principal; selectable horizon 1–12 months. Show per-account forecast as well as consolidated base-currency view. Keep actual observations and projections visually distinct.
- Internal transfers between included owned accounts do not count as consolidated income/expense. For cross-currency transfers record source amount/currency, destination amount/currency, and explicit fee; account for rounding/FX differences separately. Transfers to excluded or external accounts are external cash outflows for owned assets.
- Debt principal repayment reduces cash and debt; interest is an expense. Never count the same debt payment twice through a linked recurring rule and a separate scheduled event. Interest estimation is optional and must be clearly marked; allow manual lender-confirmed outstanding balance and payoff amount.
- Track savings goals, progress, emergency cash threshold and planned vs actual balances. If actual cash-flow data is incomplete, report net cash change rather than claiming exact monthly savings or spending.
- Support confirmed-only vs planned scenarios; exclude unknown/unconfirmed windfalls by default. Use editable fixed FX assumptions for forecast; label rate date and distinguish FX valuation changes from cash flow.

### 6.6 Settings / import / export

P0: base currency (initial setup; later changes must preserve historical semantics), locale, FX rates with date, alert thresholds, file actions and backup export. Support common ISO currencies at minimum JPY, USD, CAD, NZD, AUD, EUR, GBP. Base currency rate is always 1. Missing/invalid rates block affected totals.

P1: CSV snapshot import with preview and explicit mapping (date, account, currency, amount, optional rates). Ignore no rows silently; report errors, detect duplicates, and require confirmation before commit. Do not import duplicated currency-conversion columns as separate accounts. CSV export optional; sanitize spreadsheet formula injection for user-entered text. ICS export for scheduled payments with stable UID, all-day dates and optional VALARM; calendar client support varies and re-import may duplicate events. Do not imply calendar sync or guaranteed notifications.

## 7. UX and accessibility

- Clean, compact finance dashboard; desktop-first but usable on mobile widths. Navigation: Dashboard / Accounts / Payments / Planning (when available) / Settings.
- Prioritize upcoming funding problems and total cash above secondary charts. Use consistent typography, aligned numeric values, native currency labels, and locale-aware date/number formatting.
- Forms should have clear validation and inline errors. Provide empty states, confirmation for destructive actions, and visible save status. Keyboard navigation, labels, focus indicators, sufficient contrast; status must not rely on color alone.
- Japanese UI strings may be centralized in a simple dictionary; do not require a full i18n framework for P0. Code, schema and README should be understandable to public contributors.
- No actual personal information in default UI, screenshots or demo data. Synthetic demo mode must be visually identified and never overwrite a user's opened file.

## 8. Calculation examples and acceptance tests

All example values are invented. Use a fixed injected clock for date tests.

| Case | Expected result |
| --- | --- |
| JPY 100,000 + CAD 250.00 at 100 JPY/CAD | Total JPY 125,000 |
| Two unpaid bills JPY 30,000 and 25,000 against JPY 40,000 | First projected balance 10,000; second -15,000; funding needed 15,000 |
| Two same-day bills 30,000 + 25,000 against 40,000 | Same-day shortage 15,000 regardless of order |
| Unknown bill amount | Needs review; not treated as funded or zero |
| Card subscription 1,000 and confirmed monthly bill 12,000 | Bank projection deducts 12,000 only |
| Paid bill already reflected in latest observation | No second deduction |
| Paid bill after latest observation | Deduct once until reconciled |
| Monthly recurrence on 31st | Jan 31, Feb 28/29, Mar 31 |
| Recurring rule ends on an occurrence date | Include that occurrence, exclude later ones |
| One occurrence overridden/cancelled | No duplicate regeneration |
| FX rate changes after saving snapshot | Historical chart point remains unchanged |
| Missing FX rate or balance | Total flagged incomplete; no silent zero |
| Internal transfer (P1), JPY 10,000 between owned accounts | Consolidated cash unchanged excluding explicit fee |
| Debt payment (P1), principal 9,000 + interest 1,000 | Cash decreases 10,000; debt decreases 9,000; interest expense 1,000 |
| Invalid JSON / broken references | Error; current data retained |
| Save denied / failed | Dirty state preserved, no success message |

Test money conversion/rounding, schema validation, recurrence, billing period mapping, projection logic, missing data, and persistence adapter error paths. Manual smoke test: create file → add accounts → enter balances → add card and bill → see cumulative funding alert → save → reload/open → verify identical state. Also test fallback import/export, editing a bill, and narrow viewport usability.

## 9. Delivery plan and definition of done

### Phase A — Foundation

Scaffold Vite project; define runtime schema/types; implement money/date helpers and tests; implement file adapters, welcome screen and save status; add synthetic fixtures and privacy-safe `.gitignore`.

### Phase B — Assets

Implement accounts and snapshots, FX settings, current asset totals, historical chart and currency breakdown. Verify native/base currencies and missing-data handling.

### Phase C — Payments and alerts

Implement cards, bills, recurring payments, calendar/list and cumulative account-level funding warnings. Add recurrence and reconciliation tests.

### Phase D — P1 (only after MVP passes)

Implement income/expense/transfer planning, cash-flow forecast, debts and goals, then CSV/ICS and backup improvements as time permits.

P0 is complete when:

- All P0 screens and CRUD operations work without a network connection after installation.
- Financial data survives save/reopen via JSON; no database or server is required.
- Asset totals, historical values and funding alerts pass the acceptance tests.
- Confirmed card bills and underlying recurring expenses are not double counted.
- Build, lint and automated tests pass; manual smoke test is documented.
- Public repository contains only source code and synthetic data. README explains setup, data format, storage/permission limitations, privacy and scope.

## 10. Implementation instructions for Claude Code

1. Read this entire document and inspect the repository before making changes. If empty, scaffold the project.
2. Produce a short implementation plan and keep changes focused on P0. Make pragmatic choices where unspecified; document material deviations and assumptions in README.
3. Implement domain logic before UI; keep financial calculations in tested pure functions rather than React components.
4. Do not introduce a backend, database, authentication, paid service or cloud dependency. Do not inspect or commit real financial data. Use synthetic fixtures only.
5. Run tests, lint and production build at the end of each major phase; fix failures. Do not claim tests passed unless actually executed.
6. Prefer a small, maintainable working MVP over adding P1 features prematurely. Report implemented features, test/build results, remaining limitations, and how to start the app.

