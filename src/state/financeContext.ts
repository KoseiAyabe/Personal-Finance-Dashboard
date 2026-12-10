import { createContext, useContext } from 'react'
import type { CurrencyCode } from '../domain/currency'
import type { FinanceData } from '../domain/schema'
import type { FileHandleLike } from '../services/fileAdapter'

/**
 * Where the in-memory document came from:
 * - file: opened/saved through the File System Access API; Save overwrites it in place
 * - copy: opened with the fallback file input; it can only be exported as a copy
 * - new: created in this session, never saved yet
 * - demo: synthetic demo data; can never overwrite a user's file
 */
export type DocSource =
  | { kind: 'file'; name: string; handle: FileHandleLike }
  | { kind: 'copy'; name: string }
  | { kind: 'new' }
  | { kind: 'demo' }

export interface DocState {
  data: FinanceData | null
  source: DocSource | null
  revision: number
  savedRevision: number
  exportedRevision: number | null
  lastSavedAt: Date | null
  lastExportedAt: Date | null
  saving: boolean
  saveError: string | null
}

export interface FinanceContextValue extends DocState {
  dirty: boolean
  fsaSupported: boolean
  /** Apply a pure mutation. Returns false (and shows the reason) if the mutation was rejected. */
  update: (mutator: (data: FinanceData) => FinanceData) => boolean
  save: () => Promise<boolean>
  saveAs: () => Promise<boolean>
  exportCopy: () => void
  exportBackup: () => void
  openFile: () => Promise<void>
  openDemo: () => Promise<void>
  createNew: (baseCurrency: CurrencyCode, locale: string) => Promise<void>
  closeDocument: () => Promise<void>
}

export const FinanceContext = createContext<FinanceContextValue | null>(null)

export function useFinance(): FinanceContextValue {
  const value = useContext(FinanceContext)
  if (!value) throw new Error('useFinance must be used within FinanceProvider')
  return value
}

/** For pages rendered only when a document is open. */
export function useFinanceData(): FinanceData {
  const { data } = useFinance()
  if (!data) throw new Error('No finance document is open')
  return data
}
