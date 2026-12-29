import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, link, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { studio } from '../studio.mjs'
import { festivalDriver } from '../examples/festival.mjs'

import { deviceCaptures, journeyReport, planJourney } from '../index.mjs'

async function project(t, createDriver, plan) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'studio-'))
  const definitions = join(root, 'definitions.json')
  const capabilities = join(root, 'capabilities.json')
  const folder = join(root, 'runs')
  await copyFile(new URL('../examples/definitions.json', import.meta.url), definitions)
  await copyFile(new URL('../examples/capabilities.json', import.meta.url), capabilities)
  const server = studio({ definitions, capabilities, folder, createDriver, plan })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = path => fetch(origin + path)
  const open = async () => (await get('/api/journey')).json()
  const send = (path, data, from = origin) => fetch(origin + '/api/journey/' + path, {
    method: 'POST',
    headers: { origin: from, 'content-type': 'application/json' },
    body: JSON.stringify(data)
  })
  const initial = await open()
  const draft = { definitions: initial.definitions, revision: initial.revision, options: { campaign: 'festival' } }
  return { root, definitions, capabilities, folder, draft, get, open, send }
}

test('project changes round-trip and produce the exact CLI preview, plan and linked receipts', async t => {
  const { definitions, capabilities, folder, draft, get, open, send } = await project(t)
  const before = await readFile(capabilities)
  Object.assign(draft.definitions.campaigns.festival, { days: 120, seed: 72 })
  draft.options.user = 'jo'
  draft.options.route = 'hybrid'
  draft.options.model = 'intent'
  const generated = { ...draft, options: { source: 'commuter', seed: 72, count: 5 } }
  const people = await (await send('generate', generated)).json()
  assert.equal(Object.keys(people).length, 5)
  assert.deepEqual(await (await send('generate', generated)).json(), people)
  assert.notEqual(people['commuter-1'].habits[0].time, people['commuter-2'].habits[0].time)
  Object.assign(draft.definitions.personas, people)
  assert.equal((await send('run', draft)).status, 400)
  const saved = await (await send('save', draft)).json()
  const reopened = await open()
  assert.deepEqual(reopened.definitions, draft.definitions)
  assert.deepEqual(await readFile(capabilities), before)
  assert.equal(reopened.revision, saved.revision)
  assert.notEqual(saved.revision, draft.revision)
  draft.revision = saved.revision
  const cli = execFileSync(process.execPath, ['lab.mjs', '--definitions', definitions, '--capabilities', capabilities,
    '--campaign', 'festival', '--user', 'jo', '--route', 'hybrid', '--model', 'intent', '--print'])
  assert.deepEqual(await (await send('preview', draft)).json(), JSON.parse(cli))
  const result = await send('run', draft)
  assert.equal(result.status, 201)
  const { id, run } = await result.json()
  assert.equal(run.fixture, true)
  assert.ok(run.coverage.observed === run.coverage.planned)
  assert.deepEqual(await readFile(join(folder, id, 'plan.json')), cli)
  assert.deepEqual(await (await get('/reports/' + id + '/run.json')).json(), run)
  assert.equal((await get('/report')).status, 200)
  assert.deepEqual((await (await get('/api/report')).json()).datasets, [id])
  const position = run.observations.find(c => c.name === 'position')
  assert.equal(position.value, 300)
  assert.match(position.evidence, /^run.json#\/steps\/\d+\/facts\/position$/)
  draft.options = { scenario: 'premiere' }
  draft.definitions.scenarios.premiere.events[1].expect = { position: 900 }
  draft.revision = (await (await send('save', draft)).json()).revision
  const failed = await (await send('run', draft)).json()
  assert.equal(failed.run.observations.find(c => c.name === 'position').value, 300)
})

test('validation, stale snapshots and two racing saves preserve external edits', async t => {
  const { root, definitions, capabilities, draft, send, open } = await project(t)
  const before = await readFile(definitions)
  const bad = structuredClone(draft)
  bad.definitions.scenarios.premiere.events[1].params.seconds = 0
  for (const path of ['preview', 'save', 'run']) {
    const response = await send(path, bad)
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /seconds must be at least 1/)
  }
  assert.deepEqual(await readFile(definitions), before)
  draft.definitions.personas.commuter.goal = 'Review the schedule'
  const second = structuredClone(draft)
  second.definitions.personas.commuter.goal = 'Watch the premiere'
  const saves = await Promise.all([send('save', draft), send('save', second)])
  assert.deepEqual(saves.map(s => s.status).sort(), [200, 409])
  const winner = saves[0].ok ? draft : second
  assert.deepEqual((await open()).definitions, winner.definitions)
  assert.deepEqual((await readdir(root)).sort(), ['capabilities.json', 'definitions.json'])
  draft.revision = (await open()).revision
  await writeFile(capabilities, (await readFile(capabilities, 'utf8')) + '\n')
  for (const path of ['save', 'run']) assert.equal((await send(path, draft)).status, 409)
  draft.revision = (await open()).revision
  const other = (await readFile(definitions, 'utf8')) + '\n'
  await writeFile(definitions, other)
  assert.equal((await send('save', draft)).status, 409)
  assert.equal(await readFile(definitions, 'utf8'), other)
})

