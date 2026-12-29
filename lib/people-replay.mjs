import { writeFile, rename } from 'node:fs/promises'
import { readFileSync, lstatSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { reviewedMedia } from './report-studio.mjs'
import { journeyReport } from './journey-report.mjs'
import { local } from './journey-studio.mjs'

function read(file) {
  const target = resolve(file)
  local(target)
  return JSON.parse(readFileSync(target, 'utf8'))
}
const asset = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const asText = s => typeof s === 'string' ? s.slice(0, 180) : undefined

function cast(plan, visits, roles) {
  const members = new Map()
  const roster = new Map(plan.roster?.map(entry => [entry.actor, entry]))
  for (const v of visits) {
    let person = members.get(v.actor)
    if (!person) {
      const entry = roster.get(v.actor) ?? plan.actors?.[v.actor] ?? {}
      const extra = roles?.[v.actor] ?? {}
      person = {
        id: v.actor, name: asText(entry.displayName ?? entry.name ?? v.displayName ?? extra.name) ?? v.actor,
        role: v.role ?? entry.role ?? extra.role ?? 'viewer', persona: asText(entry.persona ?? extra.persona),
        goal: asText(entry.goal ?? extra.goal), interests: (entry.interests ?? extra.interests)?.map(asText),
        cadence: asText(entry.cadence), devices: [], route: entry.route ?? v.route
      }
      members.set(v.actor, person)
    }
    v.role ??= person.role
    if (!person.devices.includes(v.device)) person.devices.push(v.device)
  }
  return [...members.values()].sort((a, b) => (a.role === 'editor') - (b.role === 'editor') || a.id.localeCompare(b.id))
}

export function peopleReplay(file, settings, definition) {
  const config = typeof settings === 'string' ? read(settings) : settings
  const { fields, roles, ...labels } = config
  labels.title ??= 'Replay'
  labels.caption ??= labels.title
  labels.label ??= 'Recorded simulation'
  labels.actions ??= {}
  labels.groups ??= { viewer: 'Viewers', editor: 'Editors' }
  const path = resolve(file)
  const target = lstatSync(path).isDirectory() ? join(path, 'run.json') : path
  const plan = read(join(dirname(target), 'plan.json'))
  const layout = definition ? read(resolve(definition)) : {}
  const mapped = { ...layout, fields: { ...layout.fields, ...fields } }
  const { tables, summary } = journeyReport(plan, read(target), mapped, basename(target))
  const media = reviewedMedia(dirname(target), tables.evidence)
  const visits = tables.visits.rows.map(({ history, readings, issues, ...row }) => row)
  const people = cast(plan, visits, roles)
  if (!visits.length) throw Error('Choose a report with recorded visits')
  const ids = new Set(visits.map(row => row.visitId))
  for (const story of labels.stories ?? []) {
    if (typeof story?.title !== 'string' || !Array.isArray(story.steps) || !story.steps.length)
      throw Error('Each story needs a title and one or more steps')
    for (const step of story.steps) {
      if (!Array.isArray(step) || step.length !== 3 || step.some(text => typeof text !== 'string') || !ids.has(step[0]))
        throw Error('Expected [visit ID, heading, description] for a known visit in ' + story.title)
    }
  }
  if (labels.first && !ids.has(labels.first)) throw Error('Choose an existing first visit ID')
  const data = {
    labels, people, summary, visits, media,
    catalogue: plan.catalog?.map(({ id, title, topic, duration }) => ({ id, title: asText(title), topic: asText(topic), duration })),
    run: { workers: tables.run?.rows[0]?.workers, elapsed: tables.run?.rows[0]?.elapsed },
    log: tables.events?.rows.map(({ visitId, originVisitId, kind, seconds, at, receivedAt, late, stored }) =>
      ({ visitId, originVisitId, kind, seconds, at, receivedAt, late, stored })),
    responses: tables.responses?.rows
  }
  return peoplePage(data)
}

export function captureMedia(folder, visits, prefix = './') {
  const files = new Set(visits.flatMap(visit => (visit.evidence ?? []).map(a => a.file)))
  const media = {}
  for (const file of files) {
    if (typeof file !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_-]*\.(png|jpg|jpeg|webp|mp4|webm)$/.test(file)) continue
    try {
      if (local(join(folder, file)).size) media[file] = prefix + file
    } catch {}
  }
  return media
}

