import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { calendar, journeyReport, planJourney, reopenCapture, runJourney, saveJourney } from '../index.mjs'

const example = (name) => JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url)))
const capabilities = example('capabilities')
const options = { scenario: 'premiere' }

function script(timing = 'deferred') {
  const data = example('definitions')
  data.personas.commuter.habits = []
  const watch = data.scenarios.premiere.events[1]
  delete watch.captures
  watch.capture = { point: 'paused', timing }
  return { data, watch }
}

function project(timing, mode = 'client+server') {
  const { data, watch } = script(timing)
  watch.route = mode
  const caps = structuredClone(capabilities)
  caps.destinations.player.state.duration = { type: 'number', min: 1 }
  const plan = planJourney(data, caps, options)
  const { visitId, actor, device, session } = plan.events[1]
  const clock = calendar()
  const active = {
    visitId,
    actor,
    device,
    session,
    instance: 'private-process',
    screen: 'player',
    params: { film: 'comet' },
    state: { seconds: 300.4, duration: 400 },
    hasCheckpoint: true,
    checkpoint: 'private-history',
    url: 'https://private.invalid'
  }
  const shots = []
  const driver = {
    advanceTo: clock.advanceTo,
    readTime: clock.now,
    confirm: (event) => ({ ...event, instance: active.instance }),
    perform(event) {
      assert.ok(!('expect' in event || 'screen' in event || 'capture' in event))
      const { mode } = event
      const at = clock.now()
      const source = mode === 'server-only' ? 'server' : 'device'
      const facts =
        event.action === 'publish'
          ? { published: { source, at, value: true } }
          : { position: { source, at, value: 300.4, item: 'comet' } }
      return { mode, facts }
    },
    readLocation: ({ runId }) => ({ ...active, runId, at: clock.now() }),
    captureScreen(identity) {
      shots.push(identity)
      return { file: 'stills/' + active.device + '.png', redacted: true, debug: 'private-key' }
    }
  }
  return { plan, capabilities: caps, driver, active, shots, visitId }
}

test('client captures use the observed state and reviewed files without exporting driver context', async () => {
  const { plan, driver, shots, visitId } = project('immediate')
  const run = await runJourney(plan, driver)
  assert.equal(run.passed, true)
  const { location, at, actor, device, session } = run.steps[1]
  assert.deepEqual(shots, [{ runId: run.runId, visitId, actor, device, session }])
  assert.equal(location.status, 'captured')
  assert.equal(location.screen, 'player')
  assert.deepEqual(location.params, { film: 'comet' })
  assert.deepEqual(location.state, { seconds: 300.4, duration: 400 })
  assert.equal(location.at, at)
  assert.notEqual(location.observedAt, at)
  assert.equal(location.hasCheckpoint, true)
  const report = journeyReport(plan, run)
  const row = report.tables.visits.rows[1]
  assert.equal(row['capture.point'], 'paused')
  assert.equal(row['location.screen'], 'player')
  assert.equal(row.checks.at(-1).evidence, 'run.json#/steps/1/location')
  assert.equal(report.tables.evidence.rows[0].file, 'stills/tv.png')
  assert.doesNotMatch(JSON.stringify({ run, report }), /private/)
})

test('a changed screen, item, position or identity prevents capture even in a reused process', async () => {
  for (const changed of [
    { screen: 'shelf' },
    { params: { film: 'eclipse' } },
    { state: { seconds: 295, duration: 400 } },
    { actor: 'host' },
    { device: 'phone' },
    { session: 'other' },
    { visitId: 'old' }
  ]) {
    const { plan, driver, shots, active } = project('immediate')
    Object.assign(active, changed)
    const run = await runJourney(plan, driver)
    assert.equal(run.steps[1].location.status, 'mismatch')
    assert.equal(run.passed, false)
    assert.deepEqual(shots, [])
  }
})

test('session changes during collection and unreviewed media cannot leave evidence behind', async () => {
  for (const change of [
    () => ({ file: 'private.png', redacted: false }),
    () => ({ file: '../private.png', redacted: true }),
    () => ({ file: 'recording.mp4', redacted: true }),
    () => {
      throw Error('private failure')
    },
    (active) => {
      active.instance = 'changed'
      return { file: 'private.png', redacted: true }
    }
  ]) {
    const { plan, driver, active } = project('immediate')
    driver.captureScreen = () => change(active)
    const run = await runJourney(plan, driver)
    assert.equal(run.passed, false)
    assert.deepEqual(journeyReport(plan, run).tables.evidence.rows, [])
    assert.doesNotMatch(JSON.stringify(run), /private/)
  }
})