test('only local data, regular project files and server-selected receipt paths are accepted', async t => {
  const { draft, root, folder, get, send, definitions } = await project(t)
  assert.throws(() => studio({ definitions }), /capabilities/)
  assert.equal((await send('save', draft, 'http://other.invalid')).status, 403)
  for (const path of ['/api/projects', '/api/template/lantern', '/reports/not-mine/run.json', '/definitions.json'])
    assert.equal((await get(path)).status, 404)
  for (const field of ['path', 'folder', 'command', 'driver', 'capabilities']) {
    assert.equal((await send('save', { ...draft, [field]: '../../untouched' })).status, 400)
    assert.equal((await send('run', { ...draft, options: { ...draft.options, [field]: 'oops' } })).status, 400)
  }
  await symlink(root, folder, 'dir')
  assert.equal((await send('run', draft)).status, 400)
  const outside = join(root, 'unrelated.json')
  await copyFile(definitions, outside)
  const before = await readFile(outside)
  await rm(definitions)
  await symlink(outside, definitions)
  assert.equal((await get('/api/journey')).status, 400)
  assert.equal((await send('save', draft)).status, 400)
  assert.deepEqual(await readFile(outside), before)
})

test('custom projects can preview without a driver and run serially with a trusted factory', async t => {
  const prepare = async project => {
    for (const file of [project.definitions, project.capabilities]) {
      const data = JSON.parse(await readFile(file, 'utf8'))
      data.project = 'festival'
      await writeFile(file, JSON.stringify(data))
    }
    const { definitions, revision } = await project.open()
    return { definitions, revision, options: { scenario: 'premiere' } }
  }
  const readonly = await project(t)
  const draft = await prepare(readonly)
  assert.equal((await readonly.open()).driver, null)
  assert.equal((await readonly.send('preview', draft)).status, 200)
  assert.equal((await readonly.send('run', draft)).status, 400)
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const linked = await project(t, async plan => {
    started.resolve(plan)
    await release.promise
    return festivalDriver()
  })
  const input = await prepare(linked)
  const run = linked.send('run', input)
  const plan = await started.promise
  try {
    assert.equal(plan.project, 'festival')
    assert.ok(plan.events.every(event => !('expect' in event)))
    assert.equal((await linked.send('run', input)).status, 400)
  } finally {
    release.resolve()
  }
  assert.ok((await (await run).json()).run.coverage.attempted)
})

test('Studio runs exactly the previewed project plan and refuses stale selections', async t => {
  let n = 0
  const { draft, folder, send } = await project(t, festivalDriver, (...args) => ({
    ...planJourney(...args), name: 'Draft ' + ++n
  }))
  const first = await send('preview', draft)
  const second = await send('preview', draft)
  const previewId = second.headers.get('X-Scenario-Preview')
  assert.ok(previewId)
  assert.equal((await send('run', { ...draft, previewId: first.headers.get('X-Scenario-Preview') })).status, 400)
  assert.equal((await send('run', { ...draft, previewId, options: { scenario: 'premiere' } })).status, 400)
  const { id } = await (await send('run', { ...draft, previewId })).json()
  assert.deepEqual(JSON.parse(await readFile(join(folder, id, 'plan.json'))), await second.json())
})

