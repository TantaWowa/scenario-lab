import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { festivalDriver } from '../examples/festival.mjs'
import { journeyReport, planJourney, runJourney, saveJourney } from '../index.mjs'

function cli(t) {
  const folder = mkdtempSync(join(tmpdir(), 'report cases '))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  function run(...args) {
    return spawnSync(process.execPath, ['lab.mjs', ...args], {
      cwd: join(import.meta.dirname, '..'),
      encoding: 'utf8'
    })
  }
  function report(...args) {
    const result = run('--report', ...args)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  return { folder, run, report }
}

const example = (file) => JSON.parse(readFileSync(new URL('../examples/' + file + '.json', import.meta.url)))

test('the default CLI report shows planned, actual and failed festival checks with usable receipt links', async (t) => {
  const { folder, report } = cli(t)
  const definitions = example('definitions')
  definitions.personas.commuter.habits = []
  definitions.scenarios.premiere.events[1].expect.position = 123
  const plan = planJourney(definitions, example('capabilities'), { campaign: 'festival' })
  const run = await runJourney(plan, festivalDriver())
  await saveJourney(folder, 'cinema', plan, run)
  const result = report(join(folder, 'cinema'))
  assert.equal(result.project, 'lantern')
  const { rows, fields } = result.tables.visits
  assert.deepEqual(
    rows.map((row) => row.at),
    plan.events.map((event) => event.at)
  )
  const play = rows.find((row) => row.action === 'play')
  assert.equal(play.status, 'failed')
  assert.equal(play.source, 'fixture')
  assert.equal(play.device, 'tv')
  assert.equal(play.item, 'comet')
  assert.equal(fields['observed.position'].unit, 's')
  assert.equal(play['observed.position'], 300)
  const check = play.checks.find((row) => row.name === 'position')
  assert.equal(check.expected, 123)
  assert.equal(check.actual, 300)
  assert.equal(check.passed, false)
  const value = check.evidence
    .split('#/')[1]
    .split('/')
    .reduce((record, key) => record[key], run)
  assert.equal(value.value, 300)
  assert.ok(play.checks.some((c) => c.kind === 'capture' && c.evidence.endsWith('/snapshots/player')))
  assert.equal(result.summary.failed, 1)
})

function orchard() {
  const events = ['west', 'east', 'west', 'west'].map((actor, i) => ({
    visitId: 'tree-' + i,
    at: '2028-05-0' + (i + 1) + 'T00:00:00Z',
    action: 'measure',
    actor,
    device: i < 2 ? 'probe' : 'desk',
    session: actor + '-' + i,
    mode: i < 2 ? 'client+server' : 'server-only',
    expect: { depth: { equals: 10, tolerance: 1 } }
  }))
  const plan = {
    project: 'orchard',
    events,
    observations: { measure: { depth: { type: 'number', unit: 'cm' } } }
  }
  const steps = events
    .slice(0, 3)
    .map((event) => ({ ...event, attempted: true, observed: true, passed: true }))
  const observations = steps.map(({ visitId, at, actor, session, device }, i) => ({
    visitId,
    at,
    actor,
    session,
    device,
    action: 'measure',
    item: 'oak',
    name: 'depth',
    type: 'number',
    value: [10, 11, 9][i],
    unit: 'cm',
    source: i < 2 ? 'device' : 'server'
  }))
  return { plan, run: { project: plan.project, steps, observations, checks: [] } }
}

test('the orchard CLI keeps actual identity, ordered attempts, missing visits and delayed readings', async (t) => {
  const { folder, report } = cli(t)
  const { plan, run } = orchard()
  const first = run.observations[0]
  const delayed = run.observations[2]
  Object.assign(delayed, { occurredAt: first.at, receivedAt: delayed.at })
  const retry = { ...first, attempt: 2 }
  first.value = 40
  run.observations.push({ ...delayed }, retry)
  run.steps.push({ ...run.steps[0], attempt: 2 })
  run.steps[0].passed = false
  run.steps[0].error = 'Unexpected depth'
  run.steps.reverse()
  plan.events.reverse()
  await saveJourney(folder, 'orchard', plan, run)
  const result = report(join(folder, 'orchard/run.json'))
  const rows = result.tables.visits.rows
  assert.deepEqual(
    rows.map((row) => row.source),
    ['device', 'device', 'server', 'planned']
  )
  assert.deepEqual(
    rows.map((row) => row.status),
    ['failed', 'passed', 'passed', 'missing']
  )
  assert.equal(rows[0].retries, 1)
  assert.equal(rows[0].history[0].error, 'Unexpected depth')
  assert.equal(rows[0]['observed.depth'], 40)
  assert.deepEqual(
    rows[0].readings.map((x) => x.value),
    [40, 10]
  )
  assert.equal(rows[2].duplicates, 1)
  assert.equal(rows[2].late, true)
  assert.equal(rows[2].readings[0].occurredAt, first.at)
  assert.equal(rows[2].readings[0].receivedAt, delayed.at)
  assert.equal(rows[2].readings[0].session, 'west-2')
  assert.equal(rows[3].checks[0].passed, false)
  assert.equal(result.summary.planned, 4)
  assert.equal(result.summary.passed, 2)
})

test('cross-device comparisons follow the same actor and item even with intervening visits', () => {
  const { plan, run } = orchard()
  const transition = {
    id: 'handoff',
    kind: 'transition',
    change: 'device',
    groupBy: ['previous.source', 'source'],
    expected: 'observed.depth',
    actual: 'observed.depth',
    tolerance: 1
  }
  const definition = {
    views: [
      transition,
      { id: 'daily', kind: 'trend', period: 'day', measure: 'observed.depth', aggregate: 'sum' },
      { id: 'visits', kind: 'breakdown', groupBy: ['source'] },
      { id: 'check', kind: 'comparison', expected: 'expected.depth', actual: 'observed.depth', tolerance: 1 }
    ]
  }
  const [pairs, daily, visits, checks] = journeyReport(plan, run, definition).views
  assert.equal(pairs.groups.length, 1)
  assert.deepEqual(pairs.groups[0].by, { 'previous.source': 'device', source: 'server' })
  assert.deepEqual(pairs.groups[0].rows, [2])
  assert.deepEqual(pairs.groups[0].previous, [0])
  assert.equal(pairs.groups[0].passed, 1)
  assert.deepEqual(
    daily.groups.map((group) => group.value),
    [10, 11, 9, null]
  )
  assert.equal(daily.groups[3].missing, 1)
  assert.deepEqual(
    visits.groups.map((group) => group.value),
    [2, 1, 1]
  )
  assert.equal(checks.groups[0].missing, 1)
  assert.equal(checks.groups[0].passed, 3)
  run.observations[2].item = 'lime'
  assert.equal(journeyReport(plan, run, definition).views[0].groups.length, 0)
})

test('reject wrong identities, undeclared fields and incompatible physical units', () => {
  const { plan, run } = orchard()
  const make = (views) => journeyReport(plan, run, { views })
  assert.throws(() => make([{ id: 'n', kind: 'count', query: 'ignore' }]), /query.*unsupported/)
  assert.throws(() => make([{ id: 'n', kind: 'total', measure: 'height' }]), /height.*observed.depth/)
  assert.throws(() => make([{ id: 'n', kind: 'total', measure: 'actor' }]), /actor.*numeric/)
  assert.throws(() => make([{ id: 'n', kind: 'transition', matchBy: ['invented'] }]), /invented/)
  const reading = run.observations[0]
  reading.actor = 'east'
  assert.throws(() => make([]), /actor/)
  reading.actor = 'west'
  reading.unit = 'mm'
  assert.throws(() => make([]), /depth.*cm.*mm/)
})

test('retry receipts keep their own sessions and cannot supply another actor’s evidence', () => {
  const { plan, run } = orchard()
  const first = run.observations[0]
  first.evidence = 'run.json#/steps/1'
  run.steps.push({ ...run.steps[0], session: 'new-probe', attempt: 2 })
  run.observations.push({ ...first, session: 'new-probe', attempt: 2 })
  const result = journeyReport(plan, run)
  const row = result.tables.visits.rows[0]
  assert.equal(row.readings[0].evidence, 'run.json#/observations/0')
  assert.equal(row.readings[1].session, 'new-probe')
  assert.equal(row.history[1].session, 'new-probe')
  run.observations[3].attempt = 3
  assert.throws(() => journeyReport(plan, run), /attempt 3/)
})

test('conflicting duplicates remain failures even when both steps claim success', () => {
  const { plan, run } = orchard()
  run.steps.push({ ...run.steps[0], session: 'stranger' })
  run.observations.push({ ...run.observations[1], value: 12 })
  const result = journeyReport(plan, run)
  assert.equal(result.summary.duplicates, 2)
  assert.equal(result.summary.failed, 2)
  assert.ok(result.tables.visits.rows[0].issues[0].includes('Conflicting'))
  assert.equal(result.tables.visits.rows[1]['observed.depth'], 11)
})

test('the driver and reader agree on declared units and keep missing negative expectations unverified', async () => {
  const caps = example('capabilities')
  caps.actions.play.observations.position.unit = 'ms'
  const plan = planJourney(example('definitions'), caps, { scenario: 'premiere' })
  const run = await runJourney(plan, festivalDriver())
  const row = journeyReport(plan, run).tables.visits.rows.find((r) => r.action === 'play')
  assert.equal(row.status, 'failed')
  assert.match(row.checks.find((c) => c.name === 'position').detail, /requires ms, received s/)
  const orchardCase = orchard()
  orchardCase.plan.events[3].expect.depth = { not: 50 }
  const missing = journeyReport(orchardCase.plan, orchardCase.run).tables.visits.rows[3]
  assert.equal(missing.status, 'missing')
  assert.equal(missing.checks[0].passed, false)
  assert.equal(missing.checks[0].actual, undefined)
})

test('the same row counts once across overlapping sources and delayed data does not replace a later sample', () => {
  const { plan, run } = orchard()
  const first = run.observations[0]
  const delayed = run.observations[2]
  delayed.device = run.steps[2].device = plan.events[2].device = first.device
  delayed.occurredAt = first.at
  delayed.receivedAt = delayed.at
  const report = journeyReport(plan, run, {
    views: [
      {
        id: 'delivered',
        kind: 'count',
        sources: [
          { table: 'visits' },
          { table: 'visits', filters: [{ field: 'late', op: 'eq', value: true }] }
        ]
      }
    ]
  })
  assert.equal(report.views[0].groups[0].value, 4)
  assert.equal(report.tables.visits.rows[2].readings[0].originVisitId, first.visitId)
})

test('report options cannot replace recorded checks with a pair of planned values', () => {
  const { plan, run } = orchard()
  assert.throws(
    () =>
      journeyReport(plan, run, {
        checks: { forged: { expected: 'expected.depth', actual: 'expected.depth' } }
      }),
    /actual.*observ/
  )
  assert.throws(() => journeyReport(plan, run, { input: { plan: 'events', run: 'steps' } }), /input.*journey/)
  plan.events[3].item = 'oak'
  const report = journeyReport(plan, run, { views: [{ id: 'seen', kind: 'transition' }] })
  assert.equal(report.views[0].groups[0].value, 1)
})

test('a bad reading outranks a missing sibling and copied input parameters cannot verify a journey', () => {
  const { plan, run } = orchard()
  plan.observations.measure.moisture = { type: 'number' }
  plan.events[0].expect = { moisture: 20, depth: 30 }
  run.steps[0].params = { depth: 30 }
  const result = journeyReport(plan, run)
  assert.equal(result.tables.visits.rows[0].status, 'failed')
  assert.throws(
    () =>
      journeyReport(plan, run, {
        fields: { input: { type: 'number', unit: 'cm', path: 'step.params.depth' } },
        checks: { fake: { actual: 'input', expected: 'expected.depth' } }
      }),
    /actual.*observ/
  )
})
