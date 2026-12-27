import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { journeyReport } from '../index.mjs'

function greenhouse() {
  const rounds = ['alice', 'ben', 'alice'].map((actor, index) => ({
    id: index + 10,
    actor,
    at: '2029-03-0' + (index + 1) + 'T09:00:00Z',
    plant: 'ivy',
    device: index === 1 ? 'gauge' : 'meter',
    action: 'water',
    session: actor + '-garden',
    target: 120,
    labels: index === 1 ? [] : ['seedling', 'inside']
  }))
  const records = rounds.map(({ id, actor, at }, index) => ({
    id,
    actor,
    at,
    channel: index === 1 ? 'api' : 'sensor',
    result: 'passed',
    retried: index === 2,
    reading: { first: index === 2 ? 30 : 118, final: 120 },
    samples: [{ at, key: index + 1, actor, plant: 'ivy', lag: 0, amount: 60 }]
  }))
  records[0].note = { attempted: true, stored: true }
  records[1].note = { attempted: false, stored: false }
  const delayed = { ...records[0].samples[0], key: 4, lag: 172800000, amount: 15 }
  records[2].samples.push(delayed, { ...delayed })
  records[2].evidence = [
    { file: 'clips/meter.mp4', start: 3, end: 8, redacted: true },
    { file: 'private.png', redacted: false }
  ]
  const plan = { checksum: 'garden-v1', rounds }
  const run = {
    checksum: 'garden-v1',
    records,
    stats: { duration: 1400, cost: 0 },
    private: 'never include this'
  }
  const number = (path, unit = 'ml') => ({ path, unit, type: 'number' })
  const definition = {
    input: {
      plan: 'rounds',
      run: 'records',
      id: 'id',
      item: 'plant',
      source: 'channel',
      server: ['api'],
      status: 'result',
      retry: 'retried'
    },
    fields: {
      target: number('plan.target'),
      initial: number('step.reading.first'),
      final: number('step.reading.final'),
      tags: { path: 'plan.labels', type: 'tags' }
    },
    summary: {
      duration: number('run.stats.duration', 'ms'),
      cost: number('run.stats.cost', 'USD'),
      fees: number('run.stats.fees', 'USD')
    },
    collections: {
      samples: {
        path: 'step.samples',
        key: 'key',
        actor: 'actor',
        item: 'plant',
        at: 'at',
        delayMs: 'lag',
        fields: { amount: number('amount') }
      },
      notes: { path: 'step.note', fields: { sent: { path: 'attempted', type: 'boolean' } } }
    },
    checks: {
      firstDose: {
        expected: 'target',
        actual: 'initial',
        tolerance: 3,
        filters: [{ field: 'tags', op: 'contains', value: 'inside' }]
      }
    },
    views: [
      { id: 'amount', table: 'samples', kind: 'total', measure: 'amount' },
      { id: 'notes', table: 'notes', kind: 'count', filters: [{ field: 'sent', op: 'eq', value: true }] },
      { id: 'growers', kind: 'total', measure: 'actor', aggregate: 'distinct' },
      { id: 'cost', table: 'run', kind: 'total', measure: 'cost' },
      { id: 'fees', table: 'run', kind: 'total', measure: 'fees' },
      { id: 'valid', kind: 'count', filters: [{ field: 'status', op: 'in', value: ['passed'] }] }
    ]
  }
  return { plan, run, definition }
}