test('requested captures finish beside the receipt without delaying the next action', { timeout: 5000 }, async t => {
  const next = Promise.withResolvers()
  const { folder, draft, send, get } = await project(t, (_, { folder }) => {
    const media = deviceCaptures(folder)
    const device = {
      async screenshot(file, moment) {
        if (moment === 'shelf') throw Error('private driver error')
        await next.promise
        await writeFile(file, 'private frame')
      },
      startRecording() {
        return {
          startMs: performance.now() - 6000,
          async stop() {
            const file = join(folder, 'source.mp4')
            await writeFile(file, 'private clip')
            return file
          }
        }
      }
    }
    return {
      perform({ captures }, actor, id, { step }) {
        if (captures.includes('shelf')) next.resolve()
        if (captures.length) media.screenshot(device, step, captures[0], captures[0])
        if (captures.includes('player')) media.record(device, step, 'view')
      },
      release(event, id, { step }) { media.stop(step) },
      close: media.finish
    }
  })
  const result = await send('run', draft)
  assert.equal(result.status, 201)
  const { id, run } = await result.json()
  const saved = JSON.parse(await readFile(join(folder, id, 'run.json')))
  assert.deepEqual(saved, run)
  const [first, second] = run.steps.filter(step => step.captures.length)
  assert.deepEqual(first.evidence.map(e => e.file).sort(), ['player.png', 'view.mp4'])
  assert.equal(await readFile(join(folder, id, 'player.png'), 'utf8'), 'private frame')
  assert.equal(await readFile(join(folder, id, 'view.mp4'), 'utf8'), 'private clip')
  assert.equal(second.captureError, true)
  assert.equal(second.captureNote, 'Screenshot unavailable')
  assert.equal(second.error, undefined)
  assert.doesNotMatch(JSON.stringify(saved), /private driver error/)
  assert.deepEqual(await readdir(folder), [id])
  assert.equal((await get('/reports/' + id + '/player.png')).status, 404)
  const plan = JSON.parse(await readFile(join(folder, id, 'plan.json')))
  assert.deepEqual(journeyReport(plan, saved).tables.evidence.rows, [])
})

test('Studio keeps shared files once and drops unsafe or missing references', async t => {
  const { folder, draft, send } = await project(t, async (_, { folder }) => {
    await mkdir(join(folder, 'video'))
    await writeFile(join(folder, 'video/shared.mp4'), 'clip')
    await writeFile(join(folder, '../outside.png'), 'outside')
    await link(join(folder, '../outside.png'), join(folder, 'alias.png'))
    await writeFile(join(folder, 'unused.png'), 'private')
    await symlink('unused.png', join(folder, 'linked.png'))
    return {
      perform() {
        return { evidence: [
          { file: 'video/shared.mp4', start: 0, end: 5 }, { file: 'linked.png' }, { file: 'alias.png' },
          { file: '../outside.png' }, { file: 'missing.png' }, { file: 'run.json' }
        ] }
      }
    }
  })
  const result = await send('run', draft)
  assert.equal(result.status, 201)
  const { id, run } = await result.json()
  assert.equal(await readFile(join(folder, 'outside.png'), 'utf8'), 'outside')
  assert.deepEqual((await readdir(join(folder, id))).sort(), ['plan.json', 'run.json', 'video'])
  assert.equal(await readFile(join(folder, id, 'video/shared.mp4'), 'utf8'), 'clip')
  for (const step of run.steps) {
    assert.deepEqual(step.evidence, [{ file: 'video/shared.mp4', start: 0, end: 5 }])
    assert.equal(step.captureError, true)
    assert.equal(step.captureNote, 'Capture unavailable')
  }
})
