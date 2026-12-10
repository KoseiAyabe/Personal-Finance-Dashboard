import { checkIntegrity } from '../domain/integrity'
import { financeDataSchema, SCHEMA_VERSION, type FinanceData } from '../domain/schema'

export type FinanceFileErrorCode = 'invalidJson' | 'notAnObject' | 'unsupportedVersion' | 'schema' | 'integrity'

export class FinanceFileError extends Error {
  readonly code: FinanceFileErrorCode
  readonly details: string[]

  constructor(code: FinanceFileErrorCode, message: string, details: string[] = []) {
    super(message)
    this.name = 'FinanceFileError'
    this.code = code
    this.details = details
  }
}

export type ValidationResult = { ok: true; data: FinanceData } | { ok: false; error: FinanceFileError }

const MAX_DETAILS = 12

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((acc, key) => {
    if (typeof key === 'number') return `${acc}[${key}]`
    return acc ? `${acc}.${String(key)}` : String(key)
  }, '')
}

/** Validate an already-parsed value: version, schema, then referential integrity. */
export function validateFinanceData(value: unknown): ValidationResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: new FinanceFileError('notAnObject', 'ファイルの形式が正しくありません (JSON オブジェクトではありません)。') }
  }
  const version = (value as { schemaVersion?: unknown }).schemaVersion
  if (version !== SCHEMA_VERSION) {
    const message =
      typeof version === 'number' && version > SCHEMA_VERSION
        ? `このファイルは新しいバージョン (schemaVersion ${version}) で作成されています。アプリを更新してから開いてください。`
        : `対応していない schemaVersion です (${String(version)})。このアプリは schemaVersion ${SCHEMA_VERSION} に対応しています。`
    return { ok: false, error: new FinanceFileError('unsupportedVersion', message) }
  }
  const parsed = financeDataSchema.safeParse(value)
  if (!parsed.success) {
    const details = parsed.error.issues.slice(0, MAX_DETAILS).map((issue) => `${formatPath(issue.path) || '(root)'}: ${issue.message}`)
    return {
      ok: false,
      error: new FinanceFileError('schema', 'ファイルの内容に不正な値があります。現在のデータはそのまま保持されています。', details),
    }
  }
  const issues = checkIntegrity(parsed.data)
  if (issues.length > 0) {
    return {
      ok: false,
      error: new FinanceFileError(
        'integrity',
        'データ間の参照に不整合があります。現在のデータはそのまま保持されています。',
        issues.slice(0, MAX_DETAILS).map((issue) => `${issue.path}: ${issue.message}`),
      ),
    }
  }
  return { ok: true, data: parsed.data }
}

export function parseFinanceJson(text: string): ValidationResult {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, error: new FinanceFileError('invalidJson', 'JSON として読み込めませんでした。ファイルが壊れていないか確認してください。') }
  }
  return validateFinanceData(value)
}

/** Stable, human-readable JSON (2-space indent, trailing newline). */
export function serializeFinanceData(data: FinanceData): string {
  return `${JSON.stringify(data, null, 2)}\n`
}
