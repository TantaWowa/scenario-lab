import { DatabaseSync } from 'node:sqlite'
import { calendar, drive, visitRoutes } from '../index.mjs'

export async function checkProgress({ events, players, meta }) {
  const jo = players.find((person) => person.id === 'v01')
  const writes = events
    .filter((e) => e.player === jo.id && e.content === 'orbit' && e.day <= 5 && ['play', 'sync', 'resume'].includes(e.kind))
    .map(({ day, at, occurredAt, to, device, kind, accepted }) => ({
      day, at, actor: jo.id, device, action: kind, recorded: occurredAt ?? at, seconds: to, expected: accepted ?? true
    }))
  const clock = calendar()
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE progress (actor TEXT PRIMARY KEY, recorded TEXT, seconds INTEGER)')
    const save = db.prepare(`INSERT INTO progress VALUES (?, ?, ?)
      ON CONFLICT(actor) DO UPDATE SET recorded = excluded.recorded, seconds = excluded.seconds
      WHERE excluded.recorded > progress.recorded`)
    const read = db.prepare('SELECT recorded, seconds FROM progress WHERE actor = ?')
    const plan = { actors: { [jo.id]: jo }, events: writes }
    const route = visitRoutes({ mode: 'server-only', server: 'SQLite', seed: meta.seed })
    return await drive(plan, {
      advanceTo: clock.advanceTo,
      readTime: clock.now,
      perform({ actor, recorded, seconds, expected }) {
        const before = read.get(actor)
        const accepted = save.run(actor, recorded, seconds).changes === 1
        const row = read.get(actor)
        const wanted = expected ? { recorded, seconds } : before
        return {
          facts: { ...row, accepted },
          passed: accepted === expected && row.seconds === wanted?.seconds && row.recorded === wanted.recorded
        }
      }
    }, { route })
  } finally {
    db.close()
  }
}