test('a delayed reading uses the live simulated clock and rejects stale or undeclared device data', async () => {
  for (const change of ['valid', 'stale', 'extra', 'missing']) {
    const { plan, driver, active, shots } = project('immediate')
    const at = plan.events[1].at
    const later = new Date(Date.parse(at) + 7000).toISOString()
    const perform = driver.perform
    driver.perform = async (event) => {
      if (event.action === 'play') await driver.advanceTo(later)
      return perform(event)
    }
    if (change === 'stale') active.at = at
    if (change === 'extra') active.params.token = 'private-key'
    if (change === 'missing') delete active.state.duration
    const read = driver.readLocation
    driver.readLocation = (identity) => ({ ...read(identity), at: active.at ?? driver.readTime() })
    const run = await runJourney(plan, driver)
    const step = run.steps[1]
    assert.equal(step.at, at)
    assert.equal(step.location.at, change === 'valid' ? later : undefined)
    assert.equal(run.passed, change === 'valid')
    assert.equal(shots.length, change === 'valid' ? 1 : 0)
    assert.doesNotMatch(JSON.stringify(run), /private/)
  }
})

test('disabled capture and server-only visits need no location hooks or screenshot claims', async () => {
  for (const [timing, mode, status] of [
    ['disabled', 'client+server', 'disabled'],
    ['immediate', 'server-only', 'server-only']
  ]) {
    const { plan, driver } = project(timing, mode)
    delete driver.readLocation
    delete driver.captureScreen
    const run = await runJourney(plan, driver)
    assert.equal(run.passed, true)
    assert.equal(run.steps[1].location.status, status)
    assert.ok(!run.checks.some((c) => c.kind === 'capture'))
    assert.deepEqual(journeyReport(plan, run).tables.evidence.rows, [])
  }
})

test('deferred capture verifies the actual item, duration and position on a second compatible device', async () => {
  const { plan, driver, active, shots, visitId, capabilities } = project('deferred', 'hybrid')
  const run = await runJourney(plan, driver)
  assert.equal(run.passed, true)
  assert.equal(plan.events[1].mode, 'client+server')
  assert.equal(run.steps[1].location.status, 'deferred')
  assert.deepEqual(shots, [])
  const original = JSON.stringify(run)
  const input = { plan, run, visitId, capabilities, device: 'phone', session: 'new-phone' }
  Object.assign(active, { device: 'phone', session: 'new-phone', screen: 'shelf' })
  driver.openLocation = (route) => {
    assert.equal(route.state.seconds, 300.4)
    assert.deepEqual(route.params, { film: 'comet' })
    active.screen = 'player'
    return true
  }
  active.state.seconds = 300
  const later = await reopenCapture(input, driver)
  assert.equal(later.provenance, 'recreated')
  assert.equal(later.location.state.seconds, 300)
  assert.equal(later.evidence[0].file, 'stills/phone.png')
  await assert.rejects(reopenCapture({ ...input, device: 'desk' }, driver), /Unsupported device/)
  const restore = () => reopenCapture({ ...input, restore: true }, driver)
  driver.restoreCheckpoint = () => false
  assert.equal((await restore()).location.status, 'checkpoint-unavailable')
  driver.restoreCheckpoint = () => true
  driver.verifyCheckpoint = () => false
  assert.equal((await restore()).location.status, 'checkpoint-unavailable')
  assert.equal(shots.length, 1)
  driver.verifyCheckpoint = () => true
  assert.equal((await restore()).provenance, 'restored')
  active.state.duration = 401
  assert.equal((await restore()).location.status, 'mismatch')
  active.state = { seconds: 280, duration: 400 }
  assert.equal((await restore()).location.status, 'mismatch')
  assert.equal(shots.length, 2)
  assert.equal(JSON.stringify(run), original)
})

test('a wrong target account cannot open a route or restore the sandbox', async () => {
  const { plan, driver, active, visitId, capabilities } = project()
  const run = await runJourney(plan, driver)
  active.actor = 'other'
  const calls = []
  driver.restoreCheckpoint = () => {
    calls.push('restore')
    return true
  }
  driver.verifyCheckpoint = () => true
  driver.openLocation = () => {
    calls.push('open')
    return true
  }
  const target = { plan, run, visitId, capabilities, device: 'tv', session: active.session, restore: true }
  assert.equal((await reopenCapture(target, driver)).location.status, 'mismatch')
  assert.deepEqual(calls, [])
})

