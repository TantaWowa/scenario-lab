import { setTimeout as delay } from 'node:timers/promises'
import { randomStream } from '../kernel.mjs'

export function tick(instant) {
  const value = Date.parse(instant)
  if (typeof instant !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(instant) || !Number.isFinite(value))
    throw Error('Times must include an explicit timezone')
  return value
}

export function calendar({ participants = [], speed = 0, signal } = {}) {
  if (!Number.isFinite(speed) || speed < 0) throw Error('Speed must be zero or a positive time multiplier')
  let first,
    started,
    current,
    moving = false
  async function advanceTo(instant) {
    if (moving) throw Error('Wait for the current time change to finish')
    const value = tick(instant)
    if (value < current) throw Error('Cannot rewind a live run')
    if (value === current) return
    const iso = new Date(value).toISOString()
    signal?.throwIfAborted()
    moving = true
    first ??= value
    started ??= performance.now()
    try {
      while (speed) {
        const remaining = started + (value - first) / speed - performance.now()
        if (remaining <= 0) break
        await delay(Math.min(remaining, 60000), undefined, { signal })
      }
      for (const actor of participants) await actor.advanceTo?.(iso)
      current = value
    } finally {
      moving = false
    }
  }
  return { advanceTo, now: () => (current == null ? undefined : new Date(current).toISOString()) }
}

const paths = ['server-only', 'client+server']
const named = (value) => typeof value === 'string' && value.trim()

export function visitRoutes({ mode, seed, sample = 0.1, client, server = 'API' }) {
  if (![...paths, 'hybrid'].includes(mode)) throw Error('Choose server-only, client+server or hybrid')
  if (!Number.isInteger(seed) || seed < 1 || seed > 4294967295) throw Error('Use a positive 32-bit seed')
  if (!Number.isFinite(sample) || sample < 0 || sample > 1)
    throw Error('Choose a sample fraction from 0 to 1')
  if (!named(server) || (client !== undefined && !named(client))) throw Error('Name the target platforms')
  return (event) => {
    const { actor, at, visitId, force, milestone, reason } = event
    const device = event.device ?? event.action?.device
    const platform = event.platform ?? client ?? device ?? 'Client'
    if (!named(actor) || !named(platform)) throw Error('Name the actor and target platform')
    if (visitId !== undefined && !named(visitId) && !Number.isSafeInteger(visitId))
      throw Error('Use a stable visit ID')
    if (force !== undefined && !paths.includes(force))
      throw Error('Force a server-only or client+server visit')
    if (milestone !== undefined && typeof milestone !== 'boolean') throw Error('Use a boolean milestone')
    if (reason !== undefined && !named(reason)) throw Error('Supply a routing reason')
    const api = (reason) => ({ mode: 'server-only', platform: server, reason })
    const app = (reason) => ({ mode: 'client+server', platform, reason })
    if (mode === 'server-only') return api('Server-only run')
    if (mode === 'client+server') return app('Connected run')
    if (force === 'server-only') return api(reason || 'Required server visit')
    if (force === 'client+server') return app(reason || 'Required client visit')
    if (milestone) return app(reason || 'Milestone')
    const key = JSON.stringify([actor, device, visitId ?? tick(at)])
    return randomStream(seed, key)() < sample ? app('Seeded sample') : api('Outside seeded sample')
  }
}

function nextBatch(queue, runners) {
  const batch = []
  const actors = new Set()
  const busy = new Set()
  const { time } = queue.at(-1)
  while (batch.length < runners && queue.at(-1)?.time === time) {
    const { actor, resources } = queue.at(-1).event
    if (resources === undefined) {
      if (!batch.length) batch.push(queue.pop())
      break
    }
    if (actors.has(String(actor)) || resources.some((key) => busy.has(key))) break
    actors.add(String(actor))
    for (const key of resources) busy.add(key)
    batch.push(queue.pop())
  }
  return batch
}

function visitDeadline(timeoutMs, parent) {
  const deadline = new AbortController()
  const signal = parent ? AbortSignal.any([parent, deadline.signal]) : deadline.signal
  let expires = timeoutMs ? performance.now() + timeoutMs : Infinity
  let timer = timeoutMs && setTimeout(() => deadline.abort(), timeoutMs)
  const cancelled = Promise.withResolvers()
  signal.addEventListener('abort', cancelled.resolve, { once: true })
  async function wait(value) {
    const result = await Promise.race([value, cancelled.promise])
    if (performance.now() >= expires) deadline.abort()
    signal.throwIfAborted()
    return result
  }
  async function pause(handoff) {
    const remaining = expires - performance.now()
    clearTimeout(timer)
    try {
      signal.throwIfAborted()
      return await handoff()
    } finally {
      expires = performance.now() + remaining
      if (timeoutMs && !signal.aborted) timer = setTimeout(() => deadline.abort(), remaining)
    }
  }
  function stop() {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancelled.resolve)
  }
  return { signal, wait, stop, pause }
}

