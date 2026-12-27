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
  const code = [
    asset('replay/art.js') + asset('web/people-avatars.js'),
    asset('web/people.js'),
    asset('web/people-scenes.js'),
    asset('web/people-details.js'),
    asset('web/people-controls.js'),
    '\ninit()'
  ].join('\n')
  const hash = createHash('sha256').update(code).digest('base64')
  const policy = `default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; img-src data:; media-src data:; script-src 'sha256-${hash}'; style-src 'unsafe-inline'`
  return asset('web/people.html')
    .replace('<!--policy-->', () => `<meta http-equiv="Content-Security-Policy" content="${policy}">`)
    .replace('<!--style-->', () => `<style>${asset('web/people.css')}\n${asset('web/people-scenes.css')}\n${asset('web/people-mobile.css')}</style>`)
    .replace('<!--content-->', () => `<script type="application/json" id="recording">${JSON.stringify(data).replaceAll('<','\\u003c')}</script><script>${code}</script>`)
}
