import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { journeyActivity, journeyReport, livePublisher, runJourney } from '../index.mjs'
import { launchWorker } from '../studio.mjs'

async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'project-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('a follow-up belongs to its parent without rewriting the preview or losing a failed capture', async t => {
  const first = { actor: 'jo', action: 'read', at: '2027-01-01T08:00:00Z', day: 1, device: 'phone', visitId: 'am/1' }
  const plan = { project: 'diary', name: 'Morning', seed: 1, startDate: '2027-01-01', days: 1,
    actors: { jo: {} }, events: [first], observations: { read: { pages: { type: 'number' } } } }
  const run = await runJourney(plan, {
    fixture: true,
    perform(event) {
      if (event.visitId === 'am/2') throw Error('Private details')
      return { facts: { pages: 1 } }
    },
    react(event) { return [{ ...event, visitId: 'am/2' }] },
    failureEvidence() { return { evidence: [{ file: 'screen.png', redacted: true }] } }
  })
  assert.equal(run.steps.length, 2)
  assert.equal(run.steps[1].parent, 1)
  assert.equal(run.steps[1].error, 'Action failed')
  assert.equal(run.coverage.planned, 1)
  assert.equal(plan.events.length, 1)
  const { tables, summary } = journeyReport(plan, run)
  assert.equal(summary.planned, 1)
  assert.equal(tables.visits.rows[1].parentVisitId, 'am/1')
  assert.equal(tables.evidence.rows[0].file, 'screen.png')
  const dir = await temporary(t)
  const folder = join(dir, 'run')
  await mkdir(folder)
  const publisher = livePublisher(folder, state => {
    const data = journeyActivity(plan, run)
    Object.assign(data.run, state)
    return data
  }, { intervalMs: 100 })
  await publisher.stop()
  assert.ok(JSON.parse(await readFile(join(dir, 'live.json'))).run.running)
  await publisher.publish({ running: false })
  const final = JSON.parse(await readFile(join(folder, 'activity.json')))
  assert.equal(final.visits[0].observations.pages, 1)
  assert.equal(final.visits[1].parentVisitId, 'am/1')
  assert.equal(final.visits[1].evidence[0].file, 'screen.png')
  assert.equal(final.run.running, false)
})

test('the studio worker sees the saved plan, operator transfer, resume and stop, and leaves no control files', async t => {
  const directory = await temporary(t)
  const controller = new AbortController()
  const reports = []
  const child = `
    const fs = require('node:fs')
    const [file, stop] = process.argv.slice(1)
    const visitId = JSON.parse(fs.readFileSync(file)).id
    console.log('Manual ' + JSON.stringify({ visitId }))
    const timer = setInterval(() => {
      if (!fs.existsSync(stop + '.resume')) return
      if (JSON.parse(fs.readFileSync(stop + '.transfers'))[0] !== 'agent') process.exit(1)
      if (!fs.existsSync(stop)) return
      clearInterval(timer)
      console.log('Report /tmp/' + visitId)
    }, 10)
    setTimeout(() => process.exit(1), 3000).unref()
  `
  await launchWorker({ id: 'entry' }, {
    directory, signal: controller.signal,
    spawn: (file, stop) => spawn(process.execPath, ['-e', child, file, stop]),
    progress: id => reports.push(id),
    pause({ visitId }, resume, transfer) {
      assert.equal(visitId, 'entry')
      transfer(['agent'])
      resume()
      controller.abort()
    }
  })
  assert.deepEqual(reports, ['entry'])
  await assert.rejects(launchWorker({}, { directory, spawn() { throw Error('Unavailable') } }), /Unavailable/)
  assert.deepEqual(await readdir(directory), [])
})

test('the optional handoff helper uses the existing Studio messages and returns the final history', async t => {
  const directory = await temporary(t)
  const messages = []
  const details = { visitId: 'day/1', actor: 'jo', device: 'phone', name: 'Phone',
    at: '2027-01-01T08:00:00Z', until: Date.now() + 5000 }
  const manual = { phase: 'after', operator: 'human' }
  const changes = [{ operator: 'agent' }, { operator: 'human' }]
  const child = `
    import assert from 'node:assert/strict'
    import { readFileSync } from 'node:fs'
    import { holdManualVisit } from '@tantawowa/scenario-lab'
    const [file, stop] = process.argv.slice(1)
    const { manual, details, changes } = JSON.parse(readFileSync(file))
    await holdManualVisit(manual, { ...details, token: 'private' }, { stop })
    assert.equal(manual.outcome, 'resumed')
    assert.deepEqual(manual.transfers, changes)
  `
  await launchWorker({ manual, details, changes }, {
    directory,
    spawn: (file, stop) => spawn(process.execPath, ['--input-type=module', '-e', child, file, stop]),
    pause(message, resume, transfer) {
      messages.push(message)
      if (message) {
        transfer(changes.slice(0, 1))
        transfer(changes)
        resume()
      }
    }
  })
  assert.deepEqual(messages, [{ ...details, ...manual }, undefined])
  assert.deepEqual(await readdir(directory), [])
})
