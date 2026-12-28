import { randomUUID } from 'node:crypto'

const key = ({ actor, device }) => JSON.stringify([actor, device])

export function sessionActions() {
  const sessions = new Map()
  return async function enter(visit, record, { readState, act, initialAction }) {
    const id = key(visit)
    const session = record.session = { previous: sessions.get(id)?.state }
    sessions.set(id, session)
    const state = await readState()
    session.atOpen = session.state = state
    const rule = visit.whenStateAction
    if (initialAction === undefined && rule?.states.includes(state)) session.action = rule.action
    const action = initialAction ?? session.action
    if (action) {
      const attempt = session.attempt = { action, at: new Date().toISOString() }
      const observed = await act(action)
      if (observed != null) session.state = attempt.state = observed
    }
    return session
  }
}

const valid = (value) => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)
const validate = (row) => {
  if (!valid(row?.actor) || !valid(row?.device)) throw Error('Use actor and logical device aliases')
}
const matches = (visit, result) =>
  result?.profile === visit.profile &&
  ['actor', 'device', 'visitId'].every((field) => !Object.hasOwn(result, field) || result[field] === visit[field])

export function deviceSessions({ open, capture, registry = [] }) {
  if (typeof open !== 'function' || typeof capture !== 'function') throw Error('Supply open and capture hooks')
  const saved = new Map()
  const profiles = new Set()
  for (const row of registry) {
    validate(row)
    const { actor, device, profile, hasLocation, session } = row
    if (
      typeof session !== 'boolean' ||
      (!session && hasLocation) ||
      !valid(profile) ||
      typeof hasLocation !== 'boolean' ||
      saved.has(key(row)) ||
      profiles.has(profile)
    )
      throw Error('Invalid or duplicate device profile')
    profiles.add(profile)
    saved.set(key(row), { actor, device, profile, hasLocation, session })
  }
  let active,
    last,
    busy = false

  function assertCurrent(reading) {
    if (!active || reading?.visitId !== active.visitId) throw Error('Stale device request')
    if (reading.actor !== active.actor || !matches(active, reading)) throw Error('Unexpected device identity')
  }

  async function serial(work) {
    if (busy) throw Error('Wait for the previous visit boundary')
    busy = true
    try {
      return await work()
    } finally {
      busy = false
    }
  }

  async function save() {
    if (!active) return
    const { actor, device, profile } = active
    const outgoing = active
    active = undefined
    let result
    try {
      result = await capture({ ...outgoing })
    } catch (error) {
      if (!saved.has(key(outgoing))) saved.set(key(outgoing), { actor, device, profile })
      throw error
    }
    if (
      !matches(outgoing, result) ||
      typeof result.session !== 'boolean' ||
      (!result.session && result.hasLocation) ||
      typeof result.hasLocation !== 'boolean'
    )
      throw Error('The app did not save this profile')
    saved.set(key(outgoing), { actor, device, profile, session: result.session, hasLocation: result.hasLocation })
  }

  async function changeUser(visit) {
    validate(visit)
    const { actor, device, mode, at } = visit
    if (!['new', 'cold', 'resume'].includes(mode)) throw Error('Choose new, cold or resume')
    const time = Date.parse(at)
    if (typeof at !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(at) || !Number.isFinite(time) || time < last)
      throw Error('Provide a chronological, zoned visit time')
    return serial(async () => {
      await save()
      const previous = saved.get(key({ actor, device }))
      if (mode === 'new' && previous) throw Error('An existing profile cannot be replaced')
      if (mode !== 'new' && !previous) throw Error('Missing saved session')
      const profile = previous?.profile ?? randomUUID()
      const request = {
        visitId: randomUUID(),
        actor,
        device,
        profile,
        mode,
        at: new Date(time).toISOString(),
        restart: last == null || mode === 'cold'
      }
      let result
      try {
        result = await open({ ...request })
      } catch (error) {
        if (!previous) saved.set(key(request), { actor, device, profile })
        throw error
      }
      if (!matches(request, result)) throw Error('Unexpected device profile')
      active = request
      last = time
      return { ...request }
    })
  }

  async function checkpoint() {
    return serial(async () => {
      await save()
      return Array.from(saved.values()).filter(row => row.session !== undefined).map(row => ({ ...row }))
    })
  }

  return { changeUser, checkpoint, assertCurrent }
}
