import assert from 'node:assert/strict'
import test from 'node:test'
import { drive, visitRoutes } from '@tantawowa/scenario-lab'

const visit = { actor: 'jo', device: 'tablet', at: '2027-01-03T01:00:00Z' }
const policy = { mode: 'hybrid', seed: 97, sample: 0.25 }
const route = visitRoutes(policy)
const plan = { actors: { jo: {} }, seed: policy.seed, events: [visit, { ...visit, force: 'server-only' }] }

test('sampling is stable across reordered visits, shared visit IDs and timezone representations', () => {
  const events = Array.from({ length: 32 }, (_, visitId) => ({ ...visit, visitId }))
  const choices = events.map(route)
  assert.equal(new Set(choices.map((row) => row.mode)).size, 2)
  assert.deepEqual(events.toReversed().map(visitRoutes(policy)).reverse(), choices)
  assert.deepEqual(
    events.map((e) => route({ ...e, at: '2027-01-04T10:00Z' })),
    choices
  )
  assert.notDeepEqual(events.map(visitRoutes({ ...policy, seed: 98 })), choices)
  assert.notDeepEqual(
    events.map((e) => route({ ...e, device: 'phone' }).mode),
    choices.map((e) => e.mode)
  )
  assert.deepEqual(route({ ...visit, at: '2027-01-03T02:00:00+01:00' }), route(visit))
})

test('hybrid honors explicit paths, then milestones and scheduled captures, then the sample', () => {
  const api = visitRoutes({ ...policy, sample: 0, server: 'Sandbox', client: 'Edge' })
  const app = visitRoutes({ ...policy, sample: 1 })
  const initial = { ...visit, milestone: true, force: 'server-only', reason: 'Initial booking' }
  assert.deepEqual(api(initial), { mode: 'server-only', platform: 'Sandbox', reason: 'Initial booking' })
  assert.equal(app(initial).mode, 'server-only')
  assert.equal(api({ ...visit, force: 'client+server' }).mode, 'client+server')
  assert.equal(api({ ...visit, milestone: true }).platform, 'Edge')
  assert.equal(api({ ...visit, milestone: true, platform: 'Desktop' }).platform, 'Desktop')
  assert.equal(api({ ...visit, captures: [{}] }).mode, 'client+server')
  assert.equal(api({ ...visit, captures: [] }).mode, 'server-only')
  assert.equal(app({ actor: 'jo', at: visit.at, action: { device: 'phone' } }).platform, 'phone')
  for (const mode of ['client+server', 'server-only']) {
    const fixed = visitRoutes({ mode, seed: policy.seed })
    assert.equal(fixed(initial).mode, mode)
    assert.equal(fixed({ ...visit, force: 'client+server' }).mode, mode)
  }
})

test('routing covers reactions while only original visits contribute to coverage', async () => {
  const run = await drive(
    plan,
    {
      advanceTo() {},
      confirm: (event) => event,
      perform: ({ mode }) => ({ mode, facts: { booked: true } }),
      react: (event) => (event.force ? [{ ...visit, milestone: true, reason: 'Check booking' }] : [])
    },
    { route }
  )
  assert.equal(run.passed, true)
  assert.deepEqual(run.coverage, { planned: 2, attempted: 2, observed: 2 })
  assert.deepEqual(
    run.steps.map((step) => step.mode),
    ['client+server', 'server-only', 'client+server']
  )
  assert.equal(run.steps[2].reason, 'Check booking')
  assert.equal(run.steps[2].parent, 2)
})

test('a failed client stays on its selected route, with no duplicate attempt or API substitute', async () => {
  const calls = []
  const run = await drive(
    plan,
    {
      advanceTo() {},
      confirm(event) {
        calls.push(['confirm', event.mode])
        return event
      },
      perform(event) {
        calls.push(['perform', event.mode])
        throw Error('device unavailable')
      },
      failureEvidence(event) {
        calls.push(['capture', event.mode])
      }
    },
    { route }
  )
  assert.deepEqual(
    calls,
    ['confirm', 'perform', 'capture'].map((hook) => [hook, 'client+server'])
  )
  assert.deepEqual(run.coverage, { planned: 2, attempted: 1, observed: 0 })
  assert.equal(run.passed, false)
  assert.equal(run.steps[0].reason, 'Seeded sample')
  assert.equal(run.steps[0].platform, 'tablet')
  assert.equal(run.steps[0].mode, 'client+server')
  assert.ok(!Object.hasOwn(visit, 'mode'))
})

test('a conflicting route on confirmation or receipt cannot pass as a client observation', async () => {
  for (const conflict of ['confirm', 'perform']) {
    const run = await drive(
      plan,
      {
        advanceTo() {},
        confirm: (event) => (conflict === 'confirm' ? { ...event, platform: 'API' } : event),
        perform: () => ({ mode: 'server-only', facts: { booked: true } })
      },
      { route }
    )
    assert.equal(run.passed, false)
    assert.equal(run.steps[0].attempted, conflict === 'perform')
    assert.equal(run.steps[0].observed, false)
    assert.match(run.steps[0].error, /route/i)
  }
})

test('invalid policies or routing instructions fail before dispatch', async () => {
  for (const option of [{ sample: -1 }, { sample: 1.1 }, { seed: 0 }, { mode: 'other' }, { client: '' }])
    assert.throws(() => visitRoutes({ ...policy, ...option }))
  for (const extra of [{ force: 'hybrid' }, { milestone: 'yes' }, { visitId: '' }, { reason: {} }])
    assert.throws(() => route({ ...visit, ...extra }))
  await assert.rejects(drive(plan, {}, { route: () => ({ mode: 'server-only' }) }), /routing/)
})
