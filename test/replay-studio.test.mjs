import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { journeyReport, planJourney, runJourney, saveJourney } from '../index.mjs'
import { studio } from '../studio.mjs'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg=='
const example = async name => JSON.parse(await readFile(new URL('../examples/' + name + '.json', import.meta.url)))

async function project(t, timing = 'deferred', mode = 'client+server') {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'revisit-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const data = await example('definitions')
  const rules = await example('capabilities')
  const capabilities = join(root, 'capabilities.json')
  const definitions = join(root, 'definitions.json')
  const folder = join(root, 'reports')
  data.personas.commuter.habits = []
  const play = data.scenarios.premiere.events[1]
  delete play.captures
  play.capture = { point: 'paused', timing }
  play.route = mode
  play.expect = { position: 400 }
  rules.destinations.player.state.duration = { type: 'integer', min: 1 }
  await writeFile(definitions, JSON.stringify(data))
  await writeFile(capabilities, JSON.stringify(rules))
  const plan = planJourney(data, rules, { scenario: 'premiere' })
  let at
  const observed = { screen: 'player', params: { film: 'comet' }, state: { seconds: 300, duration: 400 } }
  const driver = {
    advanceTo(time) { at = time },
    readTime: () => at,
    perform: ({ mode, action, device }) => ({
      mode, session: 'private-source-' + device, instance: 'private-instance',
      facts: action === 'publish' ? { published: { value: true, source: 'server', at } } :
        { position: { value: 300, source: mode === 'server-only' ? 'server' : 'device', at } }
    }),
    readLocation: identity => ({
      ...observed, ...identity, at, instance: 'private-instance', hasCheckpoint: true
    })
  }
  const run = await runJourney(plan, driver)
  await saveJourney(root, 'first', plan, run)
  const other = await runJourney(plan, driver)
  await saveJourney(root, 'second', plan, other)
  const runs = ['first', 'second'].map(name => join(root, name))
  const bytes = () => Promise.all(['plan.json', 'run.json'].map(name => readFile(join(runs[0], name))))
  const original = await bytes()
  const source = { dataset: 0, runId: run.runId, visitId: plan.events[1].visitId }
  const request = { ...source, device: 'phone', restore: false, capture: true }
  const calls = []
  const replayDriver = {
    targets(identity) {
      calls.push('targets')
      assert.deepEqual(identity, { runId: run.runId, visitId: source.visitId, actor: 'guest', sourceDevice: 'tv' })
      return [
        { device: 'tv', session: 'private-tv', hasCheckpoint: true },
        { device: 'phone', session: 'private-phone' },
        { device: 'desk', session: 'private-desk' }
      ]
    },
    readTime: () => at,
    readLocation(identity, { sampleId }) {
      calls.push('read')
      return { ...driver.readLocation(identity), sampleId }
    },
    openLocation() { calls.push('open'); return true },
    restoreCheckpoint() { calls.push('restore'); return true },
    verifyCheckpoint() { calls.push('verify'); return true },
    async captureScreen(identity, { folder }) {
      calls.push('capture')
      await writeFile(join(folder, 'screen.png'), Buffer.from(png, 'base64'))
      return { file: 'screen.png', redacted: true }
    }
  }
  async function start(options = { runs, capabilities, folder, replayDriver }) {
    const server = studio(options)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => new Promise(resolve => server.close(resolve)))
    const origin = 'http://127.0.0.1:' + server.address().port
    const post = async (action, body, from = origin) => {
      const path = action.includes('/') ? action : 'report/' + action
      const res = await fetch(origin + '/api/' + path, {
        method: 'POST', headers: { origin: from, 'content-type': 'application/json' }, body: JSON.stringify(body)
      })
      if (!res.ok) throw Error(res.status + ' ' + (await res.json()).error)
      return action === 'export' ? res.text() : res.json()
    }
    if (options.runs) await post('open', { dataset: 0 })
    return { post, origin }
  }
  return { ...await start(), start, source, request, folder, definitions, capabilities, runs, driver, replayDriver,
    calls, unchanged: async () => assert.deepEqual(await bytes(), original) }
}

