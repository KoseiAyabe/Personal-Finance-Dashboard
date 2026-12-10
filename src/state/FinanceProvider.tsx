import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFeedback } from '../components/ui/feedbackContext'
import type { CurrencyCode } from '../domain/currency'
import { localISODate } from '../domain/dates'
import { createDemoData } from '../domain/demo'
import { createEmptyData } from '../domain/factory'
import { DomainError } from '../domain/mutations'
import type { FinanceData } from '../domain/schema'
import {
  downloadText,
  pickFileToOpen,
  pickSaveHandle,
  SaveError,
  supportsFileSystemAccess,
  writeTextToHandle,
  type FileHandleLike,
} from '../services/fileAdapter'
import { parseFinanceJson, serializeFinanceData, validateFinanceData } from '../services/serialization'
import { FinanceContext, type DocSource, type DocState, type FinanceContextValue } from './financeContext'

const INITIAL: DocState = {
  data: null,
  source: null,
  revision: 0,
  savedRevision: 0,
  exportedRevision: null,
  lastSavedAt: null,
  lastExportedAt: null,
  saving: false,
  saveError: null,
}

function suggestedFileName(source: DocSource | null): string {
  if (source?.kind === 'file' || source?.kind === 'copy') return source.name
  return 'finance.json'
}

