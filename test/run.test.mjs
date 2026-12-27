import test from 'node:test'
import assert from 'node:assert/strict'
import { drive, generatePeople, registerProject, scenarioFor, study, template } from '@tantawowa/scenario-lab'
import workshop from '../examples/workshop.mjs'

const at = '2027-01-01T08:00:00.000Z'
const plan = {
  actors: { a: {}, b: {} },
  events: ['a', 'b', 'a'].map((actor) => ({ actor, at, action: { kind: 'book' } }))
}

test('one registered project drives a seeded solo calendar and a population', async () => {
  const input = template(registerProject({ ...workshop, id: 'pottery' }))
  input.seed = 97
  input.scenario.players.push(...generatePeople(input, 3))
  for (const scope of ['v01', 'all']) {
    const calendar = { ...input, scope }
    const script = scenarioFor(study(calendar))
    assert.deepEqual(script, scenarioFor(study(calendar)))
    script.events = script.events.filter(({ action }) => Object.hasOwn(workshop.actions, action.kind))
    const members = new Map(Object.keys(script.actors).map((id) => [id, { id, booked: false }]))
    let active, now
    const run = await drive(
      script,
      {
        advanceTo(iso) {
          now = new Date(iso)
        },
        confirm({ actor }) {
          active = members.get(actor)
          return { actor: active.id, at: now.toISOString() }
        },
        perform({ action }) {
          const eligible = action.kind !== 'attend' || active.booked
          if (action.kind === 'book') active.booked = true
          if (action.kind === 'attend') active.booked = false
          return { facts: { booked: active.booked }, passed: eligible }
        }
      },
      { requireConfirmation: true }
    )
    assert.ok(run.passed)
    assert.equal(new Set(run.steps.map((step) => step.actor)).size, scope === 'all' ? 4 : 1)
    const planned = script.events.length
    assert.deepEqual(run.coverage, { planned, attempted: planned, observed: planned })
  }
})

test('a tied event needs fresh identity and time before dispatch, even when failures may continue', async () => {
  for (const reading of [
    undefined,
    { actor: 'a', at },
    { actor: 'b' },
    { actor: 'b', at: '2027-01-01T08:01Z' }
  ]) {
    const calls = []
    const run = await drive(plan, {
      advanceTo() {},
      confirm: ({ actor }) => (actor === 'a' ? { actor, at } : reading),
      perform({ actor }) {
        calls.push(actor)
        return { facts: { booked: true } }
      },
      continueAfterFailure: () => true
    })
    assert.deepEqual(calls, ['a'])
    assert.equal(run.passed, false)
    assert.deepEqual(run.coverage, { planned: 3, attempted: 1, observed: 1 })
    assert.equal(run.steps[1].attempted, false)
    assert.equal(run.steps[1].observed, false)
    assert.match(run.steps[1].error, /identity|clock/i)
  }
})

test('strict runs stop before an action if the adapter has no confirmation hook', async () => {
  await assert.rejects(drive(plan, { advanceTo() {} }), /perform hook/)
  const run = await drive(
    plan,
    {
      advanceTo() {},
      perform: () => ({ facts: { booked: true } })
    },
    { requireConfirmation: true }
  )
  assert.equal(run.passed, false)
  assert.deepEqual(run.coverage, { planned: 3, attempted: 0, observed: 0 })
})

test('an action error, absent receipt and observed discrepancy are different results', async () => {
  for (const facts of [undefined, {}, { booked: false }]) {
    const run = await drive(plan, {
      advanceTo() {},
      confirm: ({ actor }) => ({ actor, at }),
      perform() {
        if (!facts) throw Error('private')
        return { facts, passed: Promise.resolve(false) }
      },
      failureEvidence: () => ({ facts: { diagnostic: true } })
    })
    const observed = facts?.booked === false
    assert.equal(run.passed, false)
    assert.deepEqual(run.coverage, { planned: 3, attempted: 1, observed: Number(observed) })
    assert.equal(run.steps[0].attempted, true)
    assert.equal(run.steps[0].observed, observed)
    if (observed) assert.deepEqual(run.steps[0].facts, facts)
    assert.ok(!JSON.stringify(run).includes('private'))
  }
})

test('reactions keep their parent and cannot inflate plan coverage or mutate the plan', async () => {
  const source = structuredClone(plan)
  const run = await drive(source, {
    advanceTo() {},
    confirm: ({ actor }) => ({ actor, at }),
    perform(event) {
      event.action.kind = 'changed'
      return { facts: { booked: true } }
    },
    react: (event) => (event.actor === 'b' ? [plan.events[0]] : [])
  })
  assert.deepEqual(source, plan)
  assert.deepEqual(
    run.steps.map((s) => s.planIndex),
    [0, 1, 2, undefined]
  )
  assert.equal(run.steps.at(-1).parent, 2)
  assert.deepEqual(run.coverage, { planned: 3, attempted: 3, observed: 3 })
  assert.ok(run.steps.every((s) => s.action.kind === 'book'))
})

test('planned facts cannot be mistaken for a receipt', async () => {
  const event = { ...plan.events[0], facts: { booked: true } }
  await assert.rejects(drive({ ...plan, events: [event] }, {}), /separate/)
})