export function journeyActivity(plan, run = {}, { labels, people } = {}) {
  const steps = run.steps ?? []
  const actual = new Map(steps.filter(step => !step.parent).map(step => [step.visitId, step]))
  const roles = new Map(people?.map(person => [person.id, person.role]))
  function visit(event, step) {
    const { actor, visitId, device, action, at, day, captures, manual } = event
    const mode = step?.mode ?? event.mode
    return {
      actor, visitId, device, action, at, day, captures, manual, types: [action], role: roles.get(actor),
      parentVisitId: step?.parent ? steps[step.parent - 1].visitId : undefined,
      source: run.fixture ? 'fixture' : mode === 'server-only' ? 'server' : 'device',
      attempted: step?.attempted === true, elapsed: step?.elapsedMs, error: step?.error,
      observations: step?.facts, evidence: (step?.evidence ?? []).map(asset => ({ ...asset, file: basename(asset.file) }))
    }
  }
  const visits = plan.events.map(event => visit(event, actual.get(event.visitId)))
  const reactions = steps.filter(step => step.parent)
  if (reactions.length) {
    for (const step of reactions) visits.push(visit(step, step))
    visits.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }
  return {
    labels: { title: plan.name, caption: plan.name, label: 'Simulation', groups: {}, actions: {}, ...labels },
    people: people ?? cast(plan, visits), visits,
    summary: run.coverage ?? { planned: plan.events.length, attempted: 0, observed: 0 },
    run: { start: plan.startDate, seed: plan.seed, days: plan.days, elapsed: run.elapsedMs, running: false }
  }
}

export function livePublisher(folder, snapshot, { intervalMs = 0, onError } = {}) {
  async function publish(state) {
    try {
      await liveReport(folder, snapshot(state))
    } catch (error) {
      if (!onError) throw error
      onError(error)
    }
  }
  let pending
  function tick() {
    if (!pending) pending = publish({ running: true })
      .catch(error => console.warn('Could not publish live report', error.message))
      .finally(() => { pending = undefined })
  }
  const timer = intervalMs > 0 && setInterval(tick, intervalMs)
  if (timer) {
    timer.unref()
    tick()
  }
  return {
    publish,
    stop() {
      clearInterval(timer)
      return pending
    }
  }
}

const publishing = new Map()

export async function liveReport(folder, snapshot) {
  const run = { ...snapshot.run, id: basename(folder) }
  const data = { ...snapshot, run }
  const json = JSON.stringify(data)
  const file = resolve(folder, '..', 'live.json')
  async function publish() {
    if (publishing.get(file) !== update) return
    await writeFile(file + '.tmp', json)
    await rename(file + '.tmp', file)
  }
  const update = (publishing.get(file) ?? Promise.resolve()).then(publish, publish)
  publishing.set(file, update)
  try {
    await update
  } finally {
    if (publishing.get(file) === update) publishing.delete(file)
  }
  if (!run.running) {
    await writeFile(join(folder, 'activity.json'), json)
    const media = captureMedia(folder, data.visits)
    await writeFile(join(folder, 'report.html'), peoplePage({ ...data, media }))
  }
}

export async function interruptReport(folder, id) {
  if (!id || !/^[a-z0-9][a-z0-9-]{0,71}$/.test(id)) return
  const data = read(join(folder, 'live.json'))
  if (data.run.id !== id || !data.run.running) return
  const dir = resolve(folder, id)
  local(dir, true)
  data.run.running = false
  data.run.interrupted = true
  data.labels = { ...data.labels, label: 'Interrupted · last recorded activity' }
  await liveReport(dir, data)
  return data.summary
}

export function peoplePage(data, live = false) {
  const code = [
    asset('replay/art.js') + asset('web/people-avatars.js'),
    'function mount(data, signal, follow) {',
    asset('web/people.js'),
    asset('web/people-scenes.js'),
    asset('web/people-details.js'),
    asset('web/people-controls.js'),
    '\ninit()\nreturn () => {stop();if(!sheet.open)clearFrame()}\n}',
    "const initial = JSON.parse(document.getElementById('recording').textContent)",
    live ? ['controls', 'people-picker', 'connected-studio', 'people-live'].map(name => asset('web/' + name + '.js')).join('\n') : 'mount(initial)'
  ].join('\n')
  const hash = createHash('sha256').update(code).digest('base64')
  const sources = live || Object.values(data.media ?? {}).some(src => src?.startsWith('./')) ? "'self' data:" : 'data:'
  const policy = `default-src 'none'; base-uri 'none'; form-action 'none'; connect-src ${live ? "'self'" : "'none'"}; img-src ${sources}; media-src ${sources}; script-src 'sha256-${hash}'; style-src 'unsafe-inline'`
  return asset('web/people.html')
    .replace('<!--policy-->', () => `<meta http-equiv="Content-Security-Policy" content="${policy}">`)
    .replace('<!--style-->', () => `<style>${asset('web/people.css')}\n${asset('web/people-scenes.css')}\n${asset('web/people-mobile.css')}\n${asset('web/people-activity.css')}</style>`)
    .replace('<!--content-->', () => `<script type="application/json" id="recording">${JSON.stringify(data).replaceAll('<','\\u003c')}</script><script>${code}</script>`)
}
