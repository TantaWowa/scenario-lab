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
    const run = await drive(script, {
      perform({ action, actor }) {
        const active = members.get(actor)
        if (action.kind === 'book') active.booked = true
        if (action.kind === 'attend') active.booked = false
        return { facts: { booked: active.booked } }
      }
    })
    assert.equal(new Set(run.steps.map((step) => step.actor)).size, scope === 'all' ? 4 : 1)
    const planned = script.events.length
    assert.deepEqual(run.coverage, { planned, attempted: planned, observed: planned })
  }
})

test('a failed pause, an absent reading and a false reading all allow the next action', async () => {
  const actions = []
  const never = new Promise(() => {})
  const run = await drive(plan, {
    confirm: assert.fail,
    perform({ actor }, member, id) {
      actions.push(actor)
      if (id === 1) throw Error('private')
      if (id === 3) return { facts: { booked: false }, passed: never }
    }
  }, { onStep: () => never })
  assert.deepEqual(actions, ['a', 'b', 'a'])
  assert.deepEqual(run.coverage, { planned: 3, attempted: 3, observed: 1 })
  assert.equal(run.steps[0].error, 'Action failed')
  assert.equal(run.steps[1].error, undefined)
  assert.equal(run.steps[2].facts.booked, false)
  assert.equal('passed' in run, false)
  assert.ok(!JSON.stringify(run).includes('private'))
})

test('returning a mutable app state preserves the facts and screen at each visit', async () => {
  const state = { count: 0 }
  const result = await drive(plan, {
    perform() {
      state.count++
      return { facts: state, snapshots: { screen: state } }
    }
  })
  assert.deepEqual(result.steps.map(step => step.facts.count), [1, 2, 3])
  assert.deepEqual(result.steps.map(step => step.snapshots.screen.count), [1, 2, 3])
})

test('reactions keep their parent and cannot inflate plan coverage or mutate the plan', async () => {
  const source = structuredClone(plan)
  const run = await drive(source, {
    advanceTo() {},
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
