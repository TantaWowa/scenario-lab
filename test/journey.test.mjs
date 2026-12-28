import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { planJourney, sessionActions } from '../index.mjs'

const example = (name) => JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url)))
const caps = example('capabilities')
const plan = (options = {}, data = example('definitions')) =>
  planJourney(data, caps, { campaign: 'festival', ...options })

test('a persona responds to app states independently per actor and logical device', async () => {
  const data = example('definitions')
  data.personas.commuter.whenStateAction = { states: ['locked', 'new'], action: 'usePasskey' }
  assert.throws(() => plan({}, data), /whenStateAction/)
  const app = { ...caps, sessionStates: { locked: 'Locked', new: 'New' }, sessionActions: { usePasskey: 'Use passkey' } }
  const { events } = planJourney(data, app, { campaign: 'festival' })
  const visit = events.find(v => v.whenStateAction)
  const enter = sessionActions()
  const bridge = { readState: () => 'new', act: async action => action === 'usePasskey' ? 'ready' : 'locked' }
  const session = await enter(visit, {}, bridge)
  assert.equal(session.action, 'usePasskey')
  assert.equal(session.attempt.state, 'ready')
  assert.equal((await enter({ ...visit, actor: 'alex' }, {}, bridge)).previous, undefined)
  assert.equal((await enter({ ...visit, device: 'watch' }, {}, bridge)).previous, undefined)
  const unchanged = await enter(visit, {}, { readState: () => 'unknown' })
  assert.equal(unchanged.previous, 'ready')
  assert.equal(unchanged.attempt, undefined)
  const row = {}
  await assert.rejects(enter(visit, row, { readState: () => 'locked', act: () => { throw Error('Unavailable') } }))
  assert.equal(row.session.attempt.action, 'usePasskey')
  assert.equal(row.session.atOpen, 'locked')
  assert.equal((await enter({ ...visit, whenStateAction: undefined }, {}, bridge)).attempt, undefined)
})

test('a focused campaign keeps supporting actors, explicit routes, dependencies and stable visits', () => {
  const data = example('definitions')
  data.campaigns.festival.scenarios.push({ scenario: 'return', day: 2 })
  const full = plan({}, data)
  const focus = plan({ user: 'jo' }, data)
  assert.deepEqual(focus, plan({ user: 'jo' }, JSON.parse(JSON.stringify(data))))
  assert.deepEqual(
    focus.events,
    full.events.filter((e) => e.actor !== 'reader')
  )
  assert.deepEqual(Object.keys(focus.actors), ['host', 'jo'])
  assert.match(focus.notices.join(' '), /reader/)
  const [open, watch, check] = focus.events.filter((e) => e.required)
  assert.deepEqual(watch.dependsOn, [open.visitId])
  assert.equal(watch.actor, check.actor)
  assert.notEqual(watch.session, check.session)
  assert.equal(check.at, '2028-02-29T08:15:00.000Z')
  assert.deepEqual([open.mode, watch.mode, check.mode], ['server-only', 'client+server', 'client+server'])
  assert.deepEqual(focus.events, JSON.parse(JSON.stringify(focus.events)))
  assert.throws(() => plan({ user: 'guest' }), /guest.*jo/)
  assert.throws(() => plan({ days: 1 }), /check.*day 2/)
  assert.throws(() => plan({ scenario: 'premiere' }), /scenario or campaign/)
})

test('daily habits respect weekends, local intent and independent seeds without displacing a required event', () => {
  const data = example('definitions')
  const [habit] = data.personas.commuter.habits
  Object.assign(habit, { chance: 1, weekendChance: 0, time: '19:00' })
  const options = { days: 7 }
  const run = plan(options, data)
  assert.deepEqual(
    run.events.filter((e) => !e.required).map((e) => e.day),
    [2, 3, 4, 5]
  )
  assert.match(run.notices.join(' '), /browse.*watch/)
  habit.chance = 0.5
  const habits = (opts) => plan({ days: 60, ...opts }, data).events.filter((e) => !e.required)
  assert.notDeepEqual(habits({ seed: 2 }), habits({ seed: 3 }))
  assert.ok(habits({ model: 'intent' }).length > habits({ model: 'weighted' }).length)
  const conflict = data.scenarios.premiere.events[1]
  data.scenarios.premiere.events.push({ ...conflict, id: 'overlap' })
  assert.throws(() => plan({}, data), /jo.*watch.*overlap/)
})

test('standalone scope, dates and overrides are validated before dispatch', () => {
  const data = example('definitions')
  const solo = planJourney(data, caps, { scenario: 'return', startDate: '2028-02-28' })
  assert.equal(solo.days, 2)
  assert.deepEqual(Object.keys(solo.actors), ['reader'])
  assert.throws(() => plan({ campaign: 'constructor' }), /Unknown campaign/)
  assert.throws(() => plan({ model: 'remote' }), /model/)
  assert.throws(() => plan({ route: 'unknown' }), /hybrid/)
  assert.throws(() => plan({ days: 0 }), /days/)
  assert.throws(() => plan({ startDate: '9999-12-31' }), /date/i)
  assert.throws(() => plan({ seed: 0 }), /seed/)
})
