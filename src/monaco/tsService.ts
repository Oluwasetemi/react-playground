import type ts from 'typescript'
import TsServiceWorker from './ts-service.worker.ts?worker'

// Thin async RPC client over ts-service.worker.ts so the TypeScript compiler
// never enters the main bundle or blocks the UI thread.

interface PendingCall {
  resolve: (value: any) => void
  reject: (reason?: unknown) => void
}

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, PendingCall>()
const mirroredContent = new Map<string, string>()

function rejectAllPending(err: Error): void {
  for (const call of pending.values()) call.reject(err)
  pending.clear()
}

function getWorker(): Worker {
  if (!worker) {
    worker = new TsServiceWorker()
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const { id, ok, result, error } = e.data
      const call = pending.get(id)
      if (!call) return
      pending.delete(id)
      if (ok) call.resolve(result)
      else call.reject(new Error(error || 'TS worker request failed'))
    }
    worker.onerror = (e) => {
      rejectAllPending(new Error(e.message || 'TS worker error'))
    }
    worker.onmessageerror = () => {
      rejectAllPending(new Error('TS worker message deserialization error'))
    }
  }
  return worker
}

function request<T>(payload: Record<string, unknown>): Promise<T> {
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ ...payload, id })
  })
}

export function updateTsFile(fileName: string, content: string): void {
  if (mirroredContent.get(fileName) === content) return
  mirroredContent.set(fileName, content)
  getWorker().postMessage({ type: 'updateFile', fileName, content })
}

export function removeTsFile(fileName: string): void {
  if (!mirroredContent.delete(fileName)) return
  getWorker().postMessage({ type: 'removeFile', fileName })
}

export function removeTsFiles(fileNames: Iterable<string>): void {
  const removed: string[] = []
  for (const name of fileNames) {
    if (mirroredContent.delete(name)) removed.push(name)
  }
  if (removed.length) {
    getWorker().postMessage({ type: 'removeFiles', fileNames: removed })
  }
}

export function setTsCompilerOptions(compilerOptions: Record<string, any>): void {
  getWorker().postMessage({ type: 'setCompilerOptions', compilerOptions })
}

export function resetTsService(): void {
  if (!worker) return
  worker.postMessage({ type: 'reset' })
}

export function ensureTsLibs(): Promise<void> {
  return request<void>({ type: 'ensureLibs' })
}

export function getCompletionsAtPosition(
  fileName: string,
  offset: number,
  prefs: ts.GetCompletionsAtPositionOptions,
): Promise<ts.CompletionInfo | undefined> {
  return request<ts.CompletionInfo | undefined>({
    type: 'getCompletions',
    fileName,
    offset,
    prefs,
  })
}

export function getCompletionEntryDetails(
  fileName: string,
  offset: number,
  entryName: string,
  source: string | undefined,
  data: unknown,
): Promise<ts.CompletionEntryDetails | undefined> {
  return request<ts.CompletionEntryDetails | undefined>({
    type: 'getCompletionDetails',
    fileName,
    offset,
    entryName,
    source,
    data,
  })
}

export function getDefinitionAndBoundSpan(
  fileName: string,
  offset: number,
): Promise<ts.DefinitionInfoAndBoundSpan | undefined> {
  return request<ts.DefinitionInfoAndBoundSpan | undefined>({
    type: 'getDefinition',
    fileName,
    offset,
  })
}
