import {
  captureScreen,
  check,
  id,
  locationValue,
  record,
  text,
  validateCapabilities
} from './definitions.mjs'
import { media } from './report-fields.mjs'
import { tick } from './time.mjs'

const mismatch = Symbol('mismatch')

function destination(reading, event, rules, ...baselines) {
  const { screen, params = {}, state = {} } = reading
  if (screen !== event.screen) throw mismatch
  const keys = rules.params ?? []
  record(params, 'params', keys)
  for (const key of keys) if (params[key] !== event.params[key]) throw mismatch
  record(state, 'state', Object.keys(rules.state ?? {}))
  for (const [key, rule] of Object.entries(rules.state ?? {})) {
    const value = state[key]
    locationValue(value, rule, key)
    for (const expected of [event.params[key], ...baselines.map((location) => location?.state[key])]) {
      if (expected === undefined || value === expected) continue
      if (
        !Number.isFinite(expected) ||
        rule.tolerance === undefined ||
        Math.abs(value - expected) > rule.tolerance
      )
        throw mismatch
    }
  }
  return { screen, params: { ...params }, state: { ...state } }
}

export async function observeLocation(event, rules, driver, context, identity, prior, restore) {
  const { session, device = event.device } = identity
  let { instance } = identity
  const { visitId, actor, capture, mode } = event
  const target = { runId: identity.runId, visitId, actor, device, session }
  const result = (status) => ({ location: { status } })
  if (capture.timing === 'disabled') return result('disabled')
  if (mode === 'server-only') return result('server-only')

  async function read() {
    context.signal?.throwIfAborted()
    const sample = await driver.readLocation({ ...target }, context)
    context.signal?.throwIfAborted()
    if (!sample) throw Error()
    if (Object.keys(target).some((key) => sample[key] !== target[key])) throw mismatch
    if (instance !== undefined && sample.instance !== instance) throw mismatch
    instance = sample.instance
    return sample
  }

  async function observe(previous) {
    const sample = await read()
    if (!sample.screen) throw Error()
    const measured = destination(sample, event, rules, prior, previous)
    const at = tick(sample.at)
    if (!prior && at < tick(event.at)) throw mismatch
    if (restore && at !== tick(prior.at)) throw mismatch
    const now = driver.readTime ? tick(await driver.readTime()) : prior ? at : tick(event.at)
    if (at !== now) throw mismatch
    return {
      ...measured,
      at: new Date(at).toISOString(),
      observedAt: new Date().toISOString(),
      hasCheckpoint: sample.hasCheckpoint === true
    }
  }

  try {
    if (prior) {
      const route = destination(prior, event, rules)
      await read()
      if (restore) {
        if (
          prior.hasCheckpoint !== true ||
          !driver.readTime ||
          !driver.verifyCheckpoint ||
          (await driver.restoreCheckpoint?.({ ...target }, context)) !== true
        )
          return result('checkpoint-unavailable')
        await read()
      }
      context.signal?.throwIfAborted()
      if ((await driver.openLocation({ ...target, ...route }, context)) !== true) return result('unavailable')
    }
    const location = await observe()
    if (!prior && capture.timing === 'deferred') return { location: { ...location, status: 'deferred' } }
    if (restore && (await driver.verifyCheckpoint({ ...target }, context)) !== true)
      return result('checkpoint-unavailable')
    context.signal?.throwIfAborted()
    if (prior && context.capture === false) return { location: { ...location, status: 'reopened' } }
    const image = await driver.captureScreen({ ...target }, context)
    const [reviewed] = media([image], 'screenshot')
    if (!reviewed || !/\.(png|jpe?g|webp)$/i.test(reviewed.file)) return result('unavailable')
    await observe(location)
    if (restore && (await driver.verifyCheckpoint({ ...target }, context)) !== true)
      return result('checkpoint-unavailable')
    context.signal?.throwIfAborted()
    return { location: { ...location, status: 'captured' }, evidence: [reviewed] }
  } catch (error) {
    return result(error === mismatch ? 'mismatch' : 'unavailable')
  }
}

function captureSource({ capabilities, plan, run, visitId }) {
  validateCapabilities(capabilities)
  const { runId } = run
  check(
    typeof runId === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(runId),
    'Run',
    'needs a valid ID'
  )
  check(
    typeof visitId === 'string' && /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(visitId),
    'Visit',
    'needs a valid ID'
  )
  const event = plan.events.find((row) => row.visitId === visitId)
  const step = run.steps.find((row) => row.visitId === visitId)
  check(plan.project === capabilities.project && run.project === plan.project, 'Project', 'does not match')
  check(
    event?.capture &&
      step?.observed === true &&
      step.mode === 'client+server' &&
      ['actor', 'device', 'action', 'mode', 'at'].every((key) => step[key] === event[key]),
    'Visit',
    'is unavailable'
  )
  check(
    Object.hasOwn(capabilities.actions, event.action) &&
      captureScreen(event, 'event', capabilities) === event.screen,
    'Screen',
    'is unavailable'
  )
  check(
    ['deferred', 'immediate'].includes(event.capture.timing) &&
      step.location?.status === (event.capture.timing === 'immediate' ? 'captured' : 'deferred'),
    'Location',
    'is unavailable'
  )
  const at = tick(step.location.at)
  check(at >= tick(step.at) && at <= tick(step.completedAt), 'Location', 'is outside the visit')
  const rules = capabilities.destinations[event.screen]
  id(event.actor, 'actor')
  return { event, prior: step.location, rules }
}

export function recordedLocation(input) {
  const { event, rules, prior } = captureSource(input)
  return { ...destination(prior, event, rules), devices: rules.devices ?? input.capabilities.devices,
    hasCheckpoint: prior.hasCheckpoint === true }
}

export async function reopenCapture(input, driver) {
  const { capabilities, run: { runId }, visitId, device, session, restore = false, signal, capture = true } = input
  const { event, rules, prior } = captureSource(input)
  check((rules.devices ?? capabilities.devices).includes(device), 'Unsupported device', device)
  text(session, 'session')
  check(typeof restore === 'boolean', 'restore', 'requires a boolean')
  check(typeof capture === 'boolean', 'capture', 'requires a boolean')
  const target = { runId, device, session }
  const receipt = await observeLocation(event, rules, driver, { signal, capture }, target, prior, restore)
  const confirmed = ['captured', 'reopened'].includes(receipt.location.status)
  return {
    ...target,
    visitId,
    actor: event.actor,
    provenance: confirmed ? (restore ? 'restored' : 'recreated') : 'unverified',
    ...receipt
  }
}
