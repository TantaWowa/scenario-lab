import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { realpath, mkdtemp, rm, readFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { studio } from '../studio.mjs'
import { template, saveRun, attachObservations, liveReport } from '../index.mjs'

async function serve(t, adapter) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'scenario-lab-test-')))
  const server = studio({ folder, adapter })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    await rm(folder, { recursive: true, force: true })
  })
  const url = 'http://127.0.0.1:' + server.address().port
  const get = (path) => fetch(url + path)
  const send = (path, input, origin = url) =>
    fetch(url + path, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(input)
    })
  return { folder, get, send }
}

test('editor serves only local assets and reports, and accepts same-origin writes', async (t) => {
  const { get, send } = await serve(t)
  assert.equal((await get('/')).status, 200)
  for (const path of [
    '/.git/config',
    '/.local/catalog.json',
    '/reports/foo/token.json',
    '/reports/%2e%2e%2fplan/plan.json',
    '/api/template/unknown',
    '/api/target'
  ])
    assert.equal((await get(path)).status, 404)
  const draft = await (await get('/api/template/lantern')).json()
  assert.deepEqual(draft, template())
  assert.equal((await send('/api/runs', draft, 'http://evil.invalid')).status, 403)
  assert.equal((await send('/api/runs', { ...draft, days: -1 })).status, 400)
  assert.equal((await send('/api/runs', { ...draft, scope: 'missing' })).status, 400)
  assert.equal((await send('/api/validate', draft)).status, 200)
  assert.deepEqual(await (await get('/api/runs')).json(), [])
  const created = await send('/api/runs', draft)
  assert.equal(created.status, 201)
  const result = await created.json()
  assert.ok(!('checks' in result))
  const root = '/reports/' + result.id + '/'
  assert.deepEqual(await (await get(root + 'plan.json')).json(), draft)
  assert.equal((await get(root + 'replay.html')).status, 200)
  assert.equal((await get(root + 'events.csv')).headers.get('Content-Type'), 'text/csv; charset=utf-8')
  assert.equal((await (await get('/api/runs')).json())[0].id, result.id)
})

test('reports attach separate, escaped observations', async (t) => {
  const { get, folder } = await serve(t)
  const draft = { ...template(), days: 2, scope: 'v01' }
  const s = await saveRun(folder, 'single', draft)
  assert.ok(s.omitted.length)
  const report = join(folder, 'single')
  const original = await readFile(join(report, 'run.json'), 'utf8')
  await assert.rejects(saveRun(folder, 'single', draft), /already exists/)
  await assert.rejects(saveRun(folder, '../bad', draft), /run ID/)
  await attachObservations(report, {
    title: 'Edge result',
    scope: 'Single actor',
    sections: [{ label: 'Actuals', description: '<script>wrong()</script>' }]
  })
  assert.equal((await (await get('/api/runs')).json())[0].observed, 'Edge result')
  const page = await (await get('/reports/single/observed.html')).text()
  assert.ok(!page.includes('<script>'))
  assert.equal(await readFile(join(report, 'run.json'), 'utf8'), original)
  await attachObservations(report, {
    title: 'Check the response',
    scope: 'One actor',
    sections: [{ label: 'Results', findings: [{ name: 'Older position', passed: false }] }]
  })
  assert.equal((await (await get('/api/runs')).json())[0].observedState, 'review')
  for (const name of ['replay.html', 'summary.html']) {
    const html = await (await get('/reports/single/' + name)).text()
    assert.equal(html.split('href="observed.html"').length, 2)
    assert.ok(html.includes('Review differences'))
  }
})

test('no verification endpoint is available by default', async (t) => {
  const { get, send } = await serve(t)
  assert.equal(await (await get('/api/adapter')).json(), null)
  assert.equal((await send('/api/replay', { id: 'foo' })).status, 404)
})

