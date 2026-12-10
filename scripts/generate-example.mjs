// Regenerates examples/finance.example.json from the synthetic demo generator.
// Usage: node scripts/generate-example.mjs
import { writeFileSync } from 'node:fs'
import { createServer } from 'vite'

const FIXED_TODAY = '2026-01-15'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
try {
  const { createDemoData } = await server.ssrLoadModule('/src/domain/demo.ts')
  const { serializeFinanceData, validateFinanceData } = await server.ssrLoadModule('/src/services/serialization.ts')
  const data = createDemoData(FIXED_TODAY)
  const result = validateFinanceData(JSON.parse(JSON.stringify(data)))
  if (!result.ok) throw new Error(`${result.error.message}\n${result.error.details.join('\n')}`)
  writeFileSync(new URL('../examples/finance.example.json', import.meta.url), serializeFinanceData(result.data))
  process.stdout.write(`examples/finance.example.json written (today = ${FIXED_TODAY})\n`)
} finally {
  await server.close()
}
