import { randomUUID } from 'node:crypto'
import { observeLocation } from './locations.mjs'
import { drive } from './time.mjs'

export async function runJourney(plan, adapter, options = {}) {
  const fixture = adapter.fixture === true
  const runId = plan.events.some(event => event.capture) ? randomUUID() : undefined
  const requests = new Map()
  const events = plan.events.map(event => {
    const { expect, capture, screen, ...input } = event
    if (capture) requests.set(event.visitId, event)
    return input
  })
  const captures = new Map()
  const driver = {
    advanceTo: adapter.advanceTo?.bind(adapter),
    react: adapter.react?.bind(adapter),
    failureEvidence: adapter.failureEvidence?.bind(adapter),
    release: adapter.release?.bind(adapter),
    async perform(event, actor, index, context) {
      const result = await adapter.perform(event, actor, index, context)
      const request = requests.get(event.visitId)
      if (request) {
        const identity = { runId, session: result?.session ?? event.session, instance: result?.instance }
        captures.set(index, observeLocation(request, plan.destinations[request.screen], adapter, context, identity))
      }
      return result
    }
  }
  const run = await drive({ ...plan, events }, driver, options)
  const observations = []
  for (const step of run.steps) {
    const { id, visitId, actor, device, action, session, at, mode } = step
    if (captures.has(id)) {
      const { location, evidence } = await captures.get(id)
      step.location = location
      if (evidence) step.evidence = evidence.concat(step.evidence ?? [])
    }
    for (const [name, reading] of Object.entries(step.facts ?? {})) {
      const rule = plan.observations?.[action]?.[name]
      if (!rule || reading == null) continue
      const { value, at: sampledAt, source, unit, item, occurredAt, receivedAt } =
        typeof reading === 'object' ? reading : {}
      observations.push({
        visitId, actor, device, action, session, name, type: rule.type, value: value ?? reading,
        at: sampledAt ?? at, source: source ?? (fixture ? 'fixture' : mode === 'server-only' ? 'server' : 'device'),
        unit: unit ?? rule.unit, item, occurredAt, receivedAt, evidence: 'run.json#/steps/' + (id - 1) + '/facts/' + name
      })
    }
  }
  return { ...run, runId, project: plan.project, fixture, observations }
}
