import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { link, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { journeyReport, saveJourney } from '../index.mjs'
import { studio } from '../studio.mjs'

const hostile = '</script><script>throw Error("unsafe")</script>'
const plan = {
  project: 'orchard',
  events: ['first', 'next'].map((visitId, i) => ({
    visitId, actor: hostile, device: 'desk', action: 'sample', at: '2028-03-0' + (i + 1) + 'T12:00:00Z'
  })),
  observations: { sample: {} }
}
const run = {
  project: plan.project,
  steps: [{ ...plan.events[0], passed: false, mode: 'server-only', error: 'Bad sample' }],
  secret: 'private-only'
}
const definition = {
  views: [
    { id: 'days', kind: 'timeline', filters: [{ field: 'source', op: 'eq', value: 'server' }] },
    { id: 'proof', kind: 'evidence' },
    { id: 'totals', kind: 'breakdown', groupBy: ['actor', 'status'] }
  ],
  sections: [{ title: hostile, views: ['totals', 'days'] }, { title: 'Photos', views: ['proof'] }]
}
async function workspace(t, evidence) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'report-studio-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const runs = [join(root, 'orchard'), join(root, 'planned')]
  const saved = structuredClone(run)
  if (evidence) saved.steps[0].evidence = evidence
  await saveJourney(root, 'orchard', plan, saved)
  await saveJourney(root, 'planned', plan, { ...run, steps: [] })
  const file = join(root, 'layout.json')
  await writeFile(file, JSON.stringify(definition))
  const server = studio({ runs, reportDefinition: file })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const origin = 'http://127.0.0.1:' + server.address().port
  const post = (data, action = 'open', from = origin) => fetch(origin + '/api/report/' + action, {
    method: 'POST', headers: { origin: from, 'content-type': 'application/json' }, body: JSON.stringify(data)
  })
  return { runs, root, file, post, origin }
}

test('Studio previews and exports the CLI report for the selected run, including failures and missing visits', async t => {
  const { runs, file, post, origin } = await workspace(t)
  assert.deepEqual(await (await fetch(origin + '/api/report')).json(), { datasets: ['orchard', 'planned'], definition })
  for (const dataset of [0, 1]) {
    const result = await (await post({ dataset })).json()
    const cli = (...args) => execFileSync(process.execPath, ['lab.mjs', '--report', runs[dataset], '--report-definition', file, ...args],
      { encoding: 'utf8' })
    assert.deepEqual(result.report, JSON.parse(cli()))
    assert.equal(result.report.summary.missing, dataset + 1)
    assert.equal(result.report.summary.failed, 1 - dataset)
    assert.equal(result.report.views[0].groups[0].value, 1 - dataset)
    const preview = await (await post({ dataset, definition }, 'preview')).json()
    assert.deepEqual(preview, { sections: definition.sections, views: result.report.views })
    const download = await post({ dataset, definition }, 'export')
    assert.match(download.headers.get('content-disposition'), /attachment/)
    const html = await download.text()
    assert.equal(html, cli('--html'))
    assert.ok(!html.includes(hostile))
    assert.doesNotMatch(html, /private-only|src="\/|href="\/|report-editor\.js/)
    const snapshot = JSON.parse(html.match(/id="snapshot" type="application\/json">(.+?)<\/script>/s)[1])
    assert.deepEqual(snapshot, result)
  }
})

test('only local requests can choose a listed run, and layout edits cannot extend the declared data', async t => {
  const { post, origin } = await workspace(t)
  assert.equal((await post({ dataset: 0 }, 'open', 'https://external.invalid')).status, 403)
  for (const path of ['/api/journey', '/api/runs', '/api/projects', '/reports/orchard/run.json', '/run.json'])
    assert.equal((await fetch(origin + path)).status, 404)
  for (const data of [
    { dataset: '0' }, { dataset: -1 }, { dataset: 2 }, { dataset: '../private' },
    { dataset: 0, file: 'run.json' }, { dataset: 0, command: 'run' },
    { dataset: 0, definition: { summary: { secret: { path: 'run.secret', type: 'string' } } } },
    { dataset: 0, definition: { ...definition, views: [{ id: 'code', kind: 'count', script: 'do()' }] } }
  ]) assert.equal((await post(data, 'export')).status, 400)
})

