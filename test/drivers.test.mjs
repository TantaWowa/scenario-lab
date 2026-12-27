import test from 'node:test'
import assert from 'node:assert/strict'
import { fork, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { calendar, drive, preload, moveChild, samples, localOrigin } from '../index.mjs'

const early = '2027-01-01T08:00:00.000Z'
const late = '2027-04-02T09:00:00.000Z'

test('a calendar drains writes, advances all participants, checks the clocks and settles once', async () => {
  const observed = []
  const participants = ['server', 'client'].map((name) => ({
    drain() {
      observed.push('drain ' + name)
    },
    advanceTo(value) {
      observed.push('advance ' + name)
      this.time = value
    },
    readTime() {
      observed.push('verify ' + name)
      return this.time
    },
    settle() {
      observed.push('ready ' + name)
    }
  }))
  const clock = calendar({ participants })
  await clock.advanceTo(early)
  await clock.advanceTo('2027-01-01T09:00:00+01:00')
  assert.equal(clock.now(), early)
  assert.deepEqual(observed, [
    'drain server',
    'drain client',
    'advance server',
    'advance client',
    'verify server',
    'verify client',
    'ready server',
    'ready client'
  ])
  await clock.advanceTo(late)
  await assert.rejects(clock.advanceTo(early), /rewind/)
  await assert.rejects(clock.advanceTo('2027-04-05T09:00:00'), /timezone/)
})

test('a disagreement blocks every subsequent action until reset', async () => {
  const clock = calendar({ participants: [{ advanceTo() {}, readTime: () => early }] })
  await assert.rejects(clock.advanceTo(late), /disagrees/)
  await assert.rejects(clock.advanceTo(late), /Reset/)
  assert.equal(clock.now(), undefined)
})

test('a clock opt-in fails closed in a standalone process and advances a fork only', async () => {
  const refused = spawnSync(process.execPath, ['--require', preload, '-e', ''], {
    env: { NODE_ENV: 'production' },
    encoding: 'utf8'
  })
  assert.notEqual(refused.status, 0)
  const child = fork(process.argv[1], [], {
    execArgv: ['--require', preload, '-e', 'setInterval(()=>{},1000)'],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: { SCENARIO_CLOCK: 'isolated-child', NODE_ENV: 'test' }
  })
  try {
    const base = Date.now()
    const yesterday = await moveChild(child, -86400000)
    assert.ok(Date.parse(yesterday) >= base - 86400000 && Date.parse(yesterday) <= Date.now() - 86400000)
    await assert.rejects(moveChild(child, -86400001), /forward/)
    const offset = 91 * 86400000
    const time = await moveChild(child, offset)
    assert.ok(Date.parse(time) >= base + offset && Date.parse(time) <= Date.now() + offset)
    assert.ok(Date.now() < base + 10000)
    await assert.rejects(moveChild(child, 0), /forward/)
  } finally {
    const exit = once(child, 'exit')
    child.kill('SIGTERM')
    await exit
  }
})

test('timeline keeps order at ties, inserts reactions and uses the actor for that event', async () => {
  const event = (actor, at, action) => ({ actor, at, action })
  const scenario = {
    name: 'Return',
    seed: 5,
    actors: { p: 'Player', a: 'Admin' },
    events: [event('p', late, 'watch'), event('a', early, 'publish'), event('p', early, 'save')]
  }
  const observed = []
  const result = await drive(scenario, {
    advanceTo(instant) {
      observed.push(instant)
    },
    async perform(row, actor) {
      return { facts: { actor, result: row.action } }
    },
    react: (row) => (row.action === 'save' ? [event('p', early, 'open')] : [])
  })
  assert.equal(result.passed, true)
  assert.deepEqual(
    result.steps.map((s) => s.facts.result),
    ['publish', 'save', 'open', 'watch']
  )
  assert.equal(result.steps[2].parent, 2)
  assert.equal(result.steps[0].facts.actor, 'Admin')
  assert.deepEqual(observed, [early, late])
})

test('adapter failure returns safe observations, and a bad schedule stops before a side effect', async () => {
  const event = { actor: 'user', at: early, action: 'save' }
  const plan = { actors: { user: {} }, events: [event, event] }
  const adapter = {
    advanceTo() {},
    async perform() {
      throw Error('private details')
    },
    failureEvidence: () => ({ image: 'failure.png', facts: { change: 'missing' } })
  }
  const report = await drive(plan, adapter)
  assert.equal(report.steps.length, 1)
  assert.equal(report.passed, false)
  assert.equal(report.steps[0].image, 'failure.png')
  assert.equal(JSON.stringify(report).includes('private details'), false)
  await assert.rejects(drive({ ...plan, actors: {} }, adapter), /Unknown actor/)
  await assert.rejects(drive(plan, adapter, { limit: 1 }), /limit/)
})

test('a simulated player separates seeks, foreground time and viewing time', () => {
  const rows = Array.from(
    samples({
      duration: 7200,
      interval: 30,
      operations: [
        { kind: 'play', seconds: 2400 },
        { kind: 'seek', to: 7000 },
        { kind: 'pause', seconds: 7 },
        { kind: 'background', seconds: 91 },
        { kind: 'stall', seconds: 15 },
        { kind: 'play', seconds: 200 }
      ]
    })
  )
  const seek = rows.find((r) => r.kind === 'seek')
  assert.equal(seek.playing, 2400)
  assert.equal(seek.position, 7000)
  assert.deepEqual(rows.at(-1), {
    kind: 'stopped',
    position: 7200,
    elapsed: 2713,
    playing: 2600,
    foreground: 2622,
    duration: 7200,
    complete: true
  })
  assert.throws(() => Array.from(samples({ duration: 5, operations: [{ kind: 'play', seconds: 6 }] })))
})

test('browser targets must be explicit loopback origins', () => {
  assert.equal(localOrigin('http://127.0.0.1:4123/'), 'http://127.0.0.1:4123')
  for (const origin of [
    'https://example.com',
    'file:///tmp/test',
    'http://127.0.0.1:4123/page',
    'http://localhost:4123',
    'http://u:p@127.0.0.1:1234'
  ])
    assert.throws(() => localOrigin(origin))
})

test('a screenshot error cannot hide the failure that prompted the capture', async () => {
  const input = { actors: { a: {} }, events: [{ at: early, actor: 'a', action: 'test' }] }
  const adapter = {
    advanceTo() {},
    perform() {
      throw Error('private')
    },
    failureEvidence() {
      throw Error('context closed')
    }
  }
  const run = await drive(input, adapter)
  assert.equal(run.passed, false)
  assert.equal(run.steps[0].error, 'Action failed')
  assert.equal(run.steps[0].captureFailed, true)
  assert.equal(JSON.stringify(run).includes('private'), false)
})
