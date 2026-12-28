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
  assert.deepEqual(parallel.observations, serial.observations)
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

test('a failed TV pause cannot block the following phone visit, even with a declared dependency', async () => {
  const events = ['tv', 'phone'].map((device, i) => ({
    actor: 'viewer', visitId: device, device, action: i ? 'open' : 'pause', at: '2027-01-01T00:00:00Z',
    dependsOn: i ? ['tv'] : [], expect: { saved: true }
  }))
  const calls = []
  const run = await runJourney({ actors: { viewer: {} }, events }, {
    perform(event) {
      calls.push(event.device)
      if (event.device === 'tv') throw Error('private')
      return { facts: { saved: false } }
    }
  })
  assert.deepEqual(calls, ['tv', 'phone'])
  assert.equal(run.steps[0].error, 'Action failed')
  assert.equal(run.steps[1].facts.saved, false)
  assert.ok(!('checks' in run || 'passed' in run))
})

test('CLI previews match saved plans and legacy expectations have no effect', (t) => {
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
  data.scenarios.premiere.events[1].expect = { position: 500 }
  writeFileSync(path, JSON.stringify(data))
  const bad = cli('--scenario', 'premiere', '--id', 'bad')
  assert.equal(bad.status, 0)
  const run = JSON.parse(readFileSync(join(folder, 'bad/run.json')))
  assert.equal(run.observations.find(r => r.name === 'position').value, 300)
  assert.ok(!('checks' in run))
})
