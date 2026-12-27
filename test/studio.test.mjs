import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { studio } from '../studio.mjs'
import { template, saveRun, attachObservations } from '../index.mjs'

async function serve(t, adapter) {
  const folder = await mkdtemp(join(tmpdir(), 'scenario-lab-test-'))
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
  assert.equal(result.checks, result.passed)
  const root = '/reports/' + result.id + '/'
  assert.deepEqual(await (await get(root + 'plan.json')).json(), draft)
  assert.equal((await get(root + 'replay.html')).status, 200)
  assert.equal((await get(root + 'events.csv')).headers.get('Content-Type'), 'text/csv; charset=utf-8')
  assert.equal((await (await get('/api/runs')).json())[0].id, result.id)
})

test('reports keep failed expectations and attach separate, escaped observations', async (t) => {
  const { get, folder } = await serve(t)
  const draft = { ...template(), days: 2, scope: 'v01' }
  const s = await saveRun(folder, 'single', draft)
  assert.ok(s.checks.some((c) => !c.passed))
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
  assert.equal((await send('/api/verify', { id: 'foo' })).status, 404)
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
  const verify = (id) => send('/api/verify', { id })
  const status = async () => await (await get('/api/adapter')).json()
  assert.equal((await verify('../one')).status, 403)
  assert.equal((await verify('two')).status, 400)
  assert.equal((await send('/api/verify', { id: 'one', host: 'example.invalid' })).status, 403)
  assert.equal((await send('/api/verify', { id: 'one' }, 'http://else.invalid')).status, 403)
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
  assert.equal(current.job.state, 'passed')
  assert.equal((await verify('one')).status, 400)
  assert.equal((await get('/reports/one/observed.html')).status, 200)
})

test('a driver error is sanitized and a result needs independent evidence', async (t) => {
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
    assert.equal((await send('/api/verify', { id })).status, 202)
    let state
    for (let i = 0; i < 50; i++) {
      state = await (await get('/api/adapter')).json()
      if (state.job.state !== 'running') break
    }
    assert.equal(state.job.state, 'failed')
    assert.ok(!JSON.stringify(state).includes('secret'))
  }
})
