import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { deviceSessions, drive, visitRoutes } from '@tantawowa/scenario-lab'

const at = '2027-03-19T09:00:00.000Z'
const later = '2027-03-19T09:00:30.000Z'
const actors = { jo: {}, sam: {}, may: {} }
const visit = (actor, resources = [], extra) => ({ actor, at, resources, ...extra })
const receipt = { facts: { saved: true } }

test('one clock waits for concurrent visits, their cleanup and ordered receipts before moving', async () => {
  const events = [
    visit('jo', ['phone']),
    visit('sam', ['tv'], { at: '2027-03-19T10:00:00+01:00' }),
    visit('may', [], { at: later })
  ]
  const started = Promise.withResolvers()
  const history = []
  const adapter = {
    advanceTo(time) {
      history.push(time)
    },
    confirm(event, actor, id, { runnerId }) {
      history.push('confirm ' + runnerId)
      return event
    },
    async perform(event, actor, id, { runnerId }) {
      history.push('start ' + runnerId)
      if (id === 1) await started.promise
      if (id === 2) started.resolve()
      return receipt
    },
    async release(event, id) {
      await delay(1)
      history.push('free ' + id)
    }
  }
  const run = await drive({ actors, events }, adapter, {
    runners: 3,
    timeoutMs: 1000,
    onStep: ({ id }) => history.push('saved ' + id)
  })
  assert.equal(run.passed, true)
  assert.deepEqual(
    run.steps.map((s) => s.runnerId),
    [1, 2, 1]
  )
  assert.ok(run.steps[0].endMs > run.steps[1].startMs)
  assert.ok(run.steps[2].startMs >= run.steps[0].endMs)
  assert.ok(run.elapsedMs >= run.steps[2].endMs)
  assert.deepEqual(
    history.filter((s) => s === at || s === later),
    [at, later]
  )
  for (const id of [1, 2]) assert.ok(history.indexOf('free ' + id) < history.indexOf('saved 1'))
  assert.ok(history.indexOf('saved 1') < history.indexOf('saved 2'))
  assert.ok(history.indexOf('saved 2') < history.indexOf(later))
})

test('actor handoffs, physical devices, shared state and undeclared visits form barriers', async () => {
  const events = [
    visit('jo', ['phone']),
    visit('jo', ['tv']),
    visit('may', ['tv', 'thread']),
    visit('sam', ['thread']),
    { actor: 'may', at },
    visit('jo'),
    visit('may'),
    visit('sam')
  ]
  for (const runners of [undefined, 2]) {
    const active = new Set()
    const together = []
    const run = await drive(
      { actors, events },
      {
        advanceTo() {},
        async perform(event, actor, id) {
          for (const other of active) together.push([other, id])
          active.add(id)
          await delay(2)
          active.delete(id)
          return receipt
        }
      },
      { runners }
    )
    assert.equal(run.passed, true)
    assert.deepEqual(together, runners ? [[6, 7]] : [])
    assert.deepEqual(
      run.steps.map((s) => s.planIndex),
      events.map((_, i) => i)
    )
  }
})

test('reverse completion cannot reorder reactions or inflate seeded coverage', async () => {
  const events = [visit('jo'), visit('sam')]
  const adapter = {
    advanceTo() {},
    async perform(event) {
      if (event.actor === 'jo') await delay(2)
      return receipt
    },
    react(event) {
      if (!event.reply) return [visit('may', [], { reply: event.actor, milestone: true })]
    }
  }
  const route = visitRoutes({ mode: 'hybrid', seed: 77, sample: 0 })
  const run = await drive({ actors, events }, adapter, { runners: 2, route })
  assert.equal(run.passed, true)
  assert.deepEqual(run.coverage, { planned: 2, attempted: 2, observed: 2 })
  assert.deepEqual(
    run.steps.slice(2).map((s) => [s.reply, s.parent, s.mode]),
    [
      ['jo', 1, 'client+server'],
      ['sam', 2, 'client+server']
    ]
  )
})

