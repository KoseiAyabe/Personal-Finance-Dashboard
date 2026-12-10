/**
 * File persistence adapters.
 * - Preferred: File System Access API (desktop Chrome/Edge on localhost) — open a file and
 *   overwrite it in place after explicit Save.
 * - Fallback: <input type="file"> for opening and a Blob download for exporting a COPY.
 *   The fallback can never overwrite the original file.
 */

export interface WritableLike {
  write(data: string): Promise<void>
  close(): Promise<void>
  abort?(reason?: unknown): Promise<void>
}

export interface FileHandleLike {
  readonly name: string
  getFile(): Promise<{ name: string; text(): Promise<string> }>
  createWritable(): Promise<WritableLike>
  queryPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}

interface PickerType {
  description: string
  accept: Record<string, string[]>
}

interface FilePickerWindow {
  showOpenFilePicker?: (options: { types?: PickerType[]; multiple?: boolean; excludeAcceptAllOption?: boolean }) => Promise<FileHandleLike[]>
  showSaveFilePicker?: (options: { suggestedName?: string; types?: PickerType[] }) => Promise<FileHandleLike>
}

export type SaveErrorCode = 'permissionDenied' | 'writeFailed'

export class SaveError extends Error {
  readonly code: SaveErrorCode

  constructor(code: SaveErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'SaveError'
    this.code = code
  }
}

const JSON_TYPES: PickerType[] = [{ description: 'Finance data (JSON)', accept: { 'application/json': ['.json'] } }]

function pickerWindow(): FilePickerWindow | null {
  return typeof window === 'undefined' ? null : (window as unknown as FilePickerWindow)
}

export function supportsFileSystemAccess(): boolean {
  const w = pickerWindow()
  return Boolean(w && typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function')
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

function isNotAllowed(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
}

/** Query, and if needed request (must run inside a user gesture), readwrite permission. */
export async function ensureWritePermission(handle: FileHandleLike): Promise<void> {
  if (!handle.queryPermission) return
  const descriptor = { mode: 'readwrite' as const }
  if ((await handle.queryPermission(descriptor)) === 'granted') return
  const requested = handle.requestPermission ? await handle.requestPermission(descriptor) : 'denied'
  if (requested !== 'granted') {
    throw new SaveError('permissionDenied', 'ファイルへの書き込みが許可されませんでした。')
  }
}

/**
 * Overwrite the file. Resolves only after createWritable, write AND close have all completed,
 * so callers never report success before the data is actually committed.
 */
export async function writeTextToHandle(handle: FileHandleLike, text: string): Promise<void> {
  await ensureWritePermission(handle)
  let writable: WritableLike
  try {
    writable = await handle.createWritable()
  } catch (error) {
    if (isNotAllowed(error)) throw new SaveError('permissionDenied', 'ファイルへの書き込みが許可されませんでした。', { cause: error })
    throw new SaveError('writeFailed', 'ファイルを書き込み用に開けませんでした。', { cause: error })
  }
  try {
    await writable.write(text)
    await writable.close()
  } catch (error) {
    try {
      await writable.abort?.(error)
    } catch {
      // ignore: the original error is what matters
    }
    throw new SaveError('writeFailed', 'ファイルの書き込み中にエラーが発生しました。', { cause: error })
  }
}

export interface OpenedFile {
  name: string
  text: string
  /** Present only with the File System Access API (allows in-place save). */
  handle: FileHandleLike | null
}

function openWithInput(): Promise<OpenedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) {
        resolve(null)
        return
      }
      file.text().then((text) => resolve({ name: file.name, text, handle: null }), reject)
    })
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })
}

/** Ask the user to choose a file. Resolves null if the picker is cancelled. */
export async function pickFileToOpen(): Promise<OpenedFile | null> {
  const w = pickerWindow()
  if (w?.showOpenFilePicker && supportsFileSystemAccess()) {
    try {
      const [handle] = await w.showOpenFilePicker({ types: JSON_TYPES, multiple: false })
      if (!handle) return null
      const file = await handle.getFile()
      return { name: file.name, text: await file.text(), handle }
    } catch (error) {
      if (isAbortError(error)) return null
      throw error
    }
  }
  return openWithInput()
}

/** Ask where to save a new file. Resolves null if cancelled. Requires File System Access API. */
export async function pickSaveHandle(suggestedName: string): Promise<FileHandleLike | null> {
  const w = pickerWindow()
  if (!w?.showSaveFilePicker) return null
  try {
    return await w.showSaveFilePicker({ suggestedName, types: JSON_TYPES })
  } catch (error) {
    if (isAbortError(error)) return null
    throw error
  }
}

/** Download a copy (does not and cannot overwrite any existing file). */
export function downloadText(text: string, filename: string, mimeType = 'application/json'): void {
  const blob = new Blob([text], { type: `${mimeType};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
