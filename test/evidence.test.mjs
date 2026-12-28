import test from 'node:test'
import assert from 'node:assert/strict'
import { captures, clipRanges, renderEvidence, requestedCaptures } from '../index.mjs'

test('each persona captures the first or every matching moment on the selected device', () => {
  const steps = ['web', 'phone', 'phone', 'phone'].map((device, i) => ({
    id: i + 1, actor: i === 2 ? 'other' : 'sam', day: i + 1, hour: 8, device
  }))
  const once = { format: 'video', moment: 'open', device: 'phone' }
  const often = { format: 'screenshot', moment: 'open', every: true }
  const unavailable = { format: 'video', moment: 'close' }
  const requests = requestedCaptures(steps, { sam: [once, often, unavailable] }, () => ['open'])
  assert.deepEqual(requests, new Map([[1, [often]], [2, [once, often]], [4, [often]]]))
})

const visit = {
  day: 1,
  actor: 'rider',
  at: '2027-02-01T19:00:00Z',
  name: 'Book a seat',
  mode: 'client+server',
  platform: 'Web',
  reason: 'First visit',
  status: 'passed'
}
const server = { ...visit, mode: 'server-only', platform: 'API', reason: 'Background task' }
const image = 'data:image/png;base64,AQID'
const movie = 'data:video/mp4;base64,AQID'
const clip = { startMs: 0, endMs: 100 }
const track = { platform: 'Web', mode: 'hybrid', steps: [server, visit] }
const report = (extra = {}) => renderEvidence({ title: 'A trial', tracks: [{ ...track, ...extra }] })
const data = (html) => JSON.parse(html.split('id="data">')[1].split('</script>')[0]).tracks[0]

test('a partial run counts independent observations separately from captures and follow-up actions', () => {
  const rows = [
    { ...server, clockGapMs: 0, renewed: false },
    { ...visit, capture: 'skipped', renewed: true, clockGapMs: 7, device: 'tablet' },
    { ...visit, status: 'failed', frames: [{ label: 'Failure', image }] },
    { ...visit, status: 'failed', observed: false, attempted: false },
    { ...visit, parent: 1, clip }
  ]
  const result = data(report({ movie, steps: rows, planned: 7 }))
  assert.equal(result.planned, 7)
  assert.equal(result.steps.filter((row) => row.observed && !row.parent).length, 3)
  assert.deepEqual(
    result.steps.map((row) => row.capture),
    ['skipped', 'skipped', 'captured', 'missing', 'captured']
  )
  assert.equal(result.steps[1].device, 'tablet')
  assert.equal(result.steps[4].clip.startMs, 0)
  assert.throws(() => report({ planned: 1 }), /planned/)
})

test('legacy tracks inherit mode and platform without inventing observations for unfinished events', () => {
  const { mode, platform, reason, ...base } = visit
  const row = data(report({ mode, steps: [{ ...base, status: 'planned' }] })).steps[0]
  assert.equal(row.mode, mode)
  assert.equal(row.platform, platform)
  assert.equal(row.observed, false)
  assert.equal(row.capture, 'skipped')
  assert.equal(data(report({ mode, steps: [base] })).steps[0].capture, 'missing')
})

test('a hybrid event explicitly identifies its route and cannot claim unsupported media', () => {
  for (const key of ['mode', 'platform', 'reason'])
    assert.throws(() => report({ steps: [{ ...visit, [key]: undefined }] }), /mode|platform|reason/)
  assert.throws(() => report({ mode: 'client+server' }), /mode/)
  assert.throws(() => report({ movie, steps: [{ ...server, clip }, visit] }), /connected/)
  assert.throws(() => report({ steps: [{ ...server, frames: [{ image }] }] }), /connected/)
  assert.throws(() => report({ steps: [{ ...visit, capture: 'captured' }] }), /capture/)
  assert.throws(() => report({ movie, steps: [{ ...visit, capture: 'skipped', clip }] }), /capture/)
  for (const values of [{ wallMs: -1 }, { clockGapMs: NaN }, { renewed: 0 }, { observed: 'no' }])
    assert.throws(() => report({ steps: [{ ...visit, ...values }] }))
})

test('sensitive checkpoints stay out of sparse screenshots, ranges and exported driver fields', () => {
  const sample = captures({ every: 5, days: [30], first: true })
  assert.ok(sample({ index: 5 }))
  assert.ok(!sample({ sensitive: true, failed: true, day: 30 }))
  const span = { startMs: 0, endMs: 100 }
  assert.deepEqual(clipRanges([span, { ...span, sensitive: true }, server, {}, span], 100), [
    clip,
    null,
    null,
    null,
    clip
  ])
  assert.throws(() => clipRanges([{ startMs: 1 }], 100), /range/)
  assert.throws(() => report({ steps: [{ ...visit, sensitive: true, frames: [{ image }] }] }), /sensitive/)
  const secret = 'DO-NOT-EXPORT'
  const frame = { image, label: 'Hall', token: secret }
  const row = { ...visit, name: '</script>', cookie: secret, frames: [frame] }
  const html = report({ session: secret, steps: [row] })
  assert.ok(!html.includes(secret))
  assert.equal(data(html).steps[0].name, row.name)
})
