import { definition } from './projects.mjs'
import { mkdir, writeFile, rename, rm, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { renderReplay } from '../export-replay.mjs'
import { day } from '../kernel.mjs'
import { matches } from './goals.mjs'
import { study, scenarioFor } from './study.mjs'
import { printable } from './print.mjs'

export const files = [
  'plan.json',
  'run.json',
  'summary.json',
  'daily.csv',
  'events.csv',
  'people.csv',
  'replay.html',
  'summary.html',
  'driver.json',
  'checkpoints.json'
]
const text = (value) => JSON.stringify(value, null, 2) + '\n'
const counted = (rows) =>
  Object.fromEntries(
    Object.entries(Object.groupBy(rows, (r) => r.kind)).map(([key, list]) => [key, list.length])
  )

function metrics(rows) {
  const visits = rows.filter((r) => r.kind === 'visit')
  const watching = rows.filter((r) => matches(r, 'viewing'))
  return {
    active: new Set(visits.map((r) => r.player)).size,
    events: rows.length,
    viewing: watching.length,
    seconds: watching.reduce((n, r) => n + r.seconds, 0),
    handoffs: rows.filter((r) => matches(r, 'handoff')).length,
    stale: rows.filter((r) => matches(r, 'stale')).length,
    ...counted(rows)
  }
}

function library(rows) {
  const count = counted(rows)
  return {
    saved: (count.save ?? 0) - (count.unsave ?? 0),
    liked: (count.like ?? 0) - (count.unlike ?? 0),
    followed: (count.follow ?? 0) - (count.unfollow ?? 0)
  }
}

export function summarize(result) {
  const { meta, players, events, checks, totals, checkpoints } = result
  const { startDate, days, title, app, seed, project, scope, model, auth, turnDays, omitted } = meta
  const byDay = Object.groupBy(events, (r) => r.day)
  const byPerson = Object.groupBy(events, (r) => r.player)
  const dateOf = (i) => new Date(Date.parse(startDate) + i * day).toISOString().slice(0, 10)
  const daily = Array.from({ length: days }, (_, i) => ({
    day: i + 1,
    date: dateOf(i),
    ...metrics(byDay[i + 1] || [])
  }))
  const people = players.map((p) => {
    const rows = byPerson[p.id] || []
    const { active, ...rest } = metrics(rows)
    return {
      id: p.id,
      name: p.name,
      role: p.role,
      persona: p.persona,
      days: new Set(rows.map((r) => r.day)).size,
      devices: new Set(rows.map((r) => r.device)).size,
      ...rest,
      ...(definition(project).ui.kind === 'media' ? library(rows) : {})
    }
  })
  const visits = events.filter((e) => e.kind === 'visit')
  const active = new Set(visits.map((e) => e.player))
  return {
    title,
    project,
    kind: definition(project).ui.kind,
    app,
    startDate,
    endDate: dateOf(days - 1),
    days,
    turnDays,
    seed,
    model,
    auth,
    scope,
    mode: 'simulation',
    players: players.length,
    active: active.size,
    returning: people.filter((p) => p.role === 'viewer' && p.days > 1).length,
    multiDevice: people.filter((p) => p.role === 'viewer' && p.devices > 1).length,
    events: events.length,
    totals,
    counts: counted(events),
    checks,
    checkpoints,
    omitted,
    stale: events.filter((e) => matches(e, 'stale')).length,
    daily,
    people
  }
}

function cell(value) {
  let str = String(value ?? '')
  if (typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(str)) str = "'" + str
  return '"' + str.replaceAll('"', '""') + '"'
}

export function csv(rows, fields = zeros(rows)) {
  const keys = Object.keys(fields)
  return (
    [
      keys.map(cell).join(','),
      ...rows.map((row) => keys.map((key) => cell(row[key] ?? fields[key])).join(','))
    ].join('\r\n') + '\r\n'
  )
}
function zeros(rows) {
  const keys = new Set(rows.flatMap((row) => Object.keys(row)))
  return Object.fromEntries(Array.from(keys, (x) => [x, 0]))
}
const fields = Object.fromEntries(
  'day turn at player device kind summary reason content network choice from to seconds previousDevice version accepted occurredAt key value scripted'
    .split(' ')
    .map((k) => [k, ''])
)

export async function saveRun(folder, id, plan, { evidence } = {}) {
  validateId(id)
  const before = performance.now()
  const result = study(plan)
  const elapsed = Math.round((performance.now() - before) * 10) / 10
  const summary = summarize(result)
  summary.elapsedMs = elapsed
  summary.created = new Date().toISOString()
  const contents = [
    text(plan),
    JSON.stringify(result),
    text(summary),
    csv(summary.daily),
    csv(result.events, fields),
    csv(summary.people),
    await renderReplay(result, evidence),
    printable(summary, result),
    JSON.stringify(scenarioFor(result)),
    text(result.checkpoints)
  ]
  await writeFiles(folder, id, files, contents)
  return summary
}

function validateId(id) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,71}$/.test(id))
    throw Error('Use a short run ID with lowercase letters, numbers or dashes')
}

export async function saveJourney(folder, id, plan, run) {
  validateId(id)
  await writeFiles(folder, id, ['plan.json', 'run.json'], [text(plan), text(run)])
}

async function writeFiles(folder, id, names, contents) {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const pending = await mkdtemp(join(folder, '.preparing-'))
  try {
    await Promise.all(names.map((file, i) => writeFile(join(pending, file), contents[i], { mode: 0o600 })))
    await rename(pending, join(folder, id))
  } catch (error) {
    await rm(pending, { force: true, recursive: true })
    if (['EEXIST', 'ENOTEMPTY'].includes(error.code))
      throw Error('That run already exists. Choose another name.')
    throw error
  }
}
