# Personal Finance Dashboard

[日本語](README.md) | **English**

A local-first, single-user dashboard for people who keep money in several bank accounts, cards and currencies. It answers three questions:

1. **How much cash do I have now?** Multi-currency balances converted to one base currency.
2. **What payments are coming up?** Card bills, recurring payments and one-off events on a calendar and a list.
3. **Will each account have enough money on the day it is debited?** Per-account funding alerts.

Everything stays on your machine in one human-readable JSON file. There is no server, database, account, telemetry or cloud sync, and the app works offline once it is installed. The UI is in Japanese.

> **Status:** P0 (MVP) and P1 are complete. See [Scope](#scope).

![Dashboard](docs/images/dashboard.png)

A step-by-step **[user guide](docs/manual.md)** covers first-time setup, the weekly routine, how to read each screen and troubleshooting. It is in Japanese only, like the UI.

## Quick start

Requirements: Node.js 20.19+ or 22.12+ (developed on Node 24) and npm.

```sh
npm install
npm run dev        # http://localhost:5173
```

On the welcome screen, choose **デモデータで試す** (try demo data) to explore with synthetic data, **新規データを作成** (create new data) to start an empty file, or **ファイルを選択** (choose file) to open an existing `finance.json`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build the production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run the automated tests once (Vitest) |
| `npm run test:watch` | Run the tests in watch mode |
| `npm run lint` | Lint with oxlint (warnings fail the run) |
| `npm run typecheck` | Type-check only |
| `npm run screenshots` | Build, then retake the user-guide screenshots in `docs/images/` (needs Chrome) |

For the best experience use desktop **Chrome or Edge** on `localhost`. See [Storage and browser support](#storage-and-browser-support).

## Features

- **Dashboard:** total cash in the base currency, last update and FX-rate dates, warnings for stale or missing data, funding alerts, payments due in the next 30 days (confirmed and estimated shown separately), cash trend chart with a table view, currency composition, and balances by account.
- **Accounts and balances:** create, edit, archive and delete (unused) accounts, group multi-currency wallets, and exclude accounts from assets. Enter all balances at once on a given date, record a single account, view each account's history, and correct or delete past records with confirmation.
- **Payments:** cards (closing day, payment day and month offset, funding account), monthly card bills (estimated, confirmed, paid or cancelled; the amount can be left unknown), recurring expenses, income and transfers (weekly, monthly or yearly; an expense is paid from an account or charged to a card, and a transfer moves money between two accounts of one currency), and one-off income, expense and transfer events. A month calendar and a filterable list. You can edit or skip a single occurrence without creating a duplicate.
- **Funding alerts:** for each account, a cumulative projected balance from the latest balance record, the earliest shortage date, and the extra money needed. Severity is 緊急 (critical), 注意 (warning), 予定 (planned), 要確認 (needs review) or 資金確保 (funded). By default only confirmed income counts; you can switch to include planned income.
- **Planning (P1):** a monthly cash forecast for 1–12 months.
  - **Scenarios:** confirmed income only (default), or including planned income.
  - **Headline figures:** current cash, the end-of-period estimate, the lowest month-end balance (with the number of accounts that go short), and the emergency-fund status.
  - **Cash chart:** recorded cash (solid line) next to both scenarios (dashed lines), with a table view.
  - **Monthly outlook:** money in and out per month as bars and a table, with fees and FX differences shown separately, plus the debt balance and interest.
  - **By account:** month-end balances in each account's own currency.
  - **Debts:** add, edit and delete debts. Shows principal reduction, estimated interest and the payoff date.
  - **Savings goals:** add, edit and delete goals. Progress counts only the balances of the accounts you link; the app never sets money aside for you.
- **Settings:** base currency, locale, manual exchange rates with a date, alert thresholds, and file actions including a dated backup.

![Planning](docs/images/planning.png)

## Data file

All data lives in one JSON file. [`examples/finance.example.json`](examples/finance.example.json) is a complete synthetic example. Regenerate it with `node scripts/generate-example.mjs` after changing the demo data.

```jsonc
{
  "schemaVersion": 1,
  "settings": { "baseCurrency": "JPY", "locale": "ja-JP", "alertDays": 7, "criticalDays": 3, "forecastMonths": 6, "staleBalanceDays": 31 },
  "exchangeRates": { "asOfDate": "2026-01-13", "ratesToBase": { "JPY": 1, "USD": 151.2 } },
  "accounts": [],          // bank | wallet | cash | other; includeInAssets; optional group
  "balanceHistory": [],    // snapshots: asOfDate, balances[], the rates and base currency at that time, complete | partial
  "cards": [],             // no card numbers: name, currency, paymentAccountId, closingDay?, paymentDay, paymentMonthOffset
  "cardBills": [],         // one per card and billingMonth (the closing month); amountMinor may be null (unknown)
  "recurringPayments": [], // expense | income | transfer; weekly | monthly | yearly; route account | card; optional inclusive endDate; income may set confirmedIncome: true; a transfer sets toAccountId and an optional feeMinor
  "scheduledEvents": [],   // one-off income/expense/transfer, and per-occurrence overrides of recurring rules
  "debts": [],             // P1, optional
  "goals": []              // P1, optional
}
```

- **Money** is stored as integers in minor units: JPY and KRW have 0 decimal places, the other supported currencies have 2. Supported currencies are JPY, USD, EUR, GBP, CAD, AUD, NZD, CHF, SGD, HKD, KRW and CNY.
- **Exchange rates** give how many base-currency units equal one unit of the other currency. The base currency is always 1.
- **Dates** are `YYYY-MM-DD` in local time. Timestamps are ISO 8601 UTC.
- When you open a file, it is checked against the schema (Zod) and for referential integrity. If the file is invalid, the app lists the errors and keeps the data that is currently open.
- No account numbers, card numbers, CVVs, passwords or tokens are needed, so do not enter them.

## Storage and browser support

| | Chrome / Edge (desktop) | Safari, Firefox, mobile browsers |
| --- | --- | --- |
| Open a file | File picker (File System Access API) | Standard file input |
| Save | Overwrites the opened file in place (**保存**, ⌘S / Ctrl+S) | Downloads a **copy** only; the original file is never overwritten |
| Save to a new location | **名前を付けて保存** (⇧⌘S / Shift+Ctrl+S) | Downloads a copy |

- The app reports a save as successful only after `createWritable`, `write` and `close` have all finished. If a save fails, your changes stay in memory as unsaved, so you can retry or download a copy.
- If write permission has been revoked, the app asks for it again when you click save. If you refuse, the error message offers to save to another location.
- File handles are not kept between sessions. After you reload the page, open the file again.
- The app does not keep financial data in browser storage (localStorage or IndexedDB). When you close the tab, the only copy is your file.
- If you leave the page with unsaved changes, the browser warns you. It does not warn if the latest state was already downloaded as a copy.
- **バックアップ** (backup) downloads `finance-backup-YYYY-MM-DD.json`. Make a backup before large edits.
- Demo data can never overwrite your file. Saving it always asks for a new location.

## Privacy

- The data file is **plain-text JSON and is not encrypted** by this app. Keep it somewhere private, and not in a shared folder or public repository.
- `.gitignore` excludes `finance.json`, `finance-*.json`, `*.private.json`, `*.private.csv` and the `data/`, `backups/` and `private/` folders. `.gitignore` does not untrack files that are already committed. Review staged changes and history before you publish.
- Everything in this repository (demo data, fixtures, the example file, tests) is synthetic. Do not add real balances, names, screenshots or statements to issues, tests or commits.
- The app never logs financial data to the console and makes no network requests at runtime. All fonts and assets are bundled.

## Calculation rules and assumptions

- **Rounding:** amounts are converted exactly, summed, and rounded **once per total** to the base currency's minor unit, with halves rounded away from zero.
- **Missing data is never zero:** if a balance or exchange rate is missing, the total is marked incomplete and the known part is shown separately. Unknown bill amounts are shown as 未確定 (not yet known).
- **History is not rewritten:** the trend chart uses only complete snapshots, each converted with the rates saved in that snapshot. A snapshot in a different base currency is converted only if its own rates allow it. Otherwise it is excluded, and the chart says so.
- **Balances are observations,** not income or spending. The app never infers transactions from balance changes.
- **Recurrence:** a monthly payment on the 29th–31st moves to the last day of shorter months without shifting later months (Jan 31 → Feb 28 → Mar 31). A yearly Feb 29 becomes Feb 28 in non-leap years. End dates are inclusive. Each occurrence is identified as `ruleId:date`, so an edit or skip replaces that occurrence instead of adding another.
- **Card bills:** `billingMonth` is the month the statement closes. A charge on or before the closing day belongs to that month, and a later charge to the next month. The default due date is `paymentDay` of `billingMonth + paymentMonthOffset`. Holidays are **not** adjusted, so enter the date the issuer confirms. If a bill (other than cancelled) exists for a month, it replaces the estimate built from card-charged recurring payments, so nothing is counted twice. A card without a closing day is never estimated. Instead, it asks you to enter the bill (要確認).
- **Funding alerts** are calculated per account in that account's currency, starting from its latest balance record. Payments due on the same day are combined.
  - A paid item dated on or before the record is not deducted. A paid item dated after it is deducted once until you record a new balance.
  - An unpaid item dated on or before the record is deducted and flagged for reconciliation.
  - An overdue unpaid item is critical.
  - Recurring items dated before the record are assumed to be included in it. On the record date itself, expenses are deducted (flagged for reconciliation) and income is ignored.
- **Conservative mode** (the default) counts confirmed income only. By default, recurring income counts as estimated. For a fixed salary, turn on **確定した収入として扱う** (treat as confirmed income) on the recurring income; every payday then counts as confirmed. To count a single payday instead, edit that occurrence. A recurring transfer is money you move yourself, so every occurrence counts as confirmed and credits the destination in conservative mode too.
- **Forecast:** each account starts from its latest balance record and uses the same flow rules as the funding alerts. Transfers between your own accounts do not change the total, apart from explicit fees. FX and rounding differences are shown separately. The total uses the current exchange rates, fixed for the whole period. Accounts without a balance or a rate are left out of the total, and the page says which ones.
- **Debts:** only payments dated after the debt's balance date count. Each payment is split into interest and principal. Interest uses the amount entered on the event, or is estimated from the annual rate and labeled as an estimate. Principal reduces the debt and interest is an expense. The cash outflow is counted once, by the payment itself. A debt event on the same date as its linked recurring payment replaces that occurrence.
- **Dates** use the device's local calendar. The app re-checks the date every minute and whenever the window regains focus, and recalculates when the day changes.
- **No background notifications:** alerts appear only inside the app while it is open.

## Manual smoke test

Run this after changes to persistence or the main flows. Use Chrome or Edge with `npm run dev` or `npm run build && npm run preview`.

1. Choose **新規データを作成** (create new data) with base currency JPY.
2. **口座・残高 → 口座を追加** (accounts → add account): add a JPY bank account.
3. **残高を一括更新** (update all balances): enter 40,000 for today and choose **記録する** (record).
4. **支払い → カード・請求 → カードを追加** (payments → cards & bills → add card): add a card paid from that account.
5. **請求を追加** (add bill): a confirmed bill of 55,000 due in 5 days.
6. Open the dashboard. Expect a total of ¥40,000 and a 注意 (warning) alert for that account asking for ¥15,000.
7. **名前を付けて保存** (save as): save as `finance.json` in a folder outside this repository. Expect a success toast, and the top bar shows the file name.
8. Reload the page, open the same file, and check that the total and alert are unchanged.
9. Edit the bill to 35,000. The alert should clear (資金確保, funded). Press ⌘S / Ctrl+S and confirm the file was overwritten.
10. Make another change and try to close the tab. The browser should warn about unsaved changes.
11. Repeat steps 7–8 in Safari or Firefox (download a copy, then open it with the file input).
12. Narrow the window below 900 px and check that the bottom navigation and pages are usable.
13. Open **資金計画** (planning). The month that contains the bill's due date should end at ¥5,000 (40,000 − 35,000). Add a goal linked to the account and a debt, and check that both appear and that the file is marked as having unsaved changes.

## Project structure

```
src/
  domain/      pure financial logic (money, dates, recurrence, billing, funding, assets, schema, mutations, demo data)
  services/    JSON validation/serialization and file persistence adapters
  state/       document state (React context): open/save/dirty tracking
  components/  UI building blocks, forms, charts, payment views
  pages/       Dashboard, Accounts, Payments, Planning, Settings
  i18n/ja.ts   Japanese UI strings
tests/         Vitest tests for the domain and service layers
examples/      synthetic example data file
scripts/       regenerate the example file and the user-guide screenshots (demo data only)
docs/          user guide (manual.md) and its images (images/), working specification notes (spec-notes.md); all in Japanese
```

Financial calculations live in `src/domain` as pure functions with tests. React components only display results and call mutations. Design decisions made during development are recorded in [`docs/spec-notes.md`](docs/spec-notes.md) (in Japanese), and the original requirements are in [`requirements.md`](requirements.md).

## Scope

- **P0 (done):** local JSON open and save; account CRUD; multi-currency balances; balance snapshots; dashboard charts; cards and bills; recurring payments; payment calendar and list; per-account funding alerts.
- **P1 (done):** the Planning page with the monthly cash-flow forecast, debt and savings-goal editing, the "include planned income" funding mode, recurring income that can be treated as confirmed, and recurring transfers.
- **Out of scope:** authentication, cloud sync, databases, bank integrations, scraping, payment execution, and a mandatory daily expense ledger.

## Known limitations

- Exchange rates are entered manually. There is no automatic FX download.
- Due dates are not adjusted for holidays.
- In-place saving needs the File System Access API (desktop Chrome or Edge). Other browsers can only download copies.
- After a reload you must reopen the file.
- The data file is not encrypted.
- Day-to-day spending (groceries and so on) is in the forecast only if you add it as a recurring payment. It is not estimated from your history.
- The UI is Japanese only. Strings are kept in `src/i18n/ja.ts`.

## License

The repository owner has not chosen a license yet.
