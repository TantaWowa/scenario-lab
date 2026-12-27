import test from 'node:test'
import assert from 'node:assert/strict'
import {
  template,
  study,
  registerProject,
  descriptions,
  generatePeople,
  scenarioFor,
  train
} from '../index.mjs'
import workshop from '../examples/workshop.mjs'

test('a seeded calendar, offline position and handoffs replay across turn sizes', () => {
  const plan = template('lantern')
  for (const turnDays of [1, 7]) {
    const run = study({ ...plan, turnDays })
    assert.deepEqual(run, study({ ...plan, turnDays }))
    assert.ok(run.checks.every((c) => c.passed))
    const first = run.events.filter(
      (e) => e.player === 'v01' && e.day <= 5 && ['offline', 'play', 'resume'].includes(e.kind)
    )
    assert.deepEqual(
      first.map((e) => [e.day, e.device, e.kind, e.seconds]),
      [
        [2, 'iPhone', 'offline', 100],
        [3, 'Web', 'play', 300],
        [4, 'iPhone', 'resume', 90],
        [5, 'Apple TV', 'resume', 450]
      ]
    )
    assert.ok(run.events.some((e) => e.kind === 'sync'))
    assert.ok(run.events.some((e) => e.kind === 'publish' && e.day === 8))
    assert.ok(run.events.some((e) => e.kind === 'feature' && e.day === 17))
    const { events } = scenarioFor(run)
    assert.equal(events.flatMap((e) => e.captures).length, 2)
    assert.ok(events.every((e, i) => !i || e.at >= events[i - 1].at))
  }
})
test('single-user and shorter plans show omissions and leave templates intact', () => {
  const p = template('lantern')
  const run = study({ ...p, scope: 'v01', days: 2 })
  assert.ok(run.meta.omitted.length)
  assert.deepEqual(
    run.players.map((p) => p.id),
    ['v01']
  )
  assert.ok(run.checks.some((c) => !c.passed))
  p.scenario.players.pop()
  assert.equal(template('lantern').scenario.players.length, 5)
  assert.throws(() => study({ ...p, days: 0 }), /days/)
  assert.throws(() => study({ ...p, scope: 'missing' }), /active/)
})
test('generated users have stable, distinct names and identifiers', () => {
  const p = template('atlas')
  const batch = generatePeople(p, 19)
  assert.deepEqual(batch, generatePeople(p, 19))
  p.scenario.players.push(...batch)
  assert.equal(new Set(p.scenario.players.map((p) => p.id)).size, 20)
  assert.equal(study({ ...p, days: 120 }).players.length, 20)
  assert.throws(() => generatePeople(p, 181), /200/)
})
test('routine projects keep their own activity rules and reject impossible schedules', () => {
  const plan = template('workshop')
  assert.ok(study(plan).checks.every((c) => c.passed))
  const impossible = [{ day: 1, player: 'v01', action: 'attend' }]
  assert.throws(() => study({ ...plan, choices: impossible }))
  assert.throws(() => study({ ...plan, choices: plan.choices.concat(plan.choices) }), /Only one/)
  const quiz = study(template('atlas'))
  assert.ok(quiz.events.some((e) => e.kind === 'quiz' && e.day === 7))
  assert.ok(!quiz.events.some((e) => e.kind === 'quiz' && e.day % 7))
  assert.throws(() => registerProject(workshop), /unique/)
  assert.throws(() => registerProject({ ...workshop, id: 'constructor' }), /unique/)
  assert.throws(
    () => registerProject({ ...workshop, id: 'unsafe', actions: { visit: workshop.actions.book } }),
    /Invalid activity/
  )
  assert.deepEqual(
    descriptions().map((p) => p.id),
    ['lantern', 'atlas', 'workshop']
  )
})
test('goals influence only the trained vocabulary', () => {
  const predict = train({ listen: 'play listen to story', write: 'write field notes' })
  assert.deepEqual(predict(''), {})
  assert.deepEqual(predict('explore a hill'), {})
  assert.ok(predict('write notes').write > 0.9)
})
