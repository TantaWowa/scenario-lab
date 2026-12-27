import assert from 'node:assert/strict'
import test from 'node:test'
import { advanceDuration, calendar, verifyClock } from '../index.mjs'

const at = '2028-02-29T23:59:59.000Z'

test('clock receipts include the largest pairwise disagreement, even across timezones', () => {
  const readings = {
    app: '2028-03-01T00:59:58.998+01:00',
    service: at,
    stored: '2028-02-29T23:59:59.003Z'
  }
  const receipt = verifyClock({ at, readings, toleranceMs: 5 })
  assert.deepEqual(receipt, { at, readings, maxDriftMs: 5 })
  assert.throws(() => verifyClock({ at, readings, toleranceMs: 4 }), /5 ms.*app.*stored/)
  readings.stored = at
  assert.equal(receipt.readings.stored, '2028-02-29T23:59:59.003Z')
})

test('the planned time counts even if all participants agree on a stale instant', () => {
  const readings = { app: at, stored: at }
  assert.equal(verifyClock({ at, readings }).maxDriftMs, 0)
  assert.throws(() => verifyClock({ at: '2028-03-01T00:00:00Z', readings }), /1000 ms/)
  for (const invalid of [{}, [], null, { app: undefined }, { stored: '2028-03-01T00:00:00' }]) {
    assert.throws(() => verifyClock({ at, readings: invalid }), /readings|timezone/)
  }
  for (const toleranceMs of [-1, NaN, Infinity, '1']) {
    assert.throws(() => verifyClock({ at, readings, toleranceMs }), /tolerance/)
  }
})

test('both cadences preserve exact thresholds and sum to the same elapsed time', async () => {
  for (const [maxSamples, expected] of [
    [undefined, [0.25, 1, 1.001, 2, 3, 3.5, 4, 5]],
    [5, [0.25, 1, 1.001, 3.5, 5]]
  ]) {
    const clock = calendar()
    const seen = []
    const result = await advanceDuration({
      at, seconds: 5, interval: 1, thresholds: [3.5, 0.25, 1.001, 1, 3.5, 5], maxSamples, clock,
      sample(row) {
        assert.equal(row.at, clock.now())
        assert.equal(Date.parse(row.at) - Date.parse(at), Math.round(row.elapsed * 1000))
        assert.equal(row.final, row.elapsed === 5)
        assert.equal(Math.round(((seen.at(-1) ?? 0) + row.seconds) * 1000), Math.round(row.elapsed * 1000))
        seen.push(row.elapsed)
      }
    })
    assert.deepEqual(seen, expected)
    assert.deepEqual(result, { count: expected.length, end: '2028-03-01T00:00:04.000Z' })
  }
})

test('invalid thresholds and impossible budgets fail before advancing a clock', async () => {
  const clock = calendar()
  const run = { at, seconds: 60, clock, sample() {} }
  for (const thresholds of [null, '12', [0], [-1], [61], [1.0001], [NaN]]) {
    await assert.rejects(advanceDuration({ ...run, thresholds }), /threshold|precision/)
  }
  for (const maxSamples of [1, 2]) {
    await assert.rejects(advanceDuration({ ...run, thresholds: [45], maxSamples }), /sample limit/)
  }
  assert.equal(clock.now(), undefined)
})
