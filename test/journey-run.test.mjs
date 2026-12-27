import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { festivalDriver } from '../examples/festival.mjs'
import { calendar, planJourney, runJourney } from '../index.mjs'

const example = (name) => JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url)))
const caps = example('capabilities')
const plan = (definitions = example('definitions')) =>
  planJourney(definitions, caps, { campaign: 'festival' })

test('parallel visits use independent screens, restore each profile and match the serial history', async () => {
  const data = example('definitions')
  data.personas.commuter.habits = []
  const festival = data.campaigns.festival
  festival.scenarios.push({ scenario: 'return', day: 2, bind: { reader: 'jo' } })
  const { actors, events } = data.scenarios.premiere
  actors.second = { persona: 'commuter', role: 'viewer' }
  events.push(
    { ...events[1], id: 'other', actor: 'second', device: 'phone' },
    { ...events[1], id: 'phone', actor: 'guest', time: '20:00', device: 'phone' },
    { ...events[1], id: 'switch', actor: 'second', time: '21:00', device: 'phone' }
  )
  const script = plan(data)
  const serial = await runJourney(script, festivalDriver())
  const adapter = festivalDriver()
  const { perform } = adapter
  let active = 0
  let peak = 0
  adapter.perform = async (event) => {
    assert.ok(!('expect' in event))
    peak = Math.max(peak, ++active)
    await setImmediate()
    active--
    return perform(event)
  }
  const parallel = await runJourney(script, adapter, { runners: 3 })
  assert.equal(peak, 2)
  assert.ok(serial.passed && parallel.passed)
  assert.deepEqual(parallel.observations, serial.observations)
  assert.deepEqual(parallel.checks, serial.checks)
  assert.deepEqual(
    parallel.steps.map((step) => step.snapshots),
    serial.steps.map((step) => step.snapshots)
  )
  const players = parallel.steps.filter((step) => step.action === 'play')
  assert.deepEqual(
    players.map((step) => step.snapshots.player.visits),
    [1, 1, 1, 2]
  )
  assert.equal(parallel.steps.at(-1).snapshots.shelf.visits, 3)
  assert.equal(parallel.steps.at(-1).snapshots.shelf.actor, 'jo')
})

test('delayed effects are checked on the scheduled readback, using actual typed values and capture evidence', async () => {
  const script = plan()
  const clock = calendar()
  let opens
  const run = await runJourney(script, {
    advanceTo: clock.advanceTo,
    readTime: clock.now,
    confirm: ({ actor, session, action }) => ({
      actor,
      session: action === 'play' ? 'screen-1' : session,
      at: clock.now()
    }),
    perform({ action, mode }) {
      const source = mode === 'server-only' ? 'server' : 'device'
      const at = clock.now()
      if (action === 'publish') {
        opens = Date.parse(at) + 86400000 / 2
        return { mode, facts: { published: { value: !!opens, at, source } } }
      }
      if (action === 'play')
        return {
          mode,
          facts: { position: { value: 299, at, source, item: 'comet', unit: 's', session: 'screen-1' } },
          snapshots: { player: { position: 299 } }
        }
      const visible = Date.parse(at) >= opens
      return { mode, facts: { visible: { value: visible, at, source } }, snapshots: { shelf: { visible } } }
    }
  })
  assert.ok(run.passed)
  const [before, after] = run.observations.filter((row) => row.name === 'visible')
  assert.equal(before.value, false)
  assert.equal(after.value, true)
  assert.equal(after.at, '2028-02-29T08:15:00.000Z')
  const position = run.observations.find((row) => row.name === 'position')
  assert.deepEqual(
    [position.value, position.item, position.session, position.unit, position.source],
    [299, 'comet', 'screen-1', 's', 'device']
  )
  assert.equal(
    run.checks.find((check) => check.name === 'player').evidence,
    'run.json#/steps/2/snapshots/player'
  )
})

test('missing, stale, wrong-identity and invalid values never satisfy negative checks', async () => {
  const data = example('definitions')
  data.personas.commuter.habits = []
  const script = planJourney(data, caps, { scenario: 'return' })
  for (const change of [
    (result) => {
      result.facts = { other: true }
    },
    (result) => {
      result.facts.visible.value = false
    },
    (result) => {
      result.facts.visible.value = 'false'
    },
    (result) => {
      result.facts.visible.at = '2026-12-30T10:00:00Z'
    },
    (result) => {
      result.facts.visible.actor = 'other'
    },
    (result) => {
      result.facts.visible.session = 'old-tab'
    },
    (result) => {
      result.snapshots = {}
    }
  ]) {
    const adapter = festivalDriver()
    const { perform } = adapter
    adapter.perform = (event) => {
      const result = perform(event)
      change(result)
      return result
    }
    const run = await runJourney(script, adapter)
    assert.equal(run.passed, false)
    assert.ok(run.checks.some((check) => !check.passed && check.detail && check.evidence))
  }
})

