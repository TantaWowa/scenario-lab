import { readFile, realpath, stat } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { projects } from './templates.mjs'

export function verification(folder, adapter) {
  if (!adapter) return { status: () => null }
  const { project, name, run } = adapter
  if (!Object.hasOwn(projects, project) || typeof run !== 'function' || !name)
    throw Error('Invalid local adapter')
  let job
  const status = () => ({ project, name, job })
  async function start(id) {
    if (job?.state === 'running') throw Error('An app check is already running')
    const dir = resolve(await realpath(folder), id)
    if ((await realpath(dir)) !== dir) throw Error('Expected a local report directory')
    const summary = async () => JSON.parse(await readFile(join(dir, 'summary.json'), 'utf8'))
    const s = await summary()
    if (s.project !== project || s.mode !== 'simulation') throw Error('Choose a compatible simulation')
    if (s.observed) throw Error('Use the saved plan to create a fresh run')
    if (job?.state === 'running') throw Error('An app check is already running')
    const current = { id, state: 'running', days: s.days, day: 0 }
    job = current
    const progress = (day) => {
      if (Number.isInteger(day) && day > current.day && day <= s.days) current.day = day
    }
    Promise.resolve()
      .then(() => run(id, progress))
      .then(async (passed) => {
        const result = await summary()
        if (!result.observed || !(await stat(join(dir, 'observed.html'))).isFile())
          throw Error('Missing results')
        current.state = passed === true && result.observedState !== 'review' ? 'passed' : 'review'
      })
      .catch(() => {
        current.state = 'failed'
      })
    return status()
  }
  return { status, start }
}