test('a data-only CLI projection reconciles first readings, repeated samples, optional notes and costs', (t) => {
  const { plan, run, definition } = greenhouse()
  const dir = mkdtempSync(join(tmpdir(), 'garden '))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  for (const [name, object] of Object.entries({ plan, receipts: run, metrics: definition }))
    writeFileSync(join(dir, name + '.json'), JSON.stringify(object))
  const cli = () =>
    spawnSync(
      process.execPath,
      ['lab.mjs', '--report', join(dir, 'receipts.json'), '--report-definition', join(dir, 'metrics.json')],
      { encoding: 'utf8', cwd: join(import.meta.dirname, '..') }
    )
  const result = cli()
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout, /never include this|private.png/)
  const { summary, tables, views } = JSON.parse(result.stdout)
  assert.deepEqual(
    views.map((v) => v.groups[0].value),
    [195, 1, 2, 0, null, 2]
  )
  assert.equal(views[0].groups[0].unit, 'ml')
  assert.deepEqual(summary, {
    planned: 3,
    completed: 3,
    passed: 2,
    failed: 1,
    missing: 0,
    retries: 1,
    duplicates: 1,
    late: 1
  })
  const visit = tables.visits.rows[2]
  assert.equal(visit.checks[0].actual, 30)
  assert.equal(visit.checks[0].passed, false)
  assert.equal(visit.checks[0].evidence, 'receipts.json#/records/2')
  assert.deepEqual(visit.evidence, [
    {
      ...run.records[2].evidence[0],
      session: visit.session,
      source: visit.source,
      at: visit.at,
      attempt: 1
    }
  ])
  assert.equal(tables.evidence.rows.length, 1)
  assert.equal(tables.evidence.rows[0].visitId, '12')
  assert.equal(tables.evidence.rows[0].kind, 'clip')
  assert.equal(tables.evidence.rows[0].end, 8)
  const late = tables.samples.rows.find((r) => r.late)
  assert.equal(late.originVisitId, '10')
  assert.equal(late.visitId, '12')
  assert.equal(late.receivedAt, '2029-03-03T09:00:00.000Z')
  assert.equal(late.session, 'alice-garden')
  definition.fields.initial.unit = 'l'
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(definition))
  const wrongUnit = cli()
  assert.notEqual(wrongUnit.status, 0)
  assert.match(wrongUnit.stderr, /firstDose.*target.*ml.*initial.*l.*incompatible units/)
})

test('a later missing comparison never erases an earlier failure or masks a missing first attempt', () => {
  const { plan, run, definition } = greenhouse()
  definition.fields.unavailable = { ...definition.fields.target, path: 'step.unknown' }
  definition.checks.another = { actual: 'unavailable', expected: 'target' }
  run.records[0].attempt = 2
  const { rows } = journeyReport(plan, run, definition).tables.visits
  assert.equal(rows[0].status, 'failed')
  assert.equal(rows[0].retries, 1)
  assert.equal(rows[0].checks[0].missing, true)
  assert.equal(rows[2].status, 'failed')
  assert.deepEqual(
    rows[2].checks.map((c) => c.passed),
    [false, false]
  )
})

test('reject mixed records, unknown fields, invalid projections and unsafe files', () => {
  for (const [change, expected] of [
    [
      ({ run }) => {
        run.checksum = 'other'
      },
      /checksum/
    ],
    [
      ({ plan }) => {
        plan.rounds[2].id = 10
      },
      /duplicate visit/
    ],
    [
      ({ run }) => {
        run.records[0].samples[0].actor = 'ben'
      },
      /wrong actor/
    ],
    [
      ({ run }) => {
        run.records[0].samples[0].plant = 'palm'
      },
      /wrong item/
    ],
    [
      ({ run }) => {
        run.records[2].evidence[0].file = '../secrets.mp4'
      },
      /relative media/
    ],
    [
      ({ run }) => {
        run.records[2].evidence[0].end = 1
      },
      /clip range/
    ],
    [
      ({ definition: d }) => {
        d.fields.initial.path = 'step.constructor.name'
      },
      /constructor/
    ],
    [
      ({ definition: d }) => {
        d.fields.history = d.fields.initial
      },
      /history.*built-in/
    ],
    [
      ({ definition: d }) => {
        d.fields.initial.type = 'text'
      },
      /initial.type/
    ],
    [
      ({ definition: d }) => {
        d.summary.fees.required = true
      },
      /fees.*missing required/
    ],
    [
      ({ definition: d }) => {
        d.views[0].filters = [{ field: 'missing', op: 'present' }]
      },
      /missing.*amount/
    ],
    [
      ({ definition: d }) => {
        d.views[0].filters = [{ field: 'amount', op: 'gt', unit: 'm', value: 1 }]
      },
      /requires ml/
    ]
  ]) {
    const data = greenhouse()
    change(data)
    assert.throws(() => journeyReport(data.plan, data.run, data.definition), expected)
  }
})

