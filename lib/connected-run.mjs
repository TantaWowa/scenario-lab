import { randomUUID } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { local } from './journey-studio.mjs'
import { projects } from './templates.mjs'
import { interruptReport } from './people-replay.mjs'

export function connectedRun(folder, adapter) {
  if (!adapter) return { status: () => null }
  const { project, name, run } = adapter
  const legacy = Object.hasOwn(projects, project) && typeof run === 'function'
  const connected = adapter.controls && ['plan', 'preview', 'launch'].every(key => typeof adapter[key] === 'function')
  if (!project || !name || (adapter.controls ? !connected : !legacy))
    throw Error('Invalid local adapter')
  let job, controller, draft, hold
  const active = () => job?.state === 'running' || job?.state === 'stopping'
  function control(action, settings) {
    if (action === 'resume' || action === 'transfer') {
      const manual = job?.manual
      if (!hold || job.state !== 'running' || job.id !== settings.id || manual.visitId !== settings.visitId || Date.now() >= manual.until)
        throw Error('This breakpoint is no longer active')
      if (action === 'transfer') {
        const { operator } = settings
        if (!['human', 'agent'].includes(operator)) throw Error('Choose a human or agent')
        if (operator !== manual.operator) {
          const transfers = [...(manual.transfers ?? []), { operator, at: new Date().toISOString() }]
          hold.transfer?.(transfers)
          job.manual = { ...manual, operator, transfers }
        }
        return status()
      }
      hold.resume()
      hold = undefined
      delete job.manual
      return status()
    }
    if (action === 'stop') {
      if (settings.id && job?.id !== settings.id) throw Error('The active run has changed')
      if (controller) {
        job.state = 'stopping'
        hold = undefined
        delete job.manual
        controller.abort()
      }
      return status()
    }
    if (action === 'start' && active()) throw Error('An app run is already running')
    if (action === 'save') return adapter.save(settings)
    if (action === 'preview' && settings.recording) {
      const id = settings.recording
      if (!adapter.replay || typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,71}$/.test(id))
        throw Error('Choose a saved run in Reports')
      const dir = resolve(folder, id)
      local(dir, true)
      const read = file => {
        const path = join(dir, file)
        local(path)
        return JSON.parse(readFileSync(path, 'utf8'))
      }
      const data = read('activity.json')
      let manual = settings.manual === false ? false : undefined
      if (settings.manual) {
        const visit = data.visits.find(v => String(v.visitId) === String(settings.manual.id))
        if (!visit) throw Error('Choose a visit from this report')
        const { visitId, actor, device, at } = visit
        const { phase, operator } = settings.manual
        manual = { id: visitId, actor, device, at, phase, operator }
      }
      const saved = adapter.replay(read('plan.json'), data, manual)
      draft = { id: randomUUID(), plans: [saved], settings: { scenario: 'replay', seed: data.run.seed, runs: 1 } }
    } else if (action === 'preview' && !settings.previewId) {
      if (!Number.isInteger(settings.runs) || settings.runs < 1 || settings.runs > 31)
        throw Error('Choose 1–31 runs')
      const plans = Array.from({ length: settings.runs }, (_, index) =>
        adapter.plan({ ...settings, seed: settings.seed + index }))
      draft = { id: randomUUID(), plans, settings }
    }
    if (!draft || (settings.previewId && draft.id !== settings.previewId))
      throw Error('This preview has changed. Preview again before starting.')
    if (action === 'preview') {
      const plan = draft.plans[settings.index ?? 0]
      if (!plan) throw Error('Choose a preview in this batch')
      return { ...adapter.preview(plan, draft.settings), previewId: draft.id }
    }
    if (settings.previewId !== draft.id) throw Error('Preview the plan before starting')
    const { plans, settings: options } = draft
    draft = undefined
    controller = new AbortController()
    const { signal } = controller
    job = { state: 'running', scenario: options.scenario, runs: plans.length, index: 1, seed: options.seed }
    async function launch() {
      for (const [i, plan] of plans.entries()) {
        if (signal.aborted) break
        job.index = i + 1
        job.seed = options.seed + i
        job.id = undefined
        await adapter.launch(plan, options, signal, id => { job.id = id }, (manual, resume, transfer) => {
          if (signal.aborted) return
          job.manual = manual
          hold = manual && { resume, transfer }
        })
      }
    }
    launch().then(() => { job.state = signal.aborted ? 'stopped' : 'finished' })
      .catch(async () => {
        const saved = await interruptReport(folder, job.id).catch(() => null)
        job.error = saved
          ? 'Run interrupted · saved ' + saved.attempted + ' of ' + saved.planned + ' visits'
          : 'Runner exited unexpectedly. Check the local runner log.'
        job.state = 'failed'
      })
      .finally(() => { controller = hold = undefined; delete job.manual })
    return status()
  }
  const status = () => ({ project, name, job })
  async function start(id) {
    if (active()) throw Error('An app run is already running')
    const dir = resolve(await realpath(folder), id)
    if ((await realpath(dir)) !== dir) throw Error('Expected a local report directory')
    const summary = async () => JSON.parse(await readFile(join(dir, 'summary.json'), 'utf8'))
    const s = await summary()
    if (s.project !== project || s.mode !== 'simulation') throw Error('Choose a compatible simulation')
    if (s.observed) throw Error('Use the saved plan to create a fresh run')
    if (active()) throw Error('An app run is already running')
    const current = { id, state: 'running', days: s.days, day: 0 }
    job = current
    const progress = (day) => {
      if (Number.isInteger(day) && day > current.day && day <= s.days) current.day = day
    }
    Promise.resolve()
      .then(() => run(id, progress))
      .then(() => { current.state = 'finished' })
      .catch(() => {
        current.state = 'failed'
      })
    return status()
  }
  return { status, start: legacy ? start : undefined, control }
}
