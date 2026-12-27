import { deviceSessions } from '../lib/device.mjs'
import { calendar } from '../lib/time.mjs'

function screen() {
  const profiles = new Map()
  const visited = new Set()
  let current
  const pool = deviceSessions({
    open({ actor, profile, mode, at }) {
      current = profiles.get(profile) ?? { actor, visits: 0 }
      return { profile, at, session: profiles.has(profile), restored: mode === 'resume' }
    },
    capture({ profile }) {
      profiles.set(profile, current)
      return { profile, session: true, hasLocation: true }
    }
  })
  return async ({ actor, device, at }) => {
    await pool.changeUser({ actor, device, at, mode: visited.has(actor) ? 'resume' : 'new' })
    visited.add(actor)
    current.visits++
    return current
  }
}

export function festivalDriver() {
  const clock = calendar()
  const catalog = new Set(['eclipse'])
  const screens = new Map()
  const active = new Map()
  const progress = new Map()
  return {
    fixture: true,
    advanceTo: clock.advanceTo,
    readTime: clock.now,
    async confirm(event) {
      const { actor, mode, device } = event
      if (mode === 'server-only') return { actor, mode, at: clock.now() }
      if (!screens.has(device)) screens.set(device, screen())
      const local = await screens.get(device)(event)
      active.set(event.visitId, { local, device, visitId: event.visitId })
      return { actor: local.actor, mode, at: clock.now() }
    },
    perform({ action, mode, params, actor, visitId, captures }) {
      const client = active.get(visitId)
      const local = client?.local
      const reading = (value, extra) => ({ value, source: 'fixture', at: clock.now(), ...extra })
      const { film, seconds, topic } = params
      const facts = {}
      const snapshots = {}
      if (action === 'publish') {
        catalog.add(film)
        facts.published = reading(catalog.has(film), { item: film })
      } else if (action === 'play') {
        if (!catalog.has(film)) throw Error('Film unavailable')
        progress.set(actor, { film, position: seconds })
        if (local) {
          Object.assign(local, progress.get(actor))
          client.screen = 'player'
        }
        const player = local ?? progress.get(actor)
        facts.position = reading(player.position, { item: player.film, unit: 's' })
        if (captures.includes('player')) snapshots.player = { ...player }
      } else if (action === 'browse') {
        if (local) client.screen = 'shelf'
        const films = topic === 'craft' ? [] : [...catalog]
        facts.visible = reading(films.length > 0, { item: topic })
        if (captures.includes('shelf')) snapshots.shelf = { films, ...local }
      } else throw Error('Unsupported festival action')
      return { mode, facts, snapshots }
    },
    readLocation({ runId, visitId }) {
      const { local, screen, device } = active.get(visitId)
      const { actor, film, position } = local
      const reading = { runId, visitId, actor, device, session: actor + ':' + device, at: clock.now(), screen }
      if (screen === 'player') return { ...reading, params: { film }, state: { seconds: position } }
      return reading
    },
    release({ visitId }) {
      active.delete(visitId)
    }
  }
}
