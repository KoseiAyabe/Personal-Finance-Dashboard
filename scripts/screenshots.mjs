// Regenerates the documentation screenshots in docs/images/ from the built-in synthetic demo data.
// Usage: npm run screenshots   (builds the app first)
// Needs Google Chrome or Chromium. Set CHROME_PATH if it is installed somewhere else.
// Only the demo data is used. Never point this script at a real data file.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'

/** Same fixed "today" as scripts/generate-example.mjs, so the screenshots match the example file. */
const FIXED_NOW = '2026-01-15T10:00:00+09:00'
const WIDTH = 1280
const HEIGHT = 800
const OUT_DIR = fileURLToPath(new URL('../docs/images/', import.meta.url))

function defaultChrome() {
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  if (process.platform === 'win32') return String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
  return 'google-chrome'
}

// Runs in the page before the app: freezes "today" and adds small helpers for driving the UI.
const PAGE_SETUP = `(() => {
  const RealDate = Date
  const offset = RealDate.parse(${JSON.stringify(FIXED_NOW)}) - RealDate.now()
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + offset)
      else super(...args)
    }
    static now() {
      return RealDate.now() + offset
    }
  }
  globalThis.Date = FixedDate
  const visible = (el) => el.getClientRects().length > 0
  const scope = () => [...document.querySelectorAll('dialog[open]')].pop() ?? document
  window.__shot = {
    click(text) {
      const buttons = [...scope().querySelectorAll('button, [role=tab], a')].filter(visible)
      const el = buttons.find((b) => b.textContent.trim() === text) ?? buttons.find((b) => b.textContent.trim().includes(text))
      if (!el) throw new Error('No button: ' + text)
      el.click()
    },
    tab(text) {
      const el = [...document.querySelectorAll('[role=tab], .segmented button')].filter(visible).find((b) => b.textContent.trim() === text)
      if (!el) throw new Error('No tab: ' + text)
      el.click()
    },
    clickLabel(label) {
      const el = scope().querySelector('[aria-label="' + label + '"]')
      if (!el) throw new Error('No control: ' + label)
      el.click()
    },
    panel(title) {
      const heading = [...document.querySelectorAll('.panel-title')].find((h) => h.textContent.trim() === title)
      if (!heading) throw new Error('No panel: ' + title)
      return heading.closest('.panel')
    },
    rect(el) {
      const r = el.getBoundingClientRect()
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }
    },
  }
})()`

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

mkdirSync(OUT_DIR, { recursive: true })
const server = await preview({ preview: { port: 4319, open: false }, logLevel: 'error' })
const baseUrl = server.resolvedUrls?.local[0]
const profile = mkdtempSync(join(tmpdir(), 'pfd-screenshots-'))
const port = 9400 + Math.floor(Math.random() * 400)
// Native date and month inputs follow Chrome's own language, not the emulated locale.
// Chrome on macOS ignores --lang and reads AppleLanguages. Headless Chrome takes its
// value as the start page, so it replaces about:blank there; the resolver rule stops
// that page, and anything else but the local preview, from being looked up.
const startArgs = process.platform === 'darwin' ? ['-AppleLanguages', '(ja)'] : ['about:blank']
const chrome = spawn(
  process.env.CHROME_PATH ?? defaultChrome(),
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--lang=ja-JP',
    '--accept-lang=ja-JP',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
    ...startArgs,
  ],
  { stdio: 'ignore' },
)

