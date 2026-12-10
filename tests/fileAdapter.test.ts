import { describe, expect, it } from 'vitest'
import { SaveError, writeTextToHandle, type FileHandleLike, type WritableLike } from '../src/services/fileAdapter'

interface MockOptions {
  permission?: PermissionState
  requestResult?: PermissionState
  failOn?: 'createWritable' | 'write' | 'close'
  createError?: DOMException
}

function mockHandle(options: MockOptions = {}) {
  const log: string[] = []
  let content = 'original'
  const handle: FileHandleLike = {
    name: 'finance.json',
    getFile: async () => ({ name: 'finance.json', text: async () => content }),
    queryPermission: async () => options.permission ?? 'granted',
    requestPermission: async () => {
      log.push('requestPermission')
      return options.requestResult ?? 'granted'
    },
    createWritable: async () => {
      log.push('createWritable')
      if (options.createError) throw options.createError
      if (options.failOn === 'createWritable') throw new Error('disk error')
      let pending = ''
      const writable: WritableLike = {
        write: async (data) => {
          log.push('write')
          await Promise.resolve()
          if (options.failOn === 'write') throw new Error('quota exceeded')
          pending = data
        },
        close: async () => {
          log.push('close')
          await Promise.resolve()
          if (options.failOn === 'close') throw new Error('close failed')
          content = pending
        },
        abort: async () => {
          log.push('abort')
        },
      }
      return writable
    },
  }
  return { handle, log, content: () => content }
}

describe('writeTextToHandle', () => {
  it('resolves only after write and close have completed', async () => {
    const mock = mockHandle()
    await writeTextToHandle(mock.handle, 'new content')
    expect(mock.log).toEqual(['createWritable', 'write', 'close'])
    expect(mock.content()).toBe('new content')
  })

  it('requests permission when not yet granted', async () => {
    const mock = mockHandle({ permission: 'prompt' })
    await writeTextToHandle(mock.handle, 'x')
    expect(mock.log[0]).toBe('requestPermission')
  })

  it('fails with permissionDenied when the user denies permission, without writing', async () => {
    const mock = mockHandle({ permission: 'prompt', requestResult: 'denied' })
    await expect(writeTextToHandle(mock.handle, 'x')).rejects.toMatchObject({ code: 'permissionDenied' })
    expect(mock.log).not.toContain('createWritable')
    expect(mock.content()).toBe('original')
  })

  it('maps NotAllowedError from createWritable to permissionDenied', async () => {
    const mock = mockHandle({ createError: new DOMException('no', 'NotAllowedError') })
    await expect(writeTextToHandle(mock.handle, 'x')).rejects.toMatchObject({ code: 'permissionDenied' })
  })

  it.each(['createWritable', 'write', 'close'] as const)('reports writeFailed when %s fails and keeps the original file', async (failOn) => {
    const mock = mockHandle({ failOn })
    const error = await writeTextToHandle(mock.handle, 'new').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SaveError)
    expect((error as SaveError).code).toBe('writeFailed')
    expect(mock.content()).toBe('original')
    if (failOn !== 'createWritable') expect(mock.log).toContain('abort')
  })
})
