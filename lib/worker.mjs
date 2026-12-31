import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'

export async function launchWorker(prepared, { directory, signal, spawn, progress, pause, error }) {
  signal?.throwIfAborted()
  const file = join(directory, 'preview-' + randomUUID() + '.json')
  const stop = file + '.stop'
  const write = (suffix, value = '') => writeFileSync(stop + suffix, value, { mode: 0o600 })
  const cancel = () => write('')
  function transfer(transfers) {
    write('.transfers.tmp', JSON.stringify(transfers))
    renameSync(stop + '.transfers.tmp', stop + '.transfers')
  }
  writeFileSync(file, JSON.stringify(prepared), { flag: 'wx', mode: 0o600 })
  try {
    signal?.addEventListener('abort', cancel, { once: true })
    const worker = spawn(file, stop)
    const closed = once(worker, 'close')
    let failure
    const lines = createInterface({ input: worker.stdout })
    lines.on('line', line => {
      if (failure) return
      try {
        if (line.startsWith('Report ')) progress?.(basename(line.slice(7)))
        if (signal?.aborted) return
        if (line.startsWith('Manual ')) pause?.(JSON.parse(line.slice(7)),
          () => write('.resume'), transfer)
        if (line === 'Released') pause?.(undefined)
      } catch (cause) {
        failure = cause
        cancel()
      }
    })
    const [code] = await closed
    if (failure) throw failure
    if (code !== 0) throw Error(error ?? 'Scenario worker could not finish')
  } finally {
    signal?.removeEventListener('abort', cancel)
    for (const path of [file, stop, stop + '.resume', stop + '.transfers', stop + '.transfers.tmp']) rmSync(path, { force: true })
  }
}