test('saved routes are rechecked against current project rules before dispatch', async () => {
  const { plan, driver, active, visitId, capabilities } = project()
  const run = await runJourney(plan, driver)
  const target = { plan, run, visitId, capabilities, device: 'tv', session: active.session }
  const calls = []
  driver.openLocation = (route) => calls.push(route)
  run.steps[1].location.params.path = 'https://private.invalid'
  const invalid = await reopenCapture(target, driver)
  assert.equal(invalid.provenance, 'unverified')
  assert.deepEqual(calls, [])
  delete capabilities.actions.play.points
  await assert.rejects(reopenCapture(target, driver), /capture.point/)
  assert.deepEqual(calls, [])
})

test('repeated visits use separate checkpoint histories and a new clock proves only recreation', async () => {
  const first = project()
  const second = project()
  const { plan, driver, active, visitId, capabilities, shots } = first
  const run = await runJourney(plan, driver)
  const repeated = await runJourney(second.plan, second.driver)
  assert.notEqual(run.runId, repeated.runId)
  const input = { plan, run, visitId, capabilities, device: active.device, session: active.session }
  const original = run.steps[1].location.at
  const later = new Date(Date.parse(original) + 1000).toISOString()
  driver.openLocation = () => true
  driver.restoreCheckpoint = ({ runId }) => runId === run.runId
  driver.verifyCheckpoint = () => true
  await driver.advanceTo(later)
  const historical = await reopenCapture({ ...input, restore: true }, driver)
  assert.equal(historical.location.status, 'mismatch')
  assert.equal(historical.provenance, 'unverified')
  assert.deepEqual(shots, [])
  const recreated = await reopenCapture(input, driver)
  assert.equal(recreated.location.at, later)
  assert.equal(recreated.provenance, 'recreated')
  assert.equal(shots[0].runId, run.runId)
})

test('invalid declarations and editable points fail before dispatch', () => {
  for (const [edit, message] of [
    [(c) => (c.watch.capture.point = 'unknown'), /point.*paused/],
    [(c) => (c.watch.capture.timing = 'always'), /timing.*immediate/],
    [(c) => (c.watch.capture.link = 'https://example.org'), /link.*unsupported/],
    [(c) => (c.watch.params.film = 'file:local'), /alias/],
    [(c) => (c.caps.actions.play.points.paused = 'unknown'), /paused.*player/],
    [(c) => (c.player.devices = ['phone']), /device.*phone/],
    [(c) => (c.player.params = ['label']), /needs a parameter label/],
    [(c) => (c.player.state.seconds.tolerance = -1), /tolerance/],
    [(c) => (c.player.state.seconds.command = true), /command.*unsupported/]
  ]) {
    const { watch, data } = script()
    const caps = structuredClone(capabilities)
    edit({ watch, caps, player: caps.destinations.player })
    assert.throws(() => planJourney(data, caps, options), message)
  }
})

test('CLI previews, stored plans, reports and static exports agree without a device', async (t) => {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), 'location-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'draft.json')
  const cli = (...args) =>
    spawnSync(process.execPath, ['lab.mjs', ...args], {
      cwd: join(import.meta.dirname, '..'),
      encoding: 'utf8'
    })
  const flags = [
    '--scenario',
    'premiere',
    '--definitions',
    file,
    '--capabilities',
    'examples/capabilities.json'
  ]
  const { data, watch } = script('deferred')
  writeFileSync(file, JSON.stringify(data))
  const preview = cli(...flags, '--print')
  assert.deepEqual(JSON.parse(preview.stdout), planJourney(data, capabilities, options))
  const simulate = (id) => cli(...flags, '--id', id, '--reports', folder)
  assert.equal(simulate('demo').status, 0)
  assert.equal(readFileSync(join(folder, 'demo/plan.json'), 'utf8'), preview.stdout)
  const report = JSON.parse(cli('--report', join(folder, 'demo')).stdout)
  assert.equal(report.tables.visits.rows[1]['location.status'], 'deferred')
  assert.equal(report.tables.visits.rows[1].source, 'fixture')
  watch.capture.timing = 'immediate'
  writeFileSync(file, JSON.stringify(data))
  const attempt = simulate('missing')
  assert.equal(attempt.status, 1)
  assert.match(attempt.stderr, /paused unavailable .*#\/steps\/1\/location/)
  const { plan, driver } = project('deferred')
  const run = await runJourney(plan, driver)
  await saveJourney(folder, 'observed', plan, run)
  const page = cli('--report', join(folder, 'observed'), '--html')
  assert.equal(page.status, 0, page.stderr)
  assert.match(page.stdout, /location.screen.*player/)
  assert.doesNotMatch(page.stdout, /private-|private\.invalid|openLocation|restoreCheckpoint|hasCheckpoint/)
})
