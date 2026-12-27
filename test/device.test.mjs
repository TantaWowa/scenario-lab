import test from 'node:test'
import assert from 'node:assert/strict'
import { deviceSessions, advanceDuration, captures, clipRanges, renderEvidence } from '../index.mjs'

const at = '2027-02-01T19:00:00.000Z'
const first = { actor: 'skater', device: 'phone', at, mode: 'new' }
function fixture(registry) {
  let state
  const pool = deviceSessions({
    registry,
    async open({ profile, actor, at, mode }) {
      state = { profile, actor, session: mode !== 'new', hasLocation: mode === 'resume' }
      return { profile, at, session: state.session, restored: state.hasLocation }
    },
    async capture() {
      return { ...state, privateCookie: 'never copy' }
    }
  })
  return {
    ...pool,
    login() {
      Object.assign(state, { session: true, hasLocation: true })
    }
  }
}

test('two users share a phone, resume a location, then restore only the session in a new process', async () => {
  const app = fixture()
  const a = await app.changeUser(first)
  assert.ok(a.restart)
  app.login()
  const b = await app.changeUser({ ...first, actor: 'artist' })
  assert.notEqual(a.profile, b.profile)
  app.login()
  const resume = await app.changeUser({ ...first, mode: 'resume' })
  assert.equal(resume.profile, a.profile)
  assert.equal(resume.restart, false)
  const registry = await app.checkpoint()
  assert.equal(registry.length, 2)
  assert.ok(!JSON.stringify(registry).includes('never copy'))
  const other = fixture(registry)
  const cold = await other.changeUser({ ...first, mode: 'cold' })
  assert.ok(cold.restart)
  assert.equal(cold.profile, a.profile)
  const saved = await other.checkpoint()
  assert.equal(saved.find((r) => r.profile === a.profile).hasLocation, false)
  assert.equal(saved.find((r) => r.profile === b.profile).hasLocation, true)
  await assert.rejects(other.changeUser({ ...first, mode: 'resume' }), /location/)
})

test('logical devices are separate and a failed acknowledgement stops reuse', async () => {
  const app = fixture()
  const a = await app.changeUser(first)
  app.login()
  const b = await app.changeUser({ ...first, device: 'tv' })
  assert.notEqual(a.profile, b.profile)
  const registry = await app.checkpoint()
  assert.throws(() => fixture([...registry, registry[0]]), /duplicate/)
  await assert.rejects(app.changeUser({ ...first, mode: 'cold', at: '2027-01-01T00:00:00Z' }), /chronological/)
  const broken = deviceSessions({
    open: async (request) => ({ ...request, profile: 'another-user', session: false, restored: false }),
    capture: () => {}
  })
  await assert.rejects(broken.changeUser(first), /confirm/)
  await assert.rejects(broken.checkpoint(), /failed switch/)
})

test('a slow capture cannot overlap the next user', async () => {
  const { promise, resolve } = Promise.withResolvers()
  const app = deviceSessions({
    open: async (r) => ({ ...r, session: false, restored: false }),
    capture: async (r) => {
      await promise
      return { ...r, session: false, hasLocation: false }
    }
  })
  await app.changeUser(first)
  const capture = app.checkpoint()
  await assert.rejects(app.changeUser({ ...first, actor: 'other' }), /previous visit/)
  resolve()
  await capture
})

test('a response stays tied to its visit even when the same profile returns at the same time', async () => {
  const app = fixture()
  const firstVisit = await app.changeUser(first)
  app.login()
  const other = await app.changeUser({ ...first, actor: 'artist' })
  assert.throws(() => app.assertCurrent(firstVisit), /Stale/)
  const current = await app.changeUser({ ...first, mode: 'resume' })
  assert.equal(current.profile, firstVisit.profile)
  assert.throws(() => app.assertCurrent(firstVisit), /Stale/)
  assert.throws(() => app.assertCurrent({ ...current, actor: other.actor }), /identity/)
  assert.throws(() => app.assertCurrent({ ...current, profile: other.profile }), /identity/)
  assert.throws(() => app.assertCurrent({ visitId: current.visitId, profile: current.profile }), /identity/)
  app.assertCurrent(current)
  const registry = await app.checkpoint()
  assert.throws(() => app.assertCurrent(current), /Stale/)
  assert.ok(registry.every((row) => !('visitId' in row)))
})

test('changing the input while the old profile saves cannot redirect a restore', async () => {
  const app = fixture()
  const original = await app.changeUser(first)
  app.login()
  await app.changeUser({ ...first, actor: 'artist' })
  app.login()
  const visit = { ...first, mode: 'resume' }
  const pending = app.changeUser(visit)
  visit.actor = 'artist'
  assert.equal((await pending).profile, original.profile)
})