test('count a filtered union of distinct record types, keeping source rows and false readings', () => {
  const { plan, run, definition } = greenhouse()
  run.records[1].observed = false
  definition.views.push({
    id: 'received',
    kind: 'count',
    sources: [
      { table: 'samples', filters: [{ field: 'amount', op: 'gt', value: 30 }] },
      { table: 'notes', filters: [{ field: 'sent', op: 'eq', value: true }] }
    ]
  })
  const result = journeyReport(plan, run, definition)
  const group = result.views.at(-1).groups[0]
  assert.equal(group.value, 4)
  assert.deepEqual(
    group.sources.map((s) => s.rows.length),
    [3, 1]
  )
  assert.equal(result.tables.visits.rows[1].status, 'passed')
  definition.views.at(-1).sources[0].table = 'unknown'
  assert.throws(() => journeyReport(plan, run, definition), /unknown|samples/)
})

test('project a roster and keyed runner measurements with no visit attribution', () => {
  const { plan, run, definition } = greenhouse()
  plan.growers = [{ account: 'north', password: 'unselected' }, { account: 'south' }]
  run.time = { 1: 2700, 2: 900 }
  definition.collections.growers = {
    path: 'plan.growers',
    fields: { actor: { path: 'account', type: 'string' } }
  }
  definition.collections.runners = {
    path: 'run.time',
    entries: true,
    fields: { runner: { path: 'key', type: 'string' }, busy: { path: 'value', type: 'number', unit: 'ms' } }
  }
  definition.views.push({ id: 'busy', kind: 'total', measure: 'busy', table: 'runners' })
  const result = journeyReport(plan, run, definition)
  assert.deepEqual(result.tables.growers.rows, [{ actor: 'north' }, { actor: 'south' }])
  assert.deepEqual(result.tables.runners.rows[0], { runner: '1', busy: 2700 })
  assert.equal(result.views.at(-1).groups[0].value, 3600)
})

test('an unrelated action on the same object does not disturb a selected measurement sequence', () => {
  const { plan, run, definition } = greenhouse()
  plan.rounds[1].actor = 'alice'
  plan.rounds[1].action = 'prune'
  plan.rounds[2].device = 'gauge'
  run.records[1].actor = run.records[1].samples[0].actor = 'alice'
  run.records[2].channel = 'api'
  definition.views = [
    {
      id: 'devices',
      kind: 'transition',
      change: 'device',
      sequence: [{ field: 'action', op: 'eq', value: 'water' }],
      groupBy: ['previous.source', 'source'],
      expected: 'final',
      actual: 'initial'
    }
  ]
  const result = journeyReport(plan, run, definition)
  const group = result.views[0].groups[0]
  assert.deepEqual(group.previous, [0])
  assert.deepEqual(group.rows, [2])
  assert.deepEqual(group.by, { 'previous.source': 'device', source: 'server' })
  assert.equal(group.failed, 1)
})

test('nested identity cannot be overridden by leaving out the optional field mapping', () => {
  const { plan, run, definition } = greenhouse()
  delete definition.collections.samples.actor
  run.records[0].samples[0].actor = 'ben'
  assert.throws(() => journeyReport(plan, run, definition), /wrong actor/)
})

test('media and delayed origins keep the session that produced the receipt', () => {
  const { plan, run, definition } = greenhouse()
  const second = {
    ...run.records[2],
    session: 'replacement',
    attempt: 2,
    retried: false,
    evidence: [{ file: 'clips/second.png', redacted: true }]
  }
  run.records.push(second)
  const { tables } = journeyReport(plan, run, definition)
  assert.equal(tables.evidence.rows[1].session, 'replacement')
  assert.equal(tables.evidence.rows[1].attempt, 2)
  delete definition.collections.samples.item
  delete plan.rounds[2].plant
  delete run.records[2].samples[1].plant
  delete run.records[2].samples[2].plant
  assert.equal(
    journeyReport(plan, run, definition).tables.samples.rows.find((row) => row.late).originVisitId,
    undefined
  )
})
