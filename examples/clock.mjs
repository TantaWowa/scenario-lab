import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { advanceDuration, calendar, verifyClock } from '../index.mjs'

const start = '2028-02-29T23:58:00.000Z'
const seconds = 5400
const thresholds = [60, 120, seconds * 0.9]

async function run(maxSamples, freezeStorage = false) {
  const began = performance.now()
  const app = calendar()
  const service = calendar()
  const storage = calendar()
  const clock = calendar({ participants: [app, service, storage] })
  await clock.advanceTo(start)
  const token = { expires: Date.parse(service.now()) + 60_000 }
  const db = new DatabaseSync(':memory:')
  try {
    db.function('storage_time', freezeStorage ? () => start : storage.now)
    db.exec('CREATE TABLE activity (elapsed INTEGER PRIMARY KEY, kind TEXT, stored TEXT, expired INTEGER)')
    const write = db.prepare('INSERT INTO activity VALUES (?, ?, storage_time(), ?)')
    const read = db.prepare('SELECT stored, date(stored) AS day, expired, kind FROM activity WHERE elapsed = ?')
    const milestones = []
    let maxDriftMs = 0
    function record({ at, elapsed, final }) {
      const kind = final ? 'complete' : elapsed ? 'progress' : 'start'
      const reported = app.now()
      const received = service.now()
      write.run(elapsed, kind, Number(Date.parse(received) >= token.expires))
      const row = read.get(elapsed)
      const receipt = verifyClock({ at, readings: { reported, received, stored: row.stored } })
      maxDriftMs = Math.max(maxDriftMs, receipt.maxDriftMs)
      assert.equal(row.kind, kind)
      assert.equal(row.expired, Number(elapsed >= 60))
      assert.equal(row.day, elapsed >= 120 ? '2028-03-01' : '2028-02-29')
      if (!elapsed || final || thresholds.includes(elapsed) || elapsed === 30)
        milestones.push({ elapsed, kind, ...receipt.readings, expired: Boolean(row.expired) })
    }
    record({ at: start, elapsed: 0 })
    const result = await advanceDuration({ at: start, seconds, thresholds, maxSamples, clock, sample: record })
    const wallMs = Number((performance.now() - began).toFixed(3))
    return { ...result, maxDriftMs, wallMs, milestones }
  } finally {
    db.close()
  }
}

const { milestones, ...fine } = await run()
const { milestones: sampled, ...sparse } = await run(5)
assert.deepEqual(sampled, milestones)
assert.deepEqual(sampled.map((row) => row.elapsed), [0, 30, ...thresholds, seconds])
await assert.rejects(run(5, true), /30000 ms.*stored/)
console.log(JSON.stringify({ fine, sparse, milestones, staleStorageRejected: true }, null, 2))