test('recorded visits open locally and later evidence survives a restart without changing original facts', async t => {
  const { post, request, source, calls, start, unchanged } = await project(t)
  const original = await post('open', { dataset: 0 })
  assert.equal(original.report.summary.recorded, 2)
  const info = await post('targets', source)
  assert.deepEqual(info.devices, [{ device: 'phone', checkpoint: false }, { device: 'tv', checkpoint: true }])
  assert.deepEqual(info.state, { seconds: 300, duration: 400 })
  assert.deepEqual(info.params, { film: 'comet' })
  const opened = await post('reopen', { ...request, capture: false })
  assert.equal(opened.status, 'reopened')
  assert.equal(opened.provenance, 'recreated')
  assert.ok(!opened.image && !calls.includes('capture'))
  const saved = await post('reopen', request)
  assert.equal(saved.image, 'data:image/png;base64,' + png)
  assert.equal(saved.device, 'phone')
  assert.equal(saved.sourceDevice, 'tv')
  assert.equal(saved.visitId, source.visitId)
  assert.ok(Date.parse(saved.at))
  assert.deepEqual(calls.slice(-5), ['read', 'open', 'read', 'capture', 'read'])
  const restored = await post('reopen', { ...request, device: 'tv', restore: true })
  assert.equal(restored.provenance, 'restored')
  assert.deepEqual(calls.slice(-9), ['read', 'restore', 'read', 'open', 'read', 'verify', 'capture', 'read', 'verify'])
  const reopened = await start()
  const after = await reopened.post('open', { dataset: 0 })
  assert.deepEqual(after.report, original.report)
  assert.deepEqual(after.later, [opened, saved, restored])
  const html = await reopened.post('export', { dataset: 0 })
  assert.match(html, /data:image\/png;base64/)
  assert.doesNotMatch(html, /private-|\/api\/|sampleId|hasCheckpoint|replayDriver|report-replay|openLocation|restoreCheckpoint/)
  await unchanged()
})

test('saved session filters keep the same results before and after an anonymized export', async t => {
  const { post, runs } = await project(t)
  const [plan, run] = await Promise.all(['plan.json', 'run.json'].map(async name =>
    JSON.parse(await readFile(join(runs[0], name)))))
  const filters = [{ field: 'session', op: 'eq', value: 'private-source-tv' }]
  const definition = { views: [
    { id: 'onTV', kind: 'count', filters },
    { id: 'bySession', kind: 'breakdown', groupBy: ['session'], filters: [
      { field: 'session', op: 'in', value: ['private-source-tv', 'private-missing'] }
    ] },
    { id: 'sources', kind: 'count', sources: [{ table: 'visits', filters }] },
    { id: 'identity', kind: 'comparison', expected: 'session', actual: 'session', filters }
  ] }
  const counts = views => views.slice(0, definition.views.length).map(view => view.groups[0]?.value)
  const expected = counts(journeyReport(plan, run, definition).views)
  assert.deepEqual(expected, [1, 1, 1, 1])
  const data = { dataset: 0, definition }
  assert.deepEqual(counts((await post('open', data)).report.views), expected)
  const html = await post('export', data)
  assert.doesNotMatch(html, /private-/)
  const { report } = JSON.parse(html.match(/id="snapshot" type="application\/json">(.+?)<\/script>/s)[1])
  assert.deepEqual(counts(report.views), expected)
  const alias = report.tables.visits.rows[1].session
  assert.equal(report.views[1].groups[0].by.session, alias)
  assert.equal(report.views[3].groups[0].comparisons[0].expected, alias)
  assert.deepEqual(counts((await post('preview', data)).views), expected)
})

test('forged targets, other runs, expired sessions, lost checkpoints and changed content cannot operate a device', async t => {
  const { request, post, calls, replayDriver, unchanged, source, runs } = await project(t)
  await assert.rejects(post('reopen', request, 'https://external.invalid'), /403/)
  await post('open', { dataset: 1 })
  for (const patch of [{ dataset: 1 }, { runId: 'old' }, { visitId: 'other' }, { device: 'desk' },
    { session: 'another' }, { screen: 'anything' }, { actor: 'guest' }, { capture: 'yes' }])
    await assert.rejects(post('reopen', { ...request, ...patch }), /400/)
  const other = await post('open', { dataset: 1 })
  assert.equal(other.later, undefined)
  const missing = await post('reopen', { ...request, restore: true })
  assert.equal(missing.status, 'checkpoint-unavailable')
  for (const issue of ['device-unavailable', 'session-expired', 'content-unavailable']) {
    replayDriver.targets = () => [{ device: 'phone', issue }]
    const info = await post('targets', source)
    assert.equal(info.devices[0].issue, issue)
    const result = await post('reopen', request)
    assert.equal(result.status, issue)
    assert.equal(result.provenance, 'unverified')
    assert.equal(result.image, undefined)
  }
  assert.ok(calls.every(call => call === 'targets'))
  await unchanged()
  await writeFile(join(runs[0], 'run.json'), await readFile(join(runs[1], 'run.json')))
  await assert.rejects(post('reopen', request), /original run changed/)
})