test('only a registered local adapter can verify saved runs, serially', async (t) => {
  const gate = Promise.withResolvers()
  const called = []
  const adapter = {
    project: 'lantern',
    name: 'Fixture',
    async run(id, progress) {
      called.push(id)
      progress(1)
      await gate.promise
      await attachObservations(join(folder, id), {
        title: 'Independent check',
        scope: 'Local store',
        sections: []
      })
      return true
    }
  }
  const { folder, get, send } = await serve(t, adapter)
  await saveRun(folder, 'one', template())
  await saveRun(folder, 'two', template('workshop'))
  const verify = (id) => send('/api/replay', { id })
  const status = async () => await (await get('/api/adapter')).json()
  assert.equal((await verify('../one')).status, 403)
  assert.equal((await verify('two')).status, 400)
  assert.equal((await send('/api/replay', { id: 'one', host: 'example.invalid' })).status, 403)
  assert.equal((await send('/api/replay', { id: 'one' }, 'http://else.invalid')).status, 403)
  const attempts = await Promise.all([verify('one'), verify('one')])
  assert.deepEqual(attempts.map((r) => r.status).sort(), [202, 400])
  assert.equal((await status()).job.day, 1)
  assert.deepEqual(called, ['one'])
  gate.resolve()
  let current
  for (let i = 0; i < 50; i++) {
    current = await status()
    if (current.job.state !== 'running') break
  }
  assert.equal(current.job.state, 'finished')
  assert.equal((await verify('one')).status, 400)
  assert.equal((await get('/reports/one/observed.html')).status, 200)
})

test('a driver error is sanitized and no observations are required', async (t) => {
  const adapter = {
    name: 'Local',
    project: 'lantern',
    run(id) {
      if (id === 'broken') throw Error('secret')
      return true
    }
  }
  const { folder, get, send } = await serve(t, adapter)
  for (const id of ['broken', 'missing']) {
    await saveRun(folder, id, template())
    assert.equal((await send('/api/replay', { id })).status, 202)
    let state
    for (let i = 0; i < 50; i++) {
      state = await (await get('/api/adapter')).json()
      if (state.job.state !== 'running') break
    }
    assert.equal(state.job.state, id === 'broken' ? 'failed' : 'finished')
    assert.ok(!JSON.stringify(state).includes('secret'))
  }
})

test('live activity is available during a run and exports private text as data', async t => {
  const { folder, get } = await serve(t)
  const run = join(folder, 'run')
  await mkdir(run)
  const state = { run: { running: true, id: 'run', seed: 64 }, summary: { planned: 1, attempted: 1 }, visits: [{ actor: '</script><script>actor()' }] }
  assert.equal((await get('/live')).status, 200)
  await liveReport(run, state)
  assert.deepEqual(await (await get('/api/live')).json(), state)
  await liveReport(run, { ...state, run: { ...state.run, running: false } })
  assert.equal((await (await get('/api/live')).json()).run.running, false)
  const html = await readFile(join(run, 'report.html'), 'utf8')
  assert.ok(!html.includes(state.visits[0].actor))
  const [saved] = await (await get('/api/live/runs')).json()
  assert.equal(saved.seed, 64)
  assert.equal((await (await get('/api/live/' + saved.id)).json()).visits[0].actor, state.visits[0].actor)
})

test('overlapping live snapshots leave the last activity and its completed report intact', async t => {
  const { folder, get } = await serve(t)
  const run = join(folder, 'overlap')
  await mkdir(run)
  const snapshots = [1, 2, 3].map(attempted => ({
    run: { id: 'overlap', running: attempted < 3 }, summary: { planned: 3, attempted }, visits: []
  }))
  await Promise.all(snapshots.map(snapshot => liveReport(run, snapshot)))
  for (const path of ['/api/live', '/api/live/overlap'])
    assert.deepEqual(await (await get(path)).json(), snapshots.at(-1))
  assert.ok((await readFile(join(run, 'report.html'), 'utf8')).includes('"attempted":3'))
})

test('a connected app can save and launch its preview without a simulation template or replay hook', async t => {
  const controls = { name: 'Journal' }
  const launched = Promise.withResolvers()
  const { send, get } = await serve(t, {
    project: 'journal', name: 'Journal', controls,
    async save({ name }) {
      if (!name) throw Error('Enter a name')
      controls.name = name
      return controls
    },
    plan: ({ seed }) => ({ seed }),
    preview: plan => plan,
    launch: plan => launched.resolve(plan)
  })
  assert.equal((await send('/api/replay', { id: 'one' })).status, 404)
  assert.equal((await send('/api/live/save', {})).status, 400)
  const updated = { name: 'Private journal' }
  assert.deepEqual(await (await send('/api/live/save', updated)).json(), updated)
  assert.deepEqual(await (await get('/api/controls')).json(), updated)
  const { previewId } = await (await send('/api/live/preview', { seed: 18, runs: 1 })).json()
  assert.equal((await send('/api/live/start', { previewId })).status, 200)
  assert.deepEqual(await launched.promise, { seed: 18 })
})

