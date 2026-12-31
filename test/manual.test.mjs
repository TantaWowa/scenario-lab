import assert from 'node:assert/strict'
import { mkdtempSync, utimesSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { selectManualVisit, holdManualVisit } from '../index.mjs'

const identity = { actor: 'jo', at: '2027-01-01T08:00:00Z', device: 'phone' }
const visit = { ...identity, visitId: 'day/2', action: 'read' }
const manual = { phase: 'after', operator: 'agent' }
const request = { ...identity, ...manual, id: visit.visitId }
const controls = { manualDevices: ['phone'], manualActions: ['read', 'open'], manualBefore: ['read'] }

test('a breakpoint resolves one unchanged visit in a Journey or a custom schedule', () => {
  const step = { ...identity, id: 7, kind: 'open', action: 'signIn' }
  const schedule = [step, visit]
  const before = structuredClone(schedule)
  assert.equal(selectManualVisit(schedule, { ...request, phase: 'before' }, controls), visit)
  assert.equal(selectManualVisit(schedule, { ...request, id: '7' }, controls), step)
  assert.equal(selectManualVisit(schedule, { ...request, id: 7 }, controls), step)
  assert.deepEqual(schedule, before)
})

test('stale, ambiguous and unsupported breakpoints leave the schedule alone', () => {
  const schedule = [visit]
  const before = structuredClone(schedule)
  for (const edit of [{ id: 'day/1' }, { id: [visit.visitId] }, { actor: 'sam' }, { device: 'tablet' },
    { at: '2027-01-01T08:00:01Z' }, { phase: 'during' }, { operator: 'other' }, { operator: undefined }])
    assert.throws(() => selectManualVisit(schedule, { ...request, ...edit }, controls))
  for (const edit of [{ manualDevices: [] }, { manualActions: [] }])
    assert.throws(() => selectManualVisit(schedule, request, { ...controls, ...edit }))
  assert.throws(() => selectManualVisit(schedule, { ...request, phase: 'before' }, { ...controls, manualBefore: undefined }))
  assert.throws(() => selectManualVisit([visit, { ...visit, actor: 'sam' }], request, controls))
  for (const id of [null, undefined, {}, [7], '', ' ', 1.25])
    assert.throws(() => selectManualVisit([{ ...visit, visitId: String(id) }], { ...request, id }, controls))
  assert.deepEqual(schedule, before)
})

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'handoff-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const stop = join(dir, 'stop')
  const details = { ...identity, visitId: visit.visitId, until: Date.now() + 5000, name: 'Phone',
    leaseFile: 'private-lease', simulatorId: 'private-device' }
  const messages = []
  const options = { stop, announce: message => messages.push(message) }
  return { stop, details, options, messages, report: { ...manual } }
}

const transfers = [{ operator: 'human', at: '2027-01-01T12:00:00.000Z' }, { operator: 'agent' }]

test('a worker can recheck ownership mid-command and keep both transfers without private fields', async t => {
  const { stop, details, options, messages, report } = setup(t)
  options.onPoll = async read => {
    assert.deepEqual(read(), { operator: 'agent', transfers: [], outcome: undefined })
    writeFileSync(stop + '.transfers', JSON.stringify([transfers[0]]))
    assert.equal(read().operator, 'human')
    writeFileSync(stop + '.transfers', JSON.stringify(transfers.map(t => ({ ...t, token: 'private-token' }))))
    assert.deepEqual(read(), { operator: 'agent', transfers, outcome: undefined })
    writeFileSync(stop + '.resume', '')
    assert.equal(read().outcome, 'resumed')
  }
  assert.equal(await holdManualVisit(report, details, options), report)
  assert.deepEqual(messages, [{ ...details, ...manual }, undefined])
  assert.deepEqual(report.transfers, transfers)
  assert.equal(report.operator, 'agent')
  assert.equal(report.outcome, 'resumed')
  assert.ok(Date.parse(report.endedAt) >= Date.parse(report.startedAt))
  assert.doesNotMatch(JSON.stringify(report), /private/)
})

test('resume written in time survives a late poll, but a late resume cannot revive the hold', async t => {
  for (const late of [false, true]) {
    const { stop, details, options, report } = setup(t)
    options.onPoll = () => {
      writeFileSync(stop + '.resume', '')
      if (late) utimesSync(stop + '.resume', 0, (details.until + 1000) / 1000)
      t.mock.method(Date, 'now', () => details.until + 1)
    }
    await holdManualVisit(report, details, options)
    assert.equal(report.outcome, late ? 'expired' : 'resumed')
    t.mock.restoreAll()
  }
})

test('a stop overrides resume, and cancellation retains the final operator changes', async t => {
  for (const abort of [false, true]) {
    const { stop, details, options, messages, report } = setup(t)
    const controller = new AbortController()
    options.signal = controller.signal
    options.onPoll = () => {
      writeFileSync(stop + '.transfers', JSON.stringify(transfers))
      if (abort) controller.abort()
      else {
        writeFileSync(stop + '.resume', '')
        writeFileSync(stop, '')
      }
    }
    await holdManualVisit(report, details, options)
    assert.equal(report.outcome, 'stopped')
    assert.deepEqual(report.transfers, transfers)
    assert.deepEqual(messages, [{ ...details, ...manual }, undefined])
  }
})

test('no expired lease is offered to Studio', async t => {
  const { details, options, messages, report } = setup(t)
  details.until = Date.now() - 1
  await holdManualVisit(report, details, options)
  assert.equal(report.outcome, 'expired')
  assert.deepEqual(messages, [undefined])
})

test('announcement, command and transfer failures release once and leave a safe receipt', async t => {
  for (const failure of ['announce', 'command', 'transfers']) {
    const { stop, details, options, messages, report } = setup(t)
    options.announce = message => {
      messages.push(message)
      if (message && failure === 'announce') throw Error('Could not announce')
    }
    options.onPoll = () => {
      if (failure === 'transfers') return writeFileSync(stop + '.transfers', 'private-token')
      writeFileSync(stop + '.transfers', JSON.stringify(transfers))
      throw Error('Command failed')
    }
    await assert.rejects(holdManualVisit(report, details, options), /Could not announce|Command failed|Invalid.*transfer/)
    if (failure === 'command') assert.deepEqual(report.transfers, transfers)
    assert.deepEqual(messages, [{ ...details, ...manual }, undefined])
    assert.equal(report.outcome, 'interrupted')
    assert.ok(report.endedAt)
    assert.doesNotMatch(JSON.stringify(report), /private/)
  }
})