test('failed or misrouted client attempts stay failed and leave later events unverified', async () => {
  const script = plan()
  for (const fail of ['failure', 'substitute', 'rejected']) {
    const adapter = festivalDriver()
    const { perform } = adapter
    adapter.perform = (event) => {
      if (event.action !== 'play') return perform(event)
      if (fail === 'failure') throw Error('unavailable')
      if (fail === 'substitute') return { ...perform(event), mode: 'server-only' }
      return { ...perform(event), passed: false }
    }
    const run = await runJourney(script, adapter)
    assert.equal(run.passed, false)
    assert.equal(run.steps.at(-1).mode, 'client+server')
    assert.equal(run.coverage.attempted, 3)
    assert.ok(run.checks.every((c) => !c.visitId.endsWith('/watch') || !c.passed))
    assert.equal(run.checks.find((c) => c.name === 'shelf').detail, 'Visit did not run')
  }
})

test('CLI previews match saved plans and deliberately wrong checks exit 1 with a resolvable evidence link', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'festival plans '))
  t.after(() => rmSync(folder, { force: true, recursive: true }))
  const path = join(folder, 'data.json')
  const data = example('definitions')
  const cli = (...extra) =>
    spawnSync(
      process.execPath,
      [
        'lab.mjs',
        '--definitions',
        path,
        '--capabilities',
        'examples/capabilities.json',
        '--reports',
        folder,
        ...extra
      ],
      { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' }
    )
  const campaign = ['--campaign', 'festival', '--user', 'jo']
  writeFileSync(path, JSON.stringify(data))
  const preview = cli(...campaign, '--print')
  assert.deepEqual(JSON.parse(preview.stdout), planJourney(data, caps, { campaign: 'festival', user: 'jo' }))
  const good = cli(...campaign, '--id', 'good', '--runners', '2')
  assert.equal(good.status, 0, good.stderr)
  assert.equal(readFileSync(join(folder, 'good/plan.json'), 'utf8'), preview.stdout)
  assert.equal(cli(...campaign, '--id', 'good').status, 1)
  data.scenarios.premiere.events[1].expect.position = 500
  writeFileSync(path, JSON.stringify(data))
  const bad = cli('--scenario', 'premiere', '--id', 'bad')
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /watch position Unexpected value/)
  const evidence = new URL(bad.stderr.trim().split(' ').at(-1))
  const receipt = JSON.parse(readFileSync(evidence))
  const reading = evidence.hash
    .slice(2)
    .split('/')
    .reduce((obj, key) => obj[key], receipt)
  assert.equal(reading.value, 300)
  assert.equal(receipt.passed, false)
})

test('a duration and queued history use independently bounded readback, occurrence and receipt times', async () => {
  const data = example('definitions')
  data.personas.commuter.habits = []
  const script = planJourney(data, caps, { scenario: 'return' })
  const start = script.events[0].at
  const receivedAt = new Date(Date.parse(start) + 5000).toISOString()
  const occurredAt = new Date(Date.parse(start) - 86400000).toISOString()
  const end = new Date(Date.parse(start) + 390000).toISOString()
  for (const [through, expected] of [
    [end, true],
    [start, false]
  ]) {
    const clock = calendar()
    const run = await runJourney(script, {
      advanceTo: clock.advanceTo,
      readTime: clock.now,
      confirm: ({ actor }) => ({ actor, at: clock.now(), session: 'mobile-1' }),
      async perform({ mode }) {
        await clock.advanceTo(through)
        return {
          mode,
          facts: {
            visible: { value: true, source: 'device', at: end, receivedAt, occurredAt, session: 'mobile-1' }
          },
          snapshots: { shelf: { visible: true } }
        }
      }
    })
    assert.equal(run.passed, expected)
    if (expected) {
      assert.equal(run.observations[0].at, end)
      assert.equal(run.observations[0].occurredAt, occurredAt)
      assert.equal(run.observations[0].receivedAt, receivedAt)
    }
  }
})

test('a failed prerequisite check blocks the dependent action and keeps the original evidence pointer', async () => {
  const data = example('definitions')
  data.personas.commuter.habits = []
  data.scenarios.premiere.events[0].expect.published = false
  const run = await runJourney(plan(data), festivalDriver(), { runners: 2 })
  assert.equal(run.coverage.attempted, 1)
  assert.equal(run.steps[1].attempted, false)
  assert.match(run.steps[1].error, /premiere.*open/)
  assert.equal(run.checks.find((c) => c.name === 'published').evidence, 'run.json#/steps/0/facts/published')
  assert.equal(run.checks.find((c) => c.name === 'position').evidence, 'run.json#/steps/1')
  assert.equal(run.checks.find((c) => c.name === 'shelf').evidence, undefined)
})

test('a server receipt alone cannot count as client evidence even when its value matches', async () => {
  const data = example('definitions')
  data.personas.commuter.habits = []
  const script = planJourney(data, caps, { scenario: 'return' })
  const run = await runJourney(script, {
    advanceTo() {},
    confirm: (event) => event,
    perform: ({ mode, at }) => ({
      mode,
      facts: { visible: { value: true, source: 'server', at } },
      snapshots: { shelf: { visible: true } }
    })
  })
  assert.equal(run.passed, false)
  assert.equal(run.coverage.observed, 0)
  assert.equal(run.steps[0].observed, false)
  assert.equal(run.observations[0].source, 'server')
})