test('failed and stalled visits keep their route, release every slot and stop before the next turn', async () => {
  for (const problem of ['confirm', 'throw', 'stall', 'release']) {
    const events = [
      visit('jo', ['phone'], { milestone: true }),
      visit('sam'),
      visit('may', [], { at: later })
    ]
    const active = new Set()
    const times = []
    const attempts = []
    const late = Promise.withResolvers()
    let cancelled = false
    const run = await drive(
      { actors, events },
      {
        advanceTo(time) {
          times.push(time)
        },
        confirm(event, actor, id, { signal }) {
          active.add(id)
          signal.addEventListener('abort', () => {
            cancelled = true
          })
          return problem === 'confirm' && id === 1 ? late.promise : event
        },
        async perform(event, actor, id) {
          attempts.push([id, event.mode])
          if (id === 1 && problem === 'throw') throw Error('private')
          if (id === 1 && problem === 'stall') return late.promise
          return receipt
        },
        async release(event, id) {
          await delay(1)
          active.delete(id)
          if (id === 1 && problem === 'release') throw Error('private')
        },
        continueAfterFailure: () => true
      },
      { runners: 2, timeoutMs: 50, route: visitRoutes({ mode: 'hybrid', seed: 77, sample: 0 }) }
    )
    const saved = structuredClone(run)
    late.resolve(problem === 'confirm' ? events[0] : receipt)
    await delay(1)
    assert.deepEqual(run, saved)
    assert.equal(run.passed, false)
    assert.equal(active.size, 0)
    assert.deepEqual(times, [at])
    assert.equal(run.steps.length, 2)
    assert.equal(run.steps[0].mode, 'client+server')
    assert.equal(run.steps[0].observed, problem === 'release')
    assert.equal(run.steps[1].observed, true)
    assert.deepEqual(
      attempts.filter(([id]) => id === 1),
      problem === 'confirm' ? [] : [[1, 'client+server']]
    )
    assert.equal(cancelled, problem === 'stall' || problem === 'confirm')
    assert.equal(JSON.stringify(run).includes('private'), false)
    if (cancelled) assert.match(run.steps[0].error, /timed out/)
  }
})

test('invalid runner controls and resource keys fail before dispatch', async () => {
  const adapter = { advanceTo: assert.fail, perform: assert.fail }
  const plan = { actors, events: [visit('jo')] }
  for (const runners of [0, 1.5, Infinity]) await assert.rejects(drive(plan, adapter, { runners }), /runner/)
  for (const timeoutMs of [-1, 0, NaN, 2 ** 31])
    await assert.rejects(drive(plan, adapter, { timeoutMs }), /timeout/)
  for (const bad of ['', null, [' '], [{}]])
    await assert.rejects(
      drive({ actors, events: [visit('jo'), visit('sam', bad)] }, adapter, { runners: 2 }),
      /resource/
    )
})

test('a failed clock still captures diagnostics without acquiring any device', async () => {
  const run = await drive(
    { actors, events: [visit('jo'), visit('sam')] },
    {
      advanceTo() {
        throw Error('private')
      },
      perform: assert.fail,
      release: assert.fail,
      failureEvidence: () => ({ image: 'clock.png' })
    },
    { runners: 2 }
  )
  assert.equal(run.steps.length, 1)
  assert.equal(run.steps[0].error, 'Clock failed')
  assert.equal(run.steps[0].image, 'clock.png')
  assert.equal(run.steps[0].releaseFailed, undefined)
  assert.deepEqual(run.coverage, { planned: 2, attempted: 0, observed: 0 })
})

test('a late device reply is stale after release and the next run can resume', async () => {
  const pool = deviceSessions({
    open: ({ profile, at, mode }) => ({ profile, at, session: true, restored: mode === 'resume' }),
    capture: ({ profile }) => ({ profile, session: true, hasLocation: true })
  })
  const events = [visit('jo', ['phone'], { device: 'phone' })]
  let pending
  const adapter = {
    advanceTo() {},
    async confirm(event) {
      pending = await pool.changeUser({ ...event, mode: 'new' })
      return pending
    },
    perform: () => new Promise(() => {}),
    release: () => pool.checkpoint()
  }
  const run = await drive({ actors, events }, adapter, { runners: 2, timeoutMs: 30 })
  assert.equal(run.steps[0].error, 'Visit timed out')
  assert.throws(() => pool.assertCurrent(pending), /Stale/)
  const next = await pool.changeUser({ ...events[0], mode: 'resume' })
  assert.equal(next.profile, pending.profile)
  assert.notEqual(next.visitId, pending.visitId)
  await pool.checkpoint()
})

test('the standalone runner comparison measures local overlap and checks the same seeded history', () => {
  const cli = (...args) =>
    spawnSync(process.execPath, ['lab.mjs', '--compare-runners', ...args], { encoding: 'utf8' })
  const result = cli('3')
  assert.equal(result.status, 0, result.stderr)
  const { serial, parallel, matching, late } = JSON.parse(result.stdout)
  assert.equal(matching, true)
  assert.equal(serial.overlapMs, 0)
  assert.ok(parallel.overlapMs > 0)
  assert.deepEqual(parallel.runnerIds.slice(0, 3), [1, 2, 3])
  assert.equal(late.busy, false)
  assert.match(cli('1').stderr, /at least two/)
  assert.match(cli('2', '--plan', 'external.json').stderr, /standalone fictional sample/)
})

test('a synchronous late acknowledgement cannot slip through before the timer callback', async () => {
  const events = [visit('jo'), visit('sam', [], { at: later })]
  const run = await drive(
    { actors, events },
    {
      advanceTo() {},
      confirm(event) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15)
        return event
      },
      perform: () => receipt
    },
    { runners: 2, timeoutMs: 5 }
  )
  assert.equal(run.steps.length, 1)
  assert.equal(run.steps[0].attempted, false)
  assert.equal(run.steps[0].error, 'Visit timed out')
})
