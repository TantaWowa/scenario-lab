import { existsSync, readFileSync, statSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { tick } from './time.mjs'

const named = value => typeof value === 'string' && value.trim()
const identifier = value => (named(value) || Number.isSafeInteger(value)) ? String(value) : undefined
const isOperator = value => value === 'agent' || value === 'human'

export function selectManualVisit(visits, { id, actor, device, at, phase, operator: owner }, controls) {
  const key = identifier(id)
  const matches = visits.filter(visit => identifier(visit.visitId ?? visit.id) === key)
  const [visit] = matches
  if (!key || matches.length !== 1 || !named(actor) || !named(device) ||
      visit.actor !== actor || visit.device !== device || visit.at !== at)
    throw Error('Choose a unique visit from the current preview')
  tick(at)
  const action = visit.visitId == null ? visit.kind : visit.action
  const { manualDevices, manualActions, manualBefore = [] } = controls
  if (!manualDevices.includes(device) || !manualActions.includes(action))
    throw Error('Choose a device and action that support manual control')
  if (phase !== 'after' && !(phase === 'before' && manualBefore.includes(action)))
    throw Error('Choose a supported breakpoint phase')
  if (!isOperator(owner)) throw Error('Choose an agent or a human')
  return visit
}

function history(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8')).map(({ operator: owner, at }) => {
      if (!isOperator(owner)) throw Error()
      if (at === undefined) return { operator: owner }
      tick(at)
      return { operator: owner, at }
    })
  } catch {
    throw Error('Invalid operator transfers')
  }
}

function notify(message) {
  if (!message) return console.log('Released')
  const { visitId, actor, at, device, name, until, simulatorId, simulator, leaseFile, phase, operator } = message
  console.log('Manual ' + JSON.stringify({ visitId, actor, at, device, name, until, simulatorId, simulator, leaseFile, phase, operator }))
}

export async function holdManualVisit(manual, details, { stop, signal, announce = notify, onPoll }) {
  const { phase, operator } = manual
  const { until } = details
  const file = stop + '.transfers'
  const stopped = () => signal?.aborted || existsSync(stop)
  function read() {
    let outcome
    if (stopped()) outcome = 'stopped'
    else if (statSync(stop + '.resume', { throwIfNoEntry: false })?.mtimeMs < until) outcome = 'resumed'
    else if (Date.now() >= until) outcome = 'expired'
    if (existsSync(file)) manual.transfers = history(file)
    const transfers = manual.transfers ?? []
    return { operator: transfers.at(-1)?.operator ?? operator, transfers, outcome }
  }

  manual.startedAt = new Date().toISOString()
  try {
    if (!named(stop) || !Number.isFinite(until)) throw Error('Supply the worker stop path and a finite cutoff')
    if (!isOperator(operator) || !['before', 'after'].includes(phase)) throw Error('Choose a phase and operator')
    if (stopped()) manual.outcome = 'stopped'
    else if (Date.now() >= until) manual.outcome = 'expired'
    else {
      await announce({ ...details, phase, operator })
      let state = read()
      while (!state.outcome) {
        await onPoll?.(read)
        const remaining = until - Date.now()
        if (remaining > 0 && !stopped()) await wait(Math.min(100, remaining))
        state = read()
      }
      manual.outcome = state.outcome
    }
    return manual
  } catch (error) {
    manual.outcome = 'interrupted'
    if (existsSync(file)) manual.transfers = history(file)
    throw error
  } finally {
    manual.endedAt = new Date().toISOString()
    await announce()
  }
}