test('wrong account, device or visit in a hook fails even when the profile matches', async () => {
  for (const wrong of [{ actor: 'artist' }, { device: 'tv' }, { visitId: 'previous' }]) {
    const open = (request) => ({ ...request, session: false, restored: false })
    const capture = (request) => ({ ...request, session: false, hasLocation: false, ...wrong })
    const badOpen = deviceSessions({ open: (request) => ({ ...open(request), ...wrong }), capture })
    await assert.rejects(badOpen.changeUser(first), /confirm/)
    const badSave = deviceSessions({ open, capture })
    const visit = await badSave.changeUser(first)
    await assert.rejects(badSave.checkpoint(), /save/)
    assert.throws(() => badSave.assertCurrent(visit), /Stale/)
    await assert.rejects(badSave.changeUser(first), /failed switch/)
  }
})

test('a profile-only adapter preserves offline work on one device when another signs out', async () => {
  const storage = new Map()
  let state
  const hooks = {
    open({ profile, at, mode }) {
      state = storage.get(profile) ?? { profile, session: false, pending: [] }
      if (mode !== 'resume') delete state.route
      return { profile, at, session: state.session, restored: !!state.route }
    },
    capture() {
      storage.set(state.profile, state)
      return { profile: state.profile, session: state.session, hasLocation: !!state.route }
    }
  }
  const app = deviceSessions(hooks)
  const phone = await app.changeUser(first)
  Object.assign(state, { session: true, route: 'lesson', pending: ['draft'] })
  const tablet = await app.changeUser({ ...first, device: 'tablet' })
  assert.deepEqual(state.pending, [])
  assert.throws(() => app.assertCurrent({ ...tablet, profile: phone.profile }), /identity/)
  state.session = true
  await app.changeUser({ ...first, device: 'tablet', mode: 'cold' })
  state.session = false
  const restarted = deviceSessions({ ...hooks, registry: await app.checkpoint() })
  await restarted.changeUser({ ...first, device: 'tablet', mode: 'cold' })
  assert.equal(state.session, false)
  await restarted.changeUser({ ...first, mode: 'resume' })
  assert.deepEqual(state, { profile: phone.profile, session: true, route: 'lesson', pending: ['draft'] })
})

test('a long playback can skip intermediate samples while preserving the first threshold and exact last instant', async () => {
  for (const [seconds, maxSamples, expected] of [
    [5400, 3, [31, 2715.5, 5400]],
    [91, undefined, [31, 61, 91]],
    [62, 2, [31, 62]],
    [5, 1, [5]],
    [0.25, 3, [0.25]]
  ]) {
    const seen = []
    let observed
    const result = await advanceDuration({
      at,
      seconds,
      first: 31,
      maxSamples,
      clock: {
        async advanceTo(time) {
          observed = time
        }
      },
      async sample(row) {
        assert.equal(row.at, observed)
        assert.equal(row.final, row.elapsed === seconds)
        seen.push(row.elapsed)
      }
    })
    assert.deepEqual(seen, expected)
    assert.equal(result.count, expected.length)
    assert.equal(Date.parse(result.end) - Date.parse(at), seconds * 1000)
  }
  const invalid = { at, seconds: 60, clock: { advanceTo() {} }, sample() {} }
  await assert.rejects(advanceDuration({ ...invalid, maxSamples: 0 }), /sample limit/)
  await assert.rejects(advanceDuration({ ...invalid, at: '2027-01-01' }), /timezone/)
  await assert.rejects(advanceDuration({ ...invalid, signal: AbortSignal.abort() }), { name: 'AbortError' })
})
test('capture rules select a sample and failures, video ranges never extend past the recording', () => {
  const selected = captures({ every: 5, days: [30], first: true, actions: ['finish'] })
  for (const item of [{ failed: true }, { firstVisit: true }, { index: 10 }, { day: 30 }, { action: 'finish' }])
    assert.ok(selected(item))
  assert.equal(selected({ index: 3, day: 1 }), false)
  assert.throws(() => captures({ every: -1 }))
  assert.deepEqual(
    clipRanges(
      [
        { startMs: 0, endMs: 300 },
        { startMs: 301, endMs: 600 },
        { startMs: 650, endMs: 900 }
      ],
      500,
      { offsetMs: 100 }
    ),
    [{ startMs: 0, endMs: 200 }, { startMs: 201, endMs: 500 }, null]
  )
  const row = { actor: 'skater', day: 1, at, name: '<script>1</script>' }
  const render = (track) =>
    renderEvidence({
      title: 'A run',
      tracks: [{ platform: 'test', mode: 'server-only', steps: [row], ...track }]
    })
  assert.throws(() => render({ mode: 'unknown' }), /mode/)
  assert.throws(() => render({ steps: [{ ...row, clip: { startMs: 1, endMs: 5 } }] }), /connected/)
  assert.throws(() => render({ mode: 'client+server', movie: 'https://example.invalid' }), /embedded/)
  assert.ok(!render({}).includes(row.name))
})
