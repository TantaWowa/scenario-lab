import { DatabaseSync } from 'node:sqlite'
import { calendar, drive, visitRoutes } from '../index.mjs'

export async function checkProgress({ events, players, meta }) {
  const jo = players.find((person) => person.id === 'v01')
  const writes = events
    .filter((e) => e.player === jo.id && e.content === 'orbit' && e.day <= 5 && ['play', 'sync', 'resume'].includes(e.kind))
    .map(({ day, at, occurredAt, to, device, kind }) => ({
      day, at, actor: jo.id, device, action: kind, recorded: occurredAt ?? at, seconds: to
    }))
  const clock = calendar()
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE progress (actor TEXT PRIMARY KEY, recorded TEXT, seconds INTEGER)')
    const save = db.prepare(`INSERT INTO progress VALUES (?, ?, ?)
      ON CONFLICT(actor) DO UPDATE SET recorded = excluded.recorded, seconds = excluded.seconds
      WHERE excluded.recorded > progress.recorded RETURNING recorded, seconds`)
    let latest
    const plan = { actors: { [jo.id]: jo }, events: writes }
    const route = visitRoutes({ mode: 'server-only', server: 'SQLite', seed: meta.seed })
    return await drive(plan, {
      advanceTo: clock.advanceTo,
      perform({ actor, recorded, seconds }) {
        const row = save.get(actor, recorded, seconds)
        if (row) latest = row
        return { facts: { ...latest, accepted: !!row } }
      }
    }, { route })
  } finally {
    db.close()
  }
}