test('an interrupted runner saves the last live activity and leaves other runs alone', async t => {
  const state = {
    run: { running: true, elapsed: 209000, seed: 316 },
    summary: { planned: 3, attempted: 1 }, visits: [{ actor: 'alice', attempted: true }]
  }
  const { folder, get, send } = await serve(t, {
    project: 'lantern', name: 'Local', run() {}, controls: {},
    plan: settings => settings, preview: plan => plan,
    async launch({ seed }, settings, signal, progress) {
      progress('run-' + seed)
      if (seed === 316) {
        const dir = join(folder, 'run-316')
        await mkdir(dir)
        await liveReport(dir, state)
      }
      throw Error('private runner error')
    }
  })
  const read = async path => (await get('/api/' + path)).json()
  for (const seed of [316, 317]) {
    const { previewId } = await (await send('/api/live/preview', { runs: 1, seed })).json()
    await send('/api/live/start', { previewId })
    let job
    for (let i = 0; i < 50; i++) {
      job = (await read('adapter')).job
      if (job.state !== 'running') break
    }
    assert.equal(job.state, 'failed')
    assert.ok(!job.error.includes('private'))
    const current = await read('live')
    assert.deepEqual(current.run, { ...state.run, id: 'run-316', interrupted: true, running: false })
    assert.deepEqual(current.visits, state.visits)
    assert.deepEqual(await read('live/run-316'), current)
    const runs = await read('live/runs')
    assert.equal(runs.length, 1)
    assert.equal(runs[0].interrupted, true)
  }
})

test('handing a paused visit to another operator keeps its device, cutoff and pending action', async t => {
  const visit = { visitId: '7', name: 'Simulator', operator: 'agent', phase: 'before', until: Date.now() + 60000 }
  let transfers, resumed = 0
  const { send, get } = await serve(t, {
    project: 'lantern', name: 'Local', run() {}, controls: {},
    plan: () => ({}), preview: plan => plan,
    async launch(plan, settings, signal, progress, pause) {
      progress('run-1')
      await new Promise(resolve => pause(visit, resolve, changes => { transfers = changes }))
      resumed++
    }
  })
  const { previewId } = await (await send('/api/live/preview', { seed: 1, runs: 1 })).json()
  await send('/api/live/start', { previewId })
  const target = { id: 'run-1', visitId: '7' }
  const transfer = body => send('/api/live/transfer', { ...target, ...body })
  assert.equal((await transfer({ operator: 'human', visitId: '8' })).status, 400)
  assert.equal((await transfer({ operator: 'other' })).status, 400)
  for (const operator of ['human', 'human', 'agent']) {
    assert.equal((await transfer({ operator })).status, 200)
    const { job } = await (await get('/api/adapter')).json()
    assert.deepEqual(job.manual, { ...visit, operator, transfers })
  }
  assert.deepEqual(transfers.map(t => t.operator), ['human', 'agent'])
  assert.equal(resumed, 0)
  assert.equal((await send('/api/live/resume', target)).status, 200)
  assert.equal(resumed, 1)
  assert.equal((await transfer({ operator: 'human' })).status, 400)
  assert.equal((await send('/api/live/resume', target)).status, 400)
})

test('preview leaves devices idle and stopping a batch prevents the next seed from launching', async t => {
  const seeds = []
  const { send, get } = await serve(t, {
    project: 'lantern', name: 'Local', run() {}, controls: {},
    plan: ({ seed }) => ({ seed, marker: Symbol() }),
    preview(plan) {
      this.prepared ??= new Set()
      this.prepared.add(plan.marker)
      return { seed: plan.seed }
    },
    async launch({ seed, marker }, settings, signal, progress) {
      if (seed === 41) assert.ok(this.prepared.has(marker))
      seeds.push(seed)
      progress('run-' + seed)
      if (seed === 42) await once(signal, 'abort')
    }
  })
  const options = { seed: 41, runs: 3 }
  const { previewId, seed } = await (await send('/api/live/preview', options)).json()
  assert.equal(seed, 41)
  assert.ok(previewId)
  assert.equal((await (await send('/api/live/preview', { previewId, index: 1 })).json()).seed, 42)
  assert.equal((await send('/api/live/start', { previewId: 'stale' })).status, 400)
  assert.deepEqual(seeds, [])
  assert.equal((await send('/api/live/start', { previewId }, 'https://external.invalid')).status, 403)
  assert.equal((await send('/api/live/start', { previewId })).status, 200)
  assert.equal((await send('/api/live/start', { previewId })).status, 400)
  await send('/api/live/stop', {})
  const { job } = await (await get('/api/adapter')).json()
  assert.equal(job.state, 'stopped')
  assert.equal(job.id, 'run-42')
  assert.deepEqual(seeds, [41, 42])
})
