import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'

test('a packed consumer can import, run, edit, link and restore its pinned copy', async (t) => {
  const checkout = resolve(import.meta.dirname, '..')
  const cwd = await mkdtemp(join(tmpdir(), 'scenario lab-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const prefix = join(cwd, 'prefix')
  await mkdir(join(prefix, 'lib/node_modules'), { recursive: true })
  const env = {
    PATH: process.env.PATH,
    npm_config_prefix: prefix,
    npm_config_userconfig: join(cwd, '.npmrc'),
    npm_config_cache: join(cwd, 'cache'),
    npm_config_offline: 'true',
    npm_config_ignore_scripts: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false'
  }
  const run = (command, ...args) => execFileSync(command, args, { cwd, env, encoding: 'utf8', timeout: 30000 })
  const read = (path) => readFile(join(cwd, path), 'utf8')
  await writeFile(join(cwd, 'package.json'), '{"private":true}\n')
  const [pack] = JSON.parse(run('npm', 'pack', checkout, '--json'))
  if (process.env.SCENARIO_LAB_RELEASE_INTEGRITY) assert.equal(pack.integrity, process.env.SCENARIO_LAB_RELEASE_INTEGRITY)
  assert.ok(pack.files.some(({ path }) => path === 'LICENSE'))
  assert.ok(pack.files.some(({ path }) => path === 'skills/scenario-lab/SKILL.md'))
  run('npm', 'install', '--save-dev', '--save-exact', './' + pack.filename)
  const manifest = await read('package.json')
  const lock = await read('package-lock.json')
  const dependency = 'node_modules/@tantawowa/scenario-lab'
  const pinned = JSON.parse(lock).packages[dependency]
  assert.equal(pinned.version, pack.version)
  assert.equal(pinned.integrity, pack.integrity)
  assert.equal(pinned.dev, true)
  const installed = join(await realpath(cwd), dependency)
  assert.equal(await realpath(installed), installed)

  await writeFile(join(cwd, 'consumer.mjs'), `
    import assert from 'node:assert/strict'
    import { projects, drive, reopenCapture, sessionActions, liveReport, videoFrames, deviceCaptures, minimumVideoMs } from '@tantawowa/scenario-lab'
    import { holdManualVisit, selectManualVisit } from '@tantawowa/scenario-lab'
    import { studio } from '@tantawowa/scenario-lab/studio'
    assert.equal(typeof selectManualVisit, 'function')
    assert.equal(typeof holdManualVisit, 'function')
    assert.equal(typeof drive, 'function')
    assert.equal(typeof reopenCapture, 'function')
    assert.equal(typeof studio, 'function')
    assert.equal(typeof sessionActions(), 'function')
    assert.equal(typeof liveReport, 'function')
    assert.equal(typeof videoFrames, 'function')
    assert.equal(typeof deviceCaptures, 'function')
    assert.equal(minimumVideoMs, 5000)
    for (const path of ['web', 'media', 'time', 'intent', 'kernel', 'report', 'child', 'device', 'duration', 'evidence'])
      await import('@tantawowa/scenario-lab/' + path)
    assert.deepEqual(Object.keys(projects), [])
    await import('@tantawowa/scenario-lab/cli')
  `)
  const plan = run(process.execPath, 'consumer.mjs', '--project', 'lantern', '--print')
  assert.equal(JSON.parse(plan).project, 'lantern')
  await writeFile(join(cwd, 'plan.json'), plan)
  const bin = join(cwd, 'node_modules/.bin/scenario-lab')
  run(bin, '--plan', 'plan.json', '--id', 'cinema')
  const ledger = JSON.parse(await read('reports/cinema/run.json'))
  assert.equal(ledger.meta.mode, 'simulation')
  assert.ok(ledger.events.length > 0)
  const html = await read('reports/cinema/replay.html')
  assert.ok(html.includes(JSON.stringify(ledger)))

  async function editor(args, verify) {
    const server = spawn(bin, ['--studio', ...args], { cwd, env: { ...env, SCENARIO_LAB_PORT: '0' }, timeout: 15000 })
    try {
      const lines = createInterface({ input: server.stdout })
      const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) })
      const origin = line.match(/http:\/\/127\.0\.0\.1:\d+$/)[0]
      const page = await (await fetch(origin)).text()
      assert.match(page, /Scenario Lab/)
      for (const [, path] of page.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
        const response = await fetch(origin + path)
        assert.equal(response.status, 200, path)
        assert.ok((await response.text()).length > 0, path)
      }
      await verify(origin)
    } finally {
      if (server.kill()) await once(server, 'exit')
    }
  }

  await editor([], async origin => {
    assert.equal((await fetch(origin + '/live')).status, 200)
    const draft = await (await fetch(origin + '/api/template/lantern')).json()
    assert.deepEqual(draft, JSON.parse(plan))
    const response = await fetch(origin + '/api/runs', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ ...draft, seed: 987 })
    })
    assert.equal(response.status, 201)
    const { id } = await response.json()
    assert.equal(JSON.parse(await read('reports/' + id + '/plan.json')).seed, 987)
    assert.equal(await (await fetch(origin + '/reports/cinema/replay.html')).text(), html)
  })

  for (const file of ['definitions.json', 'capabilities.json'])
    await copyFile(join(installed, 'examples', file), join(cwd, file))
  const project = ['--definitions', 'definitions.json', '--capabilities', 'capabilities.json']
  run(bin, ...project, '--campaign', 'festival', '--id', 'festival')
  const metrics = join(installed, 'examples/report.json')
  const report = JSON.parse(run(bin, '--report', 'reports/festival', '--report-definition', metrics, '--summary'))
  assert.equal(report.views.visits[0].value, report.summary.planned)
  assert.ok(report.summary.recorded > 0)
  const reportArgs = ['--report', 'reports/festival', '--report-definition', metrics]
  const standalone = run(bin, ...reportArgs, '--html')
  await editor([...reportArgs, '--report', 'reports/festival/run.json'], async origin => {
    const { datasets, definition } = await (await fetch(origin + '/api/report')).json()
    assert.equal(datasets.length, 2)
    const response = await fetch(origin + '/api/report/export', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ dataset: 1, definition })
    })
    assert.equal(await response.text(), standalone)
  })
  await editor(project, async origin => {
    const { definitions, revision } = await (await fetch(origin + '/api/journey')).json()
    const response = await fetch(origin + '/api/journey/preview', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ definitions, revision, options: { campaign: 'festival' } })
    })
    assert.deepEqual(await response.json(), JSON.parse(run(bin, ...project, '--campaign', 'festival', '--print')))
  })

  await writeFile(join(installed, 'local.mjs'), '')
  await writeFile(join(installed, 'examples/private.json'), '{}')
  const [preview] = JSON.parse(run('npm', 'pack', installed, '--dry-run', '--json'))
  assert.deepEqual(preview.files.map((file) => file.path), pack.files.map((file) => file.path))

  assert.equal(run('npm', 'prefix', '--global').trim(), prefix)
  run('npm', 'link', '--no-save', '--package-lock=false', checkout)
  assert.equal(await realpath(join(cwd, dependency)), checkout)
  assert.equal(run(bin, '--project', 'lantern', '--print'), plan)
  assert.equal(await read('package.json'), manifest)
  assert.equal(await read('package-lock.json'), lock)
  run('npm', 'ci')
  assert.equal(await realpath(join(cwd, dependency)), installed)
  assert.equal(run(bin, '--project', 'lantern', '--print'), plan)
})
