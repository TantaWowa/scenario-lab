import { setTimeout as delay } from 'node:timers/promises'
import { randomStream } from '../kernel.mjs'

function tick(instant) {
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
    failed = false,
    moving = false
  async function advanceTo(instant) {
    if (failed) throw Error('Reset after a clock failure')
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
      for (const actor of participants) await actor.drain?.()
      for (const actor of participants) await actor.advanceTo(iso)
      for (const actor of participants) {
        if (actor.readTime && tick(await actor.readTime()) !== value) throw Error('Clock disagrees at ' + iso)
      }
      for (const actor of participants) await actor.settle?.()
      current = value
    } catch (error) {
      failed = true
      throw error
    } finally {
      moving = false
    }
  }
  return { advanceTo, now: () => (current == null ? undefined : new Date(current).toISOString()) }
}

const paths = ['server-only', 'client+server']
const named = (value) => typeof value === 'string' && value.trim()
const disagrees = (visit, reading) =>
  ['mode', 'platform'].some((field) => reading?.[field] !== undefined && reading[field] !== visit[field])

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
    if (milestone || event.captures?.length) return app(reason || 'Milestone')
    const key = JSON.stringify([actor, device, visitId ?? tick(at)])
    return randomStream(seed, key)() < sample ? app('Seeded sample') : api('Outside seeded sample')
  }
}

export async function drive(
  { actors, events, name, seed },
  adapter,
  { speed = 0, signal, limit = 20_000, onStep, requireConfirmation = false, route } = {}
) {
  const clock = calendar({ participants: [adapter], speed, signal })
  const steps = []
  const queue = []
  let sequence = 0
  function add(event, parent) {
    const time = tick(event.at)
    if (!event.actor || !Object.hasOwn(actors, event.actor)) throw Error('Unknown actor ' + event.actor)
    if (['facts', 'image', 'video', 'error'].some((key) => Object.hasOwn(event, key)))
      throw Error('Keep observations separate from planned actions')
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
  const confirm = requireConfirmation || 'confirm' in adapter
  const actionFailure = 'Action failed'
  const coverage = { planned: queue.length, attempted: 0, observed: 0 }
  const order = (a, b) => b.time - a.time || b.sequence - a.sequence
  queue.sort(order)
  while (queue.length) {
    signal?.throwIfAborted()
    const { event, parent, time, sequence: position } = queue.pop()
    const actor = actors[event.actor]
    const step = {
      ...structuredClone(event),
      id: steps.length + 1,
      parent,
      planIndex: parent ? undefined : position - 1,
      attempted: false,
      observed: false
    }
    const began = performance.now()
    let failure = 'Clock failed'
    try {
      await clock.advanceTo(event.at)
      if (confirm) {
        failure = 'Identity not confirmed'
        const reading = await adapter.confirm(structuredClone(event), actor, step.id)
        if (reading?.actor !== event.actor) throw Error(failure)
        failure = 'Clock not confirmed'
        if (tick(reading.at) !== time) throw Error(failure)
        failure = 'Execution route not confirmed'
        if (route && disagrees(step, reading)) throw Error(failure)
      }
      failure = actionFailure
      step.attempted = true
      const evidence = await adapter.perform(event, actor, step.id)
      failure = 'Execution route not confirmed'
      if (route && disagrees(step, evidence)) throw Error(failure)
      failure = 'Missing observed facts'
      if (!evidence?.facts || typeof evidence.facts !== 'object' || !Object.keys(evidence.facts).length)
        throw Error(failure)
      step.facts = structuredClone(evidence.facts)
      step.observed = true
      if (evidence.image) step.image = evidence.image
      if (evidence.video) step.video = evidence.video
      failure = 'Observed outcome failed'
      if (evidence.passed !== undefined && (await evidence.passed) !== true) throw Error(failure)
      failure = 'Schedule failed'
      const reactions = (await adapter.react?.(event, evidence, actor)) ?? []
      for (const reaction of reactions) add(reaction, step.id)
      if (reactions.length) queue.sort(order)
    } catch (error) {
      step.error = failure
      try {
        const evidence = await adapter.failureEvidence?.(event, step.id, error)
        if (!step.observed && evidence?.facts) step.facts = evidence.facts
        if (evidence?.image) step.image = evidence.image
        if (evidence?.video) step.video = evidence.video
      } catch {
        step.captureFailed = true
      }
      if (failure !== actionFailure || (await adapter.continueAfterFailure?.(event, error)) !== true) break
    } finally {
      if (!parent && step.attempted) coverage.attempted++
      if (!parent && step.observed) coverage.observed++
      step.elapsedMs = Math.round(performance.now() - began)
      steps.push(step)
      await onStep?.(step)
    }
  }
  return { name, seed, steps, coverage, passed: !steps.some((step) => step.error) }
}
