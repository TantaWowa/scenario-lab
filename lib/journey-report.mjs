import { readFile, stat } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { join, dirname, basename } from 'node:path'
import { check, list, record, scalar, text } from './definitions.mjs'
import { collections, inputPaths, media, projection, typed } from './report-fields.mjs'
import { journeyReadings } from './report-readings.mjs'
import { reportLayout, visitChecks } from './report-views.mjs'
import { tick } from './time.mjs'

function identity(value) {
  if (!Number.isSafeInteger(value)) text(value, 'visit ID')
  return String(value)
}

function mediaTable(visits) {
  const fields = {
    ...typed('visitId actor item device session action at source kind file'),
    attempt: { type: 'integer' },
    start: { type: 'number', unit: 's' },
    end: { type: 'number', unit: 's' }
  }
  const rows = []
  for (const { visitId, actor, item, device, action, evidence } of visits) {
    for (const { file, start, end, attempt, session, at, source } of evidence) {
      const kind = /\.(mp4|webm)$/i.test(file) ? 'clip' : 'screenshot'
      rows.push({
        visitId,
        actor,
        item,
        device,
        session,
        action,
        at,
        source,
        kind,
        file,
        start,
        end,
        attempt
      })
    }
  }
  return { fields, rows }
}

function visitMap(plans, { get, keys }) {
  const visits = new Map()
  for (const [index, plan] of list(plans, 'planned visits').entries()) {
    const key = identity(get(plan, 'id'))
    check(!visits.has(key), 'plan', 'duplicate visit ID ' + key)
    const row = {
      visitId: key,
      planEvidence: 'plan.json#/' + keys.plan.join('/') + '/' + index,
      source: 'planned',
      status: 'missing',
      completed: false,
      attempted: false,
      attempts: 0,
      retries: 0,
      duplicates: 0,
      late: false,
      history: [],
      readings: [],
      checks: [],
      evidence: [],
      issues: []
    }
    for (const field of ['actor', 'action', 'device', 'session', 'item', 'at']) {
      const value = get(plan, field)
      if (value == null && ['session', 'item'].includes(field)) continue
      text(value, 'plan.' + field + ' at ' + key)
      row[field] = value
    }
    tick(row.at)
    if (['server-only', 'client+server'].includes(plan.mode)) row.plannedMode = plan.mode
    visits.set(key, { row, plan, attempts: new Map() })
  }
  return visits
}

function addSteps(visits, run, mapping, file, native) {
  const { get, keys, server } = mapping
  const steps = list(get(run, 'run'), 'recorded visits', true)
  for (const [i, step] of steps.entries()) {
    const key = identity(get(step, 'id'))
    if (native && step.parent != null) {
      const parent = steps[step.parent - 1]
      check(Number.isSafeInteger(step.parent) && step.parent > 0 && step.parent <= i && parent.id === step.parent,
        'run', 'unknown parent at ' + key)
      check(!visits.has(key), 'run', 'duplicate follow-up visit ID ' + key)
      const reaction = visitMap([step], mapping).get(key)
      delete reaction.row.planEvidence
      reaction.row.parentVisitId = identity(parent.visitId)
      visits.set(key, reaction)
    }
    const visit = visits.get(key)
    check(visit, 'run', 'unknown visit ' + key)
    const { row, attempts } = visit
    check(get(step, 'actor') === row.actor, 'run', 'wrong actor at ' + key)
    for (const field of ['device', 'action', 'item']) {
      const actual = get(step, field)
      check(
        actual == null || row[field] == null || actual === row[field],
        'run',
        'wrong ' + field + ' at ' + key
      )
    }
    const attempt = get(step, 'attempt') ?? 1
    check(Number.isSafeInteger(attempt) && attempt > 0, 'run', 'invalid attempt at ' + key)
    const status = get(step, 'status')
    const error = get(step, 'error')
    if (error !== undefined) text(error, 'step.error')
    const attempted = get(step, 'attempted') ?? true
    const retry = get(step, 'retry') ?? false
    scalar(attempted, { type: 'boolean' }, 'step.attempted')
    scalar(retry, { type: 'boolean' }, 'step.retry')
    const at = get(step, 'at') ?? row.at
    tick(at)
    const via = get(step, 'source')
    if (via !== undefined) text(via, 'step.source')
    let source
    if (native && run.fixture === true) source = 'fixture'
    else if (via) source = server.includes(via) ? 'server' : 'device'
    else if (step.mode === 'server-only') source = 'server'
    else if (step.mode === 'client+server') source = 'device'
    if (attempted) text(source, 'step.source at ' + key)
    const recorded = status === 'recorded' || status === undefined
    const completed = attempted && (recorded || ['passed', 'failed', true, false].includes(status))
    const evidence = file + '#/' + keys.run.join('/') + '/' + i
    const session = get(step, 'session') ?? row.session
    if (session !== undefined) text(session, 'step.session')
    const entry = { attempt, attempted, completed, error, source, session, at, retry, evidence }
    if (!recorded) entry.passed = attempted && !error && (status === 'passed' || status === true)
    if (attempts.has(attempt)) {
      row.duplicates++
      if (!isDeepStrictEqual(attempts.get(attempt).step, step))
        row.issues.push('Conflicting duplicate attempt')
      continue
    }
    attempts.set(attempt, { step, entry })
    for (const proof of media(get(step, 'evidence'), 'evidence at ' + key))
      row.evidence.push({ ...proof, session, attempt, source, at })
  }
  for (const visit of visits.values()) {
    const { row, attempts } = visit
    row.history = Array.from(attempts.values(), (a) => a.entry).sort((a, b) => a.attempt - b.attempt)
    const first = row.history[0]
    if (!first) {
      row.issues.push('Visit did not run')
      continue
    }
    visit.step = attempts.get(1)?.step
    row.session = first.session
    row.attempts = row.history.filter((a) => a.attempted).length
    row.attempted = row.attempts > 0
    row.retries = row.history.filter((a) => a.attempted && (a.attempt > 1 || a.retry)).length
    row.completed = row.history.some((a) => a.completed)
    if (row.attempted) row.source = first.source
    if (first.attempt !== 1) row.issues.push('Missing first attempt')
    if (row.attempted)
      row.status = row.history.some(a => a.error || a.passed === false) || row.issues.length
        ? 'failed' : first.passed === undefined ? 'recorded' : 'passed'
  }
}

