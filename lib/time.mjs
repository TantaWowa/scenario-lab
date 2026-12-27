import { setTimeout as delay } from 'node:timers/promises'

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

export async function drive(
  { actors, events, name, seed },
  adapter,
  { speed = 0, signal, limit = 20_000, onStep } = {}
) {
  const clock = calendar({ participants: [adapter], speed, signal })
  const steps = []
  const queue = []
  let sequence = 0
  function add(event, parent) {
    const time = tick(event.at)
    if (!Object.hasOwn(actors, event.actor)) throw Error('Unknown actor ' + event.actor)
    if (++sequence > limit) throw Error('Scenario action limit exceeded')
    const row = { event: { ...event, at: new Date(time).toISOString() }, parent, time, sequence }
    queue.push(row)
  }
  for (const event of events) add(event)
  if (!queue.length) throw Error('Empty scenario')
  const order = (a, b) => b.time - a.time || b.sequence - a.sequence
  queue.sort(order)
  while (queue.length) {
    signal?.throwIfAborted()
    const { event, parent } = queue.pop()
    const actor = actors[event.actor]
    const step = { ...event, id: steps.length + 1, parent }
    const began = performance.now()
    let acting = false
    try {
      await clock.advanceTo(event.at)
      acting = true
      const evidence = await adapter.perform(event, actor, step.id)
      acting = false
      if (!evidence?.facts) throw Error('An adapter must return observed facts')
      step.facts = evidence.facts
      if (evidence.image) step.image = evidence.image
      if (evidence.video) step.video = evidence.video
      const reactions = (await adapter.react?.(event, evidence, actor)) ?? []
      for (const reaction of reactions) add(reaction, step.id)
      if (reactions.length) queue.sort(order)
    } catch (error) {
      step.error = acting ? 'Action failed' : 'Clock, evidence or schedule failed'
      try {
        const evidence = await adapter.failureEvidence?.(event, step.id, error)
        if (evidence?.facts) step.facts = evidence.facts
        if (evidence?.image) step.image = evidence.image
        if (evidence?.video) step.video = evidence.video
      } catch {
        step.captureFailed = true
      }
      if (!acting || !adapter.continueAfterFailure?.(event, error)) break
    } finally {
      step.elapsedMs = Math.round(performance.now() - began)
      steps.push(step)
      await onStep?.(step)
    }
  }
  return { name, seed, steps, passed: !steps.some((step) => step.error) }
}