export async function drive(
  { actors, events, name, seed },
  adapter,
  {
    speed = 0,
    signal,
    limit = 20_000,
    onStep,
    route,
    runners = 1,
    timeoutMs = runners > 1 ? 30_000 : undefined
  } = {}
) {
  if (!Number.isSafeInteger(runners) || runners < 1) throw Error('Use a positive integer runner count')
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647))
    throw Error('Use a timeout from 1 to 2147483647 milliseconds')
  const clock = calendar({ participants: [adapter], speed, signal })
  const steps = []
  const queue = []
  let sequence = 0
  function add(event, parent) {
    const time = tick(event.at)
    if (!event.actor || !Object.hasOwn(actors, event.actor)) throw Error('Unknown actor ' + event.actor)
    if (['facts', 'image', 'video', 'error'].some((key) => Object.hasOwn(event, key)))
      throw Error('Keep observations separate from planned actions')
    const { resources } = event
    if (resources !== undefined && (!Array.isArray(resources) || !resources.every(named)))
      throw Error('Supply an array of named resources')
    if (++sequence > limit) throw Error('Scenario action limit exceeded')
    const input = { ...structuredClone(event), at: new Date(time).toISOString() }
    if (route !== undefined) {
      const { mode, platform, reason } = route(structuredClone(input))
      if (!paths.includes(mode) || !named(platform) || !named(reason))
        throw Error('Identify the visit mode, platform and routing reason')
      Object.assign(input, { mode, platform, reason })
    }
    queue.push({ event: input, parent, time, sequence })
  }
  for (const event of events) add(event)
  if (!queue.length) throw Error('Empty scenario')
  if (typeof adapter.perform !== 'function') throw Error('Supply a perform hook')
  const coverage = { planned: queue.length, attempted: 0, observed: 0 }
  const order = (a, b) => b.time - a.time || b.sequence - a.sequence
  queue.sort(order)
  const started = performance.now()

  async function dispatch({ event, parent, sequence: position, clockFailure }, index) {
    const actor = actors[event.actor]
    const step = {
      ...structuredClone(event),
      id: steps.length + index + 1,
      runnerId: index + 1,
      parent,
      device: event.device ?? event.action?.device ?? event.platform,
      planIndex: parent ? undefined : position - 1,
      attempted: false,
      observed: false,
      startMs: performance.now() - started
    }
    const deadline = visitDeadline(timeoutMs, signal)
    const { wait } = deadline
    const context = { step, runnerId: step.runnerId, signal: deadline.signal, pause: deadline.pause }
    let reactions = []
    try {
      if (clockFailure) {
        step.error = 'Clock failed'
      } else {
        deadline.signal.throwIfAborted()
        step.attempted = true
        const result = await wait(adapter.perform(event, actor, step.id, context))
        for (const key of ['facts', 'snapshots']) {
          if (result?.[key] !== undefined) step[key] = structuredClone(result[key])
        }
        for (const key of ['image', 'video', 'session', 'completedAt', 'evidence']) {
          if (result?.[key] !== undefined) step[key] = result[key]
        }
        step.observed = !!(Object.keys(step.facts ?? {}).length || Object.keys(step.snapshots ?? {}).length ||
          step.image || step.video || step.evidence?.length)
        if (adapter.react) reactions = (await wait(adapter.react(event, result, actor, context))) ?? []
      }
    } catch (error) {
      step.error = 'Action failed'
      if (!deadline.signal.aborted && adapter.failureEvidence) {
        try {
          const capture = await wait(adapter.failureEvidence(event, step.id, error, context))
          for (const key of ['facts', 'image', 'video', 'evidence']) {
            if (capture?.[key] !== undefined) step[key] ??= structuredClone(capture[key])
          }
        } catch {
          step.captureFailed = true
        }
      }
    } finally {
      deadline.stop()
      if (deadline.signal.aborted) step.error = signal?.aborted ? 'Visit cancelled' : 'Visit timed out'
      try {
        if (!clockFailure) await adapter.release?.(event, step.id, context)
      } catch {
        step.error ??= 'Release failed'
        step.releaseFailed = true
      }
      step.endMs = performance.now() - started
      step.elapsedMs = Math.round(step.endMs - step.startMs)
    }
    return { step, reactions }
  }

  while (queue.length && !signal?.aborted) {
    let clockFailure
    try {
      await clock.advanceTo(queue.at(-1).event.at)
    } catch {
      clockFailure = true
    }
    const batch = nextBatch(queue, runners)
    if (clockFailure) for (const entry of batch) entry.clockFailure = true
    const results = await Promise.all(batch.map(dispatch))
    let added = false
    for (const { step, reactions } of results) {
      if (!step.parent && step.attempted) coverage.attempted++
      if (!step.parent && step.observed) coverage.observed++
      try {
        for (const reaction of reactions) {
          add(reaction, step.id)
          added = true
        }
      } catch {
        step.error = 'Schedule failed'
      }
      steps.push(step)
      if (onStep) {
        try {
          Promise.resolve(onStep(step)).catch(() => { step.recordingError = true })
        } catch {
          step.recordingError = true
        }
      }
    }
    if (added) queue.sort(order)
  }
  return {
    name,
    seed,
    steps,
    coverage,
    elapsedMs: performance.now() - started
  }
}