test('each data-only section references real views once and timelines require timestamps', () => {
  for (const [sections, error] of [
    [[], /at least one/],
    [[{ title: 'A', views: ['unknown'] }], /unknown or repeated/],
    [[{ title: 'A', views: ['proof', 'proof'] }], /unknown or repeated/],
    [[{ title: 'A', views: ['days'] }], /assign every view/],
    [[{ title: 'A', views: [], template: hostile }], /unsupported/]
  ]) assert.throws(() => journeyReport(plan, run, { ...definition, sections }), error)
  const view = { id: 'chronology', kind: 'timeline', table: 'run' }
  const still = { file: 'capture.png', redacted: true, start: 0, end: 4 }
  assert.throws(() => journeyReport(plan, { ...run, steps: [{ ...run.steps[0], evidence: [still] }] }), /clip range/)
  assert.throws(() => journeyReport(plan, run, { summary: {}, views: [view] }), /unknown field at/)
  assert.throws(() => journeyReport(plan, run, { views: [{ id: 'files', kind: 'evidence', table: 'visits' }] }), /must be one of/)
  const stamps = [...plan.events].reverse()
  const chronological = journeyReport(plan, { ...run, stamps }, {
    collections: { series: { path: 'run.stamps', fields: { at: { path: 'at', type: 'string' } } } },
    views: [{ ...view, table: 'series' }]
  })
  assert.deepEqual(chronological.views[0].groups[0].rows, [1, 0])
})

test('only reviewed local media is embedded, with unavailable files and intervals preserved', async t => {
  const { post, runs } = await workspace(t, [
    { file: 'frame.png', redacted: true }, { file: 'private.png', redacted: false },
    { file: 'gone.mp4', redacted: true, start: 2.3, end: 5.6 }, { file: 'text.png', redacted: true }
  ])
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg=='
  await writeFile(join(runs[0], 'frame.png'), Buffer.from(png, 'base64'))
  await writeFile(join(runs[0], 'text.png'), 'unrelated non-image bytes')
  const result = await (await post({ dataset: 0 })).json()
  assert.deepEqual(result.media, { 'frame.png': 'data:image/png;base64,' + png, 'gone.mp4': null, 'text.png': null })
  const { rows } = result.report.tables.evidence
  assert.equal(rows.length, 3)
  assert.equal(rows[1].start, 2.3)
  assert.equal(rows[1].end, 5.6)
})

test('untrusted file names and symbolic or hard links do not grant access to other local files', async t => {
  const { runs, root, post } = await workspace(t, [{ file: 'frame.png', redacted: true }])
  const file = join(runs[0], 'frame.png')
  const privateFile = join(root, 'outside.png')
  await writeFile(privateFile, 'unrelated')
  for (const makeLink of [link, symlink]) {
    await makeLink(privateFile, file)
    assert.equal((await post({ dataset: 0 })).status, 400)
    await rm(file)
  }
  for (const value of ['../outside.png', 'https://example.invalid/unsafe.png', 'file:///tmp/frame.png', 'data:text/html,hi']) {
    const data = structuredClone(run)
    data.steps[0].evidence = [{ file: value, redacted: true }]
    await writeFile(join(runs[0], 'run.json'), JSON.stringify(data))
    assert.equal((await post({ dataset: 0 })).status, 400)
  }
  const source = join(runs[0], 'plan.json')
  const original = await readFile(source)
  await writeFile(privateFile, original)
  await rm(source)
  await symlink(privateFile, source)
  await writeFile(join(runs[0], 'run.json'), JSON.stringify(run))
  assert.equal((await post({ dataset: 0 })).status, 400)
})
