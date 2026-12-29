import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync,
  rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { randomStream } from '../kernel.mjs'
import { parseDefinitions, validateDefinitions } from './definitions.mjs'
import { planJourney } from './journey.mjs'
import { runJourney } from './journey-run.mjs'
import { saveJourney } from './report.mjs'
import { mediaFile } from './report-fields.mjs'
import { festivalDriver } from '../examples/festival.mjs'

export function local(file, directory = false) {
  const stat = lstatSync(file)
  if ((directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) || realpathSync.native(file) !== file)
    throw Error('Use a regular local file and directory without links.')
  return stat
}

export function prepare(folder) {
  try {
    local(folder, true)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    prepare(dirname(folder))
    mkdirSync(folder, { mode: 0o700 })
  }
}

function read(file) {
  if (local(file).size > 1_000_000) throw Error('Project files must be under 1 MB.')
  return readFileSync(file, 'utf8')
}

function captureFiles(stage, steps) {
  local(stage, true)
  const files = new Set()
  for (const step of steps) {
    if (!step.evidence) continue
    step.evidence = step.evidence.filter((item, index) => {
      const file = item?.file
      if (files.has(file)) return true
      try {
        if (!mediaFile(file)) throw Error()
        local(join(stage, file))
        files.add(file)
        return true
      } catch {
        step.captureError = true
        step.captureNote ??= 'Capture unavailable'
        if (!index && step.location?.status === 'captured') step.location.status = 'unavailable'
        return false
      }
    })
  }
  return files
}

function allowed(data, keys) {
  if (!data || Object.getPrototypeOf(data) !== Object.prototype || Object.keys(data).some(k => !keys.includes(k)))
    throw Error('Unexpected editor fields.')
}

function generate({ personas }, { source, seed, count }) {
  if (!Object.hasOwn(personas, source) || !Number.isInteger(count) || count < 1 || count > 100)
    throw Error('Choose a persona and generate 1 to 100 variations.')
  if (!Number.isInteger(seed) || seed < 1 || seed > 4294967295) throw Error('Choose a positive 32-bit seed.')
  const created = {}
  for (let index = 1; count; index++) {
    const key = source + '-' + index
    if (Object.hasOwn(personas, key)) continue
    const random = randomStream(seed, key)
    const copy = structuredClone(personas[source])
    for (const habit of copy.habits) {
      habit.time = new Date(Math.floor(random() * 1440) * 60000).toISOString().slice(11, 16)
      habit.chance = Math.ceil(random() * 100) / 100
    }
    if (copy.interests.length) copy.interests = [copy.interests[Math.floor(random() * copy.interests.length)]]
    created[key] = copy
    count--
  }
  return created
}

export function journeyStudio({ definitions, capabilities, folder, plan: planner = planJourney, createDriver }) {
  if (!definitions || !capabilities) throw Error('Supply --definitions and --capabilities together.')
  const file = resolve(definitions)
  const declaration = resolve(capabilities)
  const reports = resolve(folder)
  const ids = new Set()
  let running = false
  let preview

  const hash = (text, rules) => createHash('sha256').update(text).update('\0').update(rules).digest('hex')
  function source(revision) {
    const text = read(file)
    const rules = read(declaration)
    const current = hash(text, rules)
    if (revision !== undefined && revision !== current)
      throw Object.assign(Error('Project files changed on disk. Reopen before saving or running.'), { status: 409 })
    return { text, rules, current }
  }

  function snapshot(revision) {
    const { text, rules, current } = source(revision)
    const capabilities = JSON.parse(rules)
    const definitions = parseDefinitions(text, capabilities)
    const driver = createDriver ? 'project' : capabilities.project === 'lantern' ? 'fixture' : null
    return { revision: current, capabilities, definitions, driver }
  }

  function save(definitions, revision) {
    const text = JSON.stringify(definitions, null, 2) + '\n'
    if (Buffer.byteLength(text) > 1_000_000) throw Error('Project files must be under 1 MB.')
    const temp = join(dirname(file), '.studio-' + randomUUID())
    writeFileSync(temp, text, { mode: 0o600, flag: 'wx' })
    try {
      const { rules } = source(revision)
      renameSync(temp, file)
      return { revision: hash(text, rules) }
    } catch (error) {
      unlinkSync(temp)
      throw error
    }
  }

  async function post(action, data) {
    allowed(data, ['revision', 'definitions', 'options', 'previewId'])
    const { revision, definitions, options } = data
    if (typeof revision !== 'string') throw Error('Open the project first.')
    const saved = snapshot(revision)
    if (action === 'generate') {
      allowed(options, ['source', 'count', 'seed'])
      validateDefinitions(definitions, saved.capabilities)
      return generate(definitions, options)
    }
    allowed(options, ['scenario', 'campaign', 'user', 'model', 'route', 'seed', 'days', 'startDate'])
    if (planner !== planJourney) validateDefinitions(definitions, saved.capabilities)
    const key = JSON.stringify([revision, definitions, options])
    if (action === 'preview') {
      const plan = planner(definitions, saved.capabilities, options)
      preview = { id: randomUUID(), key, plan }
      return { previewId: preview.id, plan }
    }
    if (running) throw Error('Wait for the current run to finish.')
    if (data.previewId !== undefined && (data.previewId !== preview?.id || key !== preview.key))
      throw Error('This preview has changed. Preview again before starting.')
    const plan = key === preview?.key ? preview.plan : planner(definitions, saved.capabilities, options)
    if (action === 'save') return save(definitions, revision)
    if (!saved.driver) throw Error('This project needs a local driver to run.')
    if (JSON.stringify(saved.definitions) !== JSON.stringify(definitions))
      throw Error('Save the definitions before running.')
    prepare(reports)
    const id = 'journey-' + randomUUID()
    const stage = createDriver ? mkdtempSync(join(reports, '.captures-')) : undefined
    running = true
    try {
      let run
      try {
        const inputs = structuredClone(plan)
        const driver = createDriver ? await createDriver(inputs, { folder: stage }) : festivalDriver()
        try {
          run = await runJourney(structuredClone(plan), driver)
        } finally {
          await driver.close?.()
        }
      } catch {
        throw Error('The local driver could not complete this run.')
      }
      local(reports, true)
      const files = stage && captureFiles(stage, run.steps)
      await saveJourney(stage ?? reports, id, plan, run)
      if (stage) {
        for (const file of files) {
          const target = join(stage, id, file)
          prepare(dirname(target))
          renameSync(join(stage, file), target)
        }
        renameSync(join(stage, id), join(reports, id))
      }
      ids.add(id)
      return { id, run }
    } finally {
      running = false
      if (stage) rmSync(stage, { recursive: true, force: true })
    }
  }

  function receipt(id, name) {
    if (!ids.has(id)) return
    const path = join(reports, id, name)
    local(path)
    return readFileSync(path)
  }

  return { open: snapshot, post, receipt }
}
