import { deviceSessions, advanceDuration } from '../index.mjs'

const store = new Map()
let current
const pool = deviceSessions({
  async open({ profile, mode, at }) {
    const saved = store.get(profile)
    current = { profile, actor: saved?.actor, route: mode === 'resume' ? saved?.route : undefined }
    return { profile, at, session: !!current.actor, restored: !!current.route }
  },
  async capture() {
    store.set(current.profile, { ...current })
    return { profile: current.profile, actor: current.actor, session: !!current.actor, hasLocation: !!current.route }
  }
})

for (const [actor, mode, date] of [
  ['jo', 'new', 1],
  ['ren', 'new', 2],
  ['jo', 'cold', 3],
  ['ren', 'resume', 4]
]) {
  const at = new Date(Date.UTC(2027, 0, date, 10)).toISOString()
  const { visitId } = await pool.changeUser({ actor, device: 'phone', mode, at })
  console.log(at, actor, mode, current.actor ? 'returning' : 'welcome', current.route ?? 'home')
  if (mode === 'new') current.actor = actor
  pool.assertCurrent({ visitId, actor: current.actor, profile: current.profile })
  current.route = 'lesson-' + actor
}
await pool.checkpoint()

let now
const result = await advanceDuration({
  at: '2027-01-04T10:00:00Z',
  seconds: 5400,
  maxSamples: 3,
  clock: {
    async advanceTo(at) {
      now = at
    }
  },
  async sample({ elapsed, final }) {
    console.log(now, elapsed, final ? 'stopped' : 'playing')
  }
})
console.log(result)