export function journeyReport(plan, run, definition = {}, file = 'run.json') {
  record(definition, 'report', ['input', 'fields', 'summary', 'collections', 'checks', 'views', 'sections'])
  const { input, fields = {}, summary = {}, checks = {} } = definition
  check(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.json$/.test(file), 'receipt', 'requires a local JSON filename')
  for (const key of ['project', 'checksum']) {
    if (plan[key] != null || run[key] != null)
      check(plan[key] === run[key] && typeof plan[key] === 'string', key, 'does not match the saved plan')
  }
  if (input !== undefined) {
    record(input, 'input')
    check(
      !plan.observations || !Array.isArray(plan.events),
      'input',
      'is only for receipts outside the journey format'
    )
    text(input.plan, 'input.plan')
    text(input.run, 'input.run')
  }
  const mapping = inputPaths(input ?? {})
  const visits = visitMap(mapping.get(plan, 'plan'), mapping)
  addSteps(visits, run, mapping, file, !input)
  const schema = {
    ...typed('visitId actor action device session item at source status plannedMode'),
    ...typed('attempts retries duplicates', 'integer'),
    ...typed('attempted completed late', 'boolean')
  }
  if (!input && run.steps.some(step => step.parent)) schema.parentVisitId = { type: 'string' }
  const ordered = [...visits.values()].sort((a, b) => tick(a.row.at) - tick(b.row.at))
  if (!input) journeyReadings(plan, run, visits, ordered, schema, file)
  const project = projection(fields, 'fields', schema, ['plan', 'step'])
  const rows = ordered.map(({ row, plan, step }) => Object.assign(row, project({ plan, step })))
  const tables = { visits: { fields: schema, rows }, evidence: mediaTable(rows) }
  if (definition.summary !== undefined) {
    const columns = {}
    const data = projection(summary, 'summary', columns, ['plan', 'run'])({ plan, run })
    tables.run = { fields: columns, rows: [data] }
  }
  collections(definition.collections ?? {}, ordered, tables, { plan, run })
  visitChecks(checks, tables.visits, !!input)
  const counts = {
    planned: mapping.get(plan, 'plan').length,
    completed: 0,
    ...(rows.some(row => row.status === 'recorded') ? { recorded: 0 } : { passed: 0 }),
    failed: 0,
    missing: 0,
    retries: 0,
    duplicates: 0,
    late: 0
  }
  for (const row of rows) {
    counts[row.status] = (counts[row.status] ?? 0) + 1
    for (const name of ['completed', 'retries', 'duplicates', 'late']) counts[name] += Number(row[name])
  }
  return { project: plan.project, summary: counts, tables, ...reportLayout(definition, tables) }
}

export async function loadJourneyReport(path, definition) {
  const file = (await stat(path)).isDirectory() ? join(path, 'run.json') : path
  const read = async (path) => JSON.parse(await readFile(path, 'utf8'))
  const plan = await read(join(dirname(file), 'plan.json'))
  return journeyReport(plan, await read(file), definition, basename(file))
}
