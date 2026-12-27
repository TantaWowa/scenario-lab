import { randomUUID } from 'node:crypto'
import { scalar } from './definitions.mjs'
import { observeLocation } from './locations.mjs'
import { drive, tick } from './time.mjs'

export function matches(value, expected) {
  if (typeof expected !== 'object') return value === expected
  if ('not' in expected) return value !== expected.not
  return Math.abs(value - expected.equals) <= expected.tolerance
}

function observation(event, name, rule, reading, fixture) {
  const { visitId, actor, device, action } = event
  const { at, source, value, session = event.session, unit, item, occurredAt, receivedAt } = reading ?? {}
  scalar(value, rule, name)
  if (rule.unit && unit !== rule.unit) throw Error(name + ' requires ' + rule.unit + ', received ' + (unit ?? 'no unit'))
  const sources = fixture ? ['fixture'] : event.mode === 'server-only' ? ['server'] : ['device', 'server']
  if (!sources.includes(source)) throw Error('Unexpected observation source for ' + name)
  const sampled = tick(at)
  if (sampled < tick(event.at) || sampled > tick(event.completedAt))
    throw Error('Wrong observation time for ' + name)
  const received = receivedAt === undefined ? sampled : tick(receivedAt)
  if (received > sampled || (occurredAt !== undefined && tick(occurredAt) > received))
    throw Error('Invalid occurrence or receipt time for ' + name)
  if (session !== event.session) throw Error('Wrong session for ' + name)
  for (const key of ['actor', 'device', 'visitId'])
    if (key in reading && reading[key] !== event[key]) throw Error('Wrong ' + key + ' for ' + name)
  for (const field of [session, unit, item])
    if (field !== undefined && (typeof field !== 'string' || !field.trim()))
      throw Error('Invalid metadata for ' + name)
  return {
    visitId,
    actor,
    device,
    session,
    action,
    name,
    type: rule.type,
    value,
    at,
    source,
    unit,
    item,
    occurredAt,
    receivedAt
  }
}

function assess(event, rules, step, fixture) {
  const { visitId } = event
  const evidence = step && 'run.json#/steps/' + (step.id - 1)
  const checks = []
  const observations = []
  let failure = step ? step.error : 'Visit did not run'
  if (step?.observed) {
    for (const [name, rule] of Object.entries(rules)) {
      if (!Object.hasOwn(step.facts, name)) continue
      try {
        const actual = observation(step, name, rule, step.facts[name], fixture)
        observations.push({ ...actual, evidence: evidence + '/facts/' + name })
      } catch (error) {
        failure ??= error.message
      }
    }
    const source = fixture ? 'fixture' : event.mode === 'server-only' ? 'server' : 'device'
    if (Object.keys(rules).length && !observations.some((row) => row.source === source)) {
      failure ??= 'Missing ' + source + ' observation'
      step.observed = false
    }
  }
  checks.push({ visitId, kind: 'action', name: event.action, passed: !failure, detail: failure, evidence })
  for (const [name, expected] of Object.entries(event.expect)) {
    const actual = observations.find((row) => row.name === name)
    const passed = !failure && !!actual && matches(actual.value, expected)
    checks.push({
      visitId,
      kind: 'expectation',
      name,
      expected,
      actual: actual?.value,
      passed,
      detail: failure ?? (!actual ? 'Missing observation' : passed ? undefined : 'Unexpected value'),
      evidence: actual?.evidence ?? evidence
    })
  }
  for (const name of event.captures) {
    const snapshot = step?.snapshots?.[name]
    const captured = !!snapshot && typeof snapshot === 'object' && Object.keys(snapshot).length > 0
    checks.push({
      visitId,
      kind: 'capture',
      name,
      passed: !failure && captured,
      detail: failure ?? (captured ? undefined : 'Missing capture'),
      evidence: captured
        ? evidence + '/snapshots/' + encodeURIComponent(name.replaceAll('~', '~0').replaceAll('/', '~1'))
        : evidence
    })
  }
  if (event.capture && event.capture.timing !== 'disabled' && event.mode !== 'server-only') {
    const status = step?.location?.status ?? 'unavailable'
    checks.push({
      visitId,
      kind: 'capture',
      name: event.capture.point,
      passed: !failure && ['deferred', 'captured'].includes(status),
      detail: failure ?? status,
      evidence: step?.location ? evidence + '/location' : evidence
    })
  }
  return { checks, observations }
}

export async function runJourney(plan, adapter, { runners, speed, signal, timeoutMs, onStep } = {}) {
  const requests = new Map()
  const events = plan.events.map(({ expect, capture, screen, ...input }) => {
    if (capture) requests.set(input.visitId, { ...input, capture, screen })
    return input
  })
  const runId = requests.size ? randomUUID() : undefined
  const visits = new Map()
  const passed = new Set()
  const fixture = adapter.fixture === true
  const driver = {
    async confirm(event, ...args) {
      const blocked = event.dependsOn.find((id) => !passed.has(id))
      if (blocked) {
        visits.set(event.visitId, { error: 'Unmet prerequisite ' + blocked })
        return
      }
      const confirmation = await adapter.confirm(event, ...args)
      const { session = event.session, device = event.device } = confirmation
      if (device !== event.device || typeof session !== 'string' || !session.trim())
        throw Error('Wrong device or session')
      visits.set(event.visitId, { session, instance: confirmation.instance })
      return confirmation
    },
    async perform(event, actor, index, context) {
      const visit = visits.get(event.visitId)
      const request = requests.get(event.visitId)
      const result = await adapter.perform(event, actor, index, context)
      if (!result?.mode) throw Error('Confirm the execution mode')
      if (request && result.mode === request.mode && (result.platform ?? request.platform) === request.platform) {
        const identity = { runId, session: visit.session, instance: visit.instance }
        const location = await observeLocation(request, plan.destinations[request.screen], adapter, context, identity)
        Object.assign(visit, location)
      }
      const completedAt = adapter.readTime ? await adapter.readTime() : event.at
      if (tick(completedAt) < tick(event.at)) throw Error('Clock moved backwards')
      visit.completedAt = completedAt
      return result
    }
  }
  for (const hook of ['advanceTo', 'drain', 'settle', 'readTime', 'failureEvidence', 'release'])
    if (adapter[hook]) driver[hook] = adapter[hook].bind(adapter)
  const checks = []
  const observations = []
  function evaluate(event, step) {
    const result = assess(event, plan.observations[event.action], step, fixture)
    checks.push(...result.checks)
    observations.push(...result.observations)
    if (result.checks.every((check) => check.passed)) passed.add(event.visitId)
  }
  const run = await drive({ ...plan, events }, driver, {
    runners,
    speed,
    signal,
    timeoutMs,
    requireConfirmation: true,
    route: (event) => event,
    async onStep(step) {
      const { instance, ...confirmed } = visits.get(step.visitId) ?? {}
      Object.assign(step, confirmed)
      evaluate(plan.events[step.planIndex], step)
      step.passed = passed.has(step.visitId)
      await onStep?.(step)
    }
  })
  run.coverage.observed = run.steps.filter((step) => step.observed).length
  for (const event of plan.events.slice(run.steps.length)) evaluate(event)
  return {
    ...run,
    ...(runId && { runId }),
    project: plan.project,
    fixture,
    observations,
    checks,
    passed: run.passed && passed.size === events.length
  }
}