test('missing, unreviewed or invalid screenshots never become later evidence', async t => {
  const { request, post, replayDriver, unchanged } = await project(t)
  for (const file of ['gone.png', 'bad.png', '../unexpected.png', 'unreviewed.png']) {
    replayDriver.captureScreen = async (identity, { folder }) => {
      if (file === 'bad.png') await writeFile(join(folder, file), 'private-media')
      return { file, redacted: file !== 'unreviewed.png' }
    }
    const result = await post('reopen', request)
    assert.equal(result.status, 'unavailable')
    assert.ok(!result.image)
  }
  assert.doesNotMatch(await post('export', { dataset: 0 }), /private-media|data:image\/png;base64/)
  await unchanged()
})

test('an echo, a stale read or a different destination never counts as a verified capture', async t => {
  const { request, post, calls, replayDriver, unchanged } = await project(t)
  const read = replayDriver.readLocation
  for (const changed of [
    { sampleId: undefined }, { instance: '' }, { sampleId: 'cached' }, { device: 'tv' },
    { session: 'wrong' }, { actor: 'another' }, { visitId: 'other' }, { runId: 'other' },
    { screen: 'shelf' }, { params: { film: 'mars' } }, { state: { seconds: 180, duration: 400 } },
    { state: { seconds: 300, duration: 405 } }, { at: '2030-01-01T00:00:00.000Z' }
  ]) {
    let count = 0
    replayDriver.readLocation = (...args) => ({ ...read(...args), ...(++count === 2 && changed) })
    const result = await post('reopen', request)
    assert.equal(result.provenance, 'unverified')
    assert.ok(!result.image)
  }
  assert.ok(!calls.includes('capture'))
  for (const changed of [{ instance: 'new' }, { actor: 'other' }, { params: { film: 'another' } }]) {
    let count = 0
    replayDriver.readLocation = (...args) => ({ ...read(...args), ...(++count === 3 && changed) })
    const result = await post('reopen', request)
    assert.equal(result.status, 'mismatch')
    assert.ok(!result.image)
  }
  assert.ok(calls.includes('capture'))
  assert.doesNotMatch(await post('export', { dataset: 0 }), /data:image\/png;base64/)
  await unchanged()
})

test('server and disabled visits cannot inspect or reopen a client', async t => {
  for (const args of [['disabled'], ['deferred', 'server-only']]) {
    const { source, request, calls, post } = await project(t, ...args)
    await assert.rejects(post('targets', source), /400/)
    await assert.rejects(post('reopen', request), /400/)
    assert.deepEqual(calls, [])
  }
})

test('immediate images share the run with private media and never carry unrelated files', async t => {
  const { start, driver, folder, definitions, capabilities } = await project(t, 'immediate')
  const { post, origin } = await start({
    folder, definitions, capabilities,
    createDriver: (plan, stage) => ({
      ...driver,
      async perform(event) {
        const result = driver.perform(event)
        if (event.action !== 'play') return result
        await writeFile(join(stage.folder, 'clip.mp4'), 'local recording')
        return { ...result, evidence: [{ file: 'clip.mp4' }] }
      },
      async captureScreen() {
        await writeFile(join(stage.folder, 'reviewed.png'), Buffer.from(png, 'base64'))
        await writeFile(join(stage.folder, 'private.png'), Buffer.from(png, 'base64'))
        return { file: 'reviewed.png', redacted: true }
      }
    })
  })
  const { revision, definitions: data } = await (await fetch(origin + '/api/journey')).json()
  const { id, run } = await post('journey/run', { revision, definitions: data, options: { scenario: 'premiere' } })
  assert.equal(run.steps[1].location.status, 'captured')
  assert.equal(await readFile(join(folder, id, 'clip.mp4'), 'utf8'), 'local recording')
  const result = await post('open', { dataset: 0 })
  assert.deepEqual(result.media, { 'reviewed.png': 'data:image/png;base64,' + png })
  assert.doesNotMatch(await post('export', { dataset: 0 }), /clip\.mp4|local recording/)
  await assert.rejects(readFile(join(folder, id, 'private.png')), { code: 'ENOENT' })
})
