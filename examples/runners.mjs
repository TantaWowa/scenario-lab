import assert from 'node:assert/strict'
import { appendFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { advanceDuration, calendar, drive, randomStream, visitRoutes } from '../index.mjs'

const seed = 97
const at = '2027-03-19T09:00:00.000Z'
const route = visitRoutes({ mode: 'hybrid', seed, sample: 0 })

async function readingClub() {
  const actors = { jo: {}, sam: {}, may: {} }
  const events = []
  const random = randomStream(seed, 'page')
  function mark({ at, elapsed }) {
    const devices = elapsed === 30 ? ['tablet', 'phone'] : ['phone', 'tablet']
    for (const actor of Object.keys(actors)) {
      const device = devices.shift()
      events.push({
        actor,
        at,
        device,
        milestone: !!device,
        resources: device ? [device] : [],
        page: elapsed + 1 + Math.floor(random() * 5)
      })
    }
  }
  mark({ at, elapsed: 0 })
  await advanceDuration({ at, seconds: 60, clock: calendar(), sample: mark })
  return { actors, events, seed }
}

async function replay(plan, runners) {
  const folder = await mkdtemp(join(tmpdir(), 'reading-'))
  const clock = calendar()
  const intervals = []
  let active = 0
  let peak = 0
  try {
    const run = await drive(
      plan,
      {
        advanceTo: clock.advanceTo,
        readTime: clock.now,
        async perform({ actor, device, mode, page }, member, id, { signal, runnerId }) {
          const path = join(folder, actor)
          const mark = [clock.now(), device ?? 'api', page].join(' ')
          const startMs = performance.now()
          peak = Math.max(peak, ++active)
          try {
            await appendFile(path, mark + '\n', { signal })
            const history = await readFile(path, { encoding: 'utf8', signal })
            intervals[id - 1] = { startMs, endMs: performance.now(), runnerId }
            return { mode, facts: { history }, passed: history.endsWith(mark + '\n') }
          } finally {
            active--
          }
        }
      },
      { runners, route }
    )
    assert.ok(run.passed)
    assert.equal(run.coverage.observed, plan.events.length)
    const state = {}
    for (const actor of Object.keys(plan.actors))
      state[actor] = (await readFile(join(folder, actor), 'utf8')).trim().split('\n')
    const first = intervals.slice(0, 2)
    const overlapMs = Math.max(
      0,
      Math.min(...first.map((i) => i.endMs)) - Math.max(...first.map((i) => i.startMs))
    )
    return {
      runners,
      elapsedMs: run.elapsedMs,
      peak,
      overlapMs,
      runnerIds: intervals.map((i) => i.runnerId),
      coverage: run.coverage,
      state
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

async function lateAcknowledgement(plan, runners) {
  const ack = Promise.withResolvers()
  const events = [plan.events[0], plan.events.at(-1)]
  const clock = calendar()
  let busy = false
  let attempts = 0
  const run = await drive(
    { ...plan, events },
    {
      advanceTo: clock.advanceTo,
      confirm() {
        busy = true
        return ack.promise
      },
      perform() {
        attempts++
      },
      release() {
        busy = false
      }
    },
    { runners, route, timeoutMs: 25 }
  )
  ack.resolve(events[0])
  await setImmediate()
  assert.equal(run.steps.length, 1)
  assert.equal(run.steps[0].error, 'Visit timed out')
  assert.equal(run.steps[0].mode, 'client+server')
  assert.equal(attempts, 0)
  assert.equal(busy, false)
  assert.equal(clock.now(), at)
  return { error: run.steps[0].error, mode: run.steps[0].mode, attempts, busy, at: clock.now() }
}

export async function compareRunners(runners) {
  if (!Number.isSafeInteger(runners) || runners < 2) throw Error('Choose at least two runners')
  const plan = await readingClub()
  const { state, ...serial } = await replay(plan, 1)
  const { state: other, ...parallel } = await replay(plan, runners)
  assert.equal(serial.peak, 1)
  assert.equal(serial.overlapMs, 0)
  assert.ok(parallel.overlapMs > 0)
  assert.equal(parallel.peak, Math.min(3, runners))
  assert.deepEqual(other, state)
  return { seed, serial, parallel, state, matching: true, late: await lateAcknowledgement(plan, runners) }
}