export function FinanceProvider({ children }: { children: ReactNode }) {
  const { toast, confirm } = useFeedback()
  const [state, setState] = useState<DocState>(INITIAL)
  const stateRef = useRef(state)
  // writeTo needs saveAs for its "save elsewhere" action, but saveAs is built from writeTo.
  const saveAsRef = useRef<() => Promise<boolean>>(async () => false)
  const fsaSupported = useMemo(() => supportsFileSystemAccess(), [])

  const commit = useCallback((updater: (s: DocState) => DocState) => {
    stateRef.current = updater(stateRef.current)
    setState(stateRef.current)
  }, [])

  const dirty = state.data !== null && state.revision !== state.savedRevision
  const unprotected = dirty && state.revision !== state.exportedRevision

  useEffect(() => {
    if (!unprotected) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [unprotected])

  const update = useCallback(
    (mutator: (data: FinanceData) => FinanceData) => {
      const current = stateRef.current.data
      if (!current) return false
      try {
        const next = mutator(current)
        if (next === current) return true
        commit((s) => ({ ...s, data: next, revision: s.revision + 1 }))
        return true
      } catch (error) {
        if (error instanceof DomainError) {
          toast({ tone: 'error', title: '変更できませんでした', message: error.message })
          return false
        }
        throw error
      }
    },
    [commit, toast],
  )

  const confirmDiscard = useCallback(async () => {
    const s = stateRef.current
    if (!s.data || s.revision === s.savedRevision) return true
    return confirm({
      title: '保存していない変更があります',
      message: '変更を破棄して続けますか？ この操作は元に戻せません。',
      confirmLabel: '破棄して続ける',
      tone: 'danger',
    })
  }, [confirm])

  const load = useCallback(
    (data: FinanceData, source: DocSource, dirtyFromStart = false) => {
      commit(() => ({ ...INITIAL, data, source, revision: dirtyFromStart ? 1 : 0, savedRevision: 0 }))
    },
    [commit],
  )

  const writeTo = useCallback(
    async (handle: FileHandleLike): Promise<boolean> => {
      const s = stateRef.current
      if (!s.data || s.saving) return false
      const validation = validateFinanceData(s.data)
      if (!validation.ok) {
        commit((prev) => ({ ...prev, saveError: validation.error.message }))
        await confirm({ title: '保存できません', message: validation.error.message, details: validation.error.details, alert: true })
        return false
      }
      const revisionAtStart = s.revision
      commit((prev) => ({ ...prev, saving: true, saveError: null }))
      try {
        await writeTextToHandle(handle, serializeFinanceData(validation.data))
        commit((prev) => ({
          ...prev,
          saving: false,
          savedRevision: revisionAtStart,
          lastSavedAt: new Date(),
          source: { kind: 'file', name: handle.name, handle },
        }))
        toast({ tone: 'success', title: '保存しました', message: handle.name })
        return true
      } catch (error) {
        const message = error instanceof SaveError ? error.message : '保存中に予期しないエラーが発生しました。'
        const permissionLost = error instanceof SaveError && error.code === 'permissionDenied'
        commit((prev) => ({ ...prev, saving: false, saveError: message }))
        toast({
          tone: 'error',
          title: '保存に失敗しました',
          message: `${message} 変更は保持されています。`,
          action: permissionLost ? { label: '別の場所に保存', onClick: () => void saveAsRef.current() } : undefined,
        })
        return false
      }
    },
    [commit, confirm, toast],
  )

  const exportCopy = useCallback(() => {
    const s = stateRef.current
    if (!s.data) return
    downloadText(serializeFinanceData(s.data), suggestedFileName(s.source))
    commit((prev) => ({ ...prev, exportedRevision: prev.revision, lastExportedAt: new Date() }))
    toast({
      tone: 'info',
      title: 'コピーをダウンロードしました',
      message: '元のファイルは上書きされていません。必要に応じて手動で置き換えてください。',
    })
  }, [commit, toast])

  const saveAs = useCallback(async () => {
    if (!fsaSupported) {
      exportCopy()
      return false
    }
    try {
      const handle = await pickSaveHandle(suggestedFileName(stateRef.current.source))
      if (!handle) return false
      return await writeTo(handle)
    } catch {
      toast({ tone: 'error', title: '保存先を選択できませんでした' })
      return false
    }
  }, [exportCopy, fsaSupported, toast, writeTo])

  useEffect(() => {
    saveAsRef.current = saveAs
  }, [saveAs])

  const save = useCallback(async () => {
    const s = stateRef.current
    if (!s.data) return false
    if (s.source?.kind === 'file') return writeTo(s.source.handle)
    return saveAs()
  }, [saveAs, writeTo])

  const exportBackup = useCallback(() => {
    const s = stateRef.current
    if (!s.data) return
    const today = localISODate(new Date())
    downloadText(serializeFinanceData(s.data), `finance-backup-${today}.json`)
    toast({ tone: 'info', title: 'バックアップをダウンロードしました', message: `finance-backup-${today}.json` })
  }, [toast])

  const openFile = useCallback(async () => {
    if (!(await confirmDiscard())) return
    let opened
    try {
      opened = await pickFileToOpen()
    } catch {
      toast({ tone: 'error', title: 'ファイルを開けませんでした', message: '読み取りの許可を確認してください。' })
      return
    }
    if (!opened) return
    const result = parseFinanceJson(opened.text)
    if (!result.ok) {
      await confirm({
        title: `「${opened.name}」を開けませんでした`,
        message: result.error.message,
        details: result.error.details,
        alert: true,
      })
      return
    }
    load(result.data, opened.handle ? { kind: 'file', name: opened.name, handle: opened.handle } : { kind: 'copy', name: opened.name })
    toast({ tone: 'success', title: 'ファイルを開きました', message: opened.name })
  }, [confirm, confirmDiscard, load, toast])

  const openDemo = useCallback(async () => {
    if (!(await confirmDiscard())) return
    load(createDemoData(localISODate(new Date())), { kind: 'demo' })
  }, [confirmDiscard, load])

  const createNew = useCallback(
    async (baseCurrency: CurrencyCode, locale: string) => {
      if (!(await confirmDiscard())) return
      load(createEmptyData({ baseCurrency, locale, today: localISODate(new Date()) }), { kind: 'new' }, true)
    },
    [confirmDiscard, load],
  )

  const closeDocument = useCallback(async () => {
    if (!(await confirmDiscard())) return
    commit(() => INITIAL)
  }, [commit, confirmDiscard])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!stateRef.current.data) return
        if (event.shiftKey) void saveAs()
        else void save()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [save, saveAs])

  const value = useMemo<FinanceContextValue>(
    () => ({
      ...state,
      dirty,
      fsaSupported,
      update,
      save,
      saveAs,
      exportCopy,
      exportBackup,
      openFile,
      openDemo,
      createNew,
      closeDocument,
    }),
    [state, dirty, fsaSupported, update, save, saveAs, exportCopy, exportBackup, openFile, openDemo, createNew, closeDocument],
  )

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>
}