const problems = []
let ws
try {
  let target
  for (let i = 0; i < 50 && !target; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      target = targets.find((t) => t.type === 'page')
    } catch {
      // Chrome is still starting.
    }
    if (!target) await wait(200)
  }
  if (!target) throw new Error('Could not connect to Chrome. Set CHROME_PATH to a Chrome or Chromium executable.')

  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve) => ws.addEventListener('open', resolve))
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)))
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? `Failed: ${expression}`)
    return result.result.value
  }
  const step = async (expression, ms = 400) => {
    await evaluate(expression)
    await wait(ms)
  }
  const go = (route) => step(`location.hash = '#/${route}'; window.scrollTo(0, 0)`, 600)
  const closeDialog = () => step(`__shot.clickLabel('閉じる')`)
  const setViewport = (height, width = WIDTH) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })

  const save = (name, data) => {
    const file = join(OUT_DIR, `${name}.png`)
    writeFileSync(file, Buffer.from(data, 'base64'))
    process.stdout.write(`${name}.png  ${Math.round(statSync(file).size / 1024)} KB\n`)
  }
  /** The visible viewport, e.g. a page with an open dialog. */
  const captureViewport = async (name) => {
    // Scripted clicks count as keyboard use, so the dialog's focused close button would
    // show a focus ring that a mouse user never sees.
    await evaluate('document.activeElement?.blur()')
    await wait(300)
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    save(name, data)
  }
  /** The top of the page down to the bottom of an element, with the sidebar. */
  const captureTop = async (name, element) => {
    await evaluate('window.scrollTo(0, 0)')
    const rect = await evaluate(`__shot.rect(${element})`)
    await setViewport(Math.ceil(rect.y + rect.height + 28))
    await wait(500)
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    save(name, data)
    await setViewport(HEIGHT)
    await wait(300)
  }
  /** One element with a small margin. A wider viewport keeps a wide table from scrolling. */
  const captureElement = async (name, element, { margin = 16, width = WIDTH } = {}) => {
    if (width !== WIDTH) await setViewport(HEIGHT, width)
    await wait(300)
    const r = await evaluate(`__shot.rect(${element})`)
    const clip = { x: Math.max(0, r.x - margin), y: Math.max(0, r.y - margin), width: r.width + margin * 2, height: r.height + margin * 2, scale: 1 }
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true })
    save(name, data)
    if (width !== WIDTH) {
      await setViewport(HEIGHT)
      await wait(300)
    }
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await setViewport(HEIGHT)
  await send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: 'light' },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ],
  })
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' })
  await send('Emulation.setLocaleOverride', { locale: 'ja-JP' })
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_SETUP })
  await send('Page.navigate', { url: baseUrl })
  await wait(1200)

  // Getting started
  await captureViewport('welcome')
  await step(`__shot.click('デモデータで試す')`, 800)
  await go('dashboard')
  await captureTop('dashboard', `__shot.panel('保有現金の推移')`)

  // Accounts and balances
  await go('accounts')
  await captureViewport('accounts')
  await step(`__shot.click('口座を追加')`)
  await captureViewport('account-form')
  await closeDialog()
  await step(`__shot.click('残高を一括更新')`)
  await captureViewport('balance-update')
  await closeDialog()

  // Payments
  await go('payments')
  await captureElement('funding-alerts', `__shot.panel('資金準備アラート')`)
  await captureElement('payments-calendar', `document.querySelector('.calendar-panel')`)
  await step(`__shot.tab('一覧')`)
  await step(`[...document.querySelectorAll('.row-link')].find((b) => b.textContent.includes('メインカード')).click()`)
  await captureViewport('payment-item')
  await closeDialog()
  await step(`__shot.tab('カード・請求')`)
  await step(`__shot.click('カードを追加')`)
  await captureViewport('card-form')
  await closeDialog()
  await step(`__shot.click('請求を追加')`)
  await captureViewport('bill-form')
  await closeDialog()
  await step(`__shot.tab('定期の予定')`)
  await step(`__shot.clickLabel('給与 (手取り) を編集')`)
  await captureViewport('recurring-income')
  await closeDialog()
  await step(`__shot.clickLabel('返済口座へ補充 を編集')`)
  await captureViewport('recurring-transfer')
  await closeDialog()

  // Planning
  await go('planning')
  await captureTop('planning', `__shot.panel('保有現金の実績と予測')`)
  await captureElement('planning-monthly', `__shot.panel('月ごとの見通し')`, { width: 1440 })
  await captureElement('debts-goals', `__shot.panel('負債').parentElement`)

  // Settings
  await go('settings')
  await captureElement('settings-file', `__shot.panel('データファイル')`)
  await captureElement('settings-general', `__shot.panel('基本設定')`)
  await captureElement('settings-rates', `__shot.panel('為替レート')`)

  if (problems.length > 0) throw new Error(`The page reported errors:\n${problems.join('\n')}`)
} finally {
  ws?.close()
  const exited = new Promise((resolve) => chrome.once('exit', resolve))
  chrome.kill()
  await Promise.race([exited, wait(3000)])
  await server.close()
  // Chrome may still be flushing its temporary profile; never let cleanup hide the real error.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    process.stderr.write(`Could not remove the temporary Chrome profile: ${profile}\n`)
  }
}
