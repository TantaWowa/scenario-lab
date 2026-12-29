import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deviceCaptures } from '../index.mjs'

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'recording-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('overlapping five-second clips keep the original action and visit times', async t => {
  const dir = await folder(t)
  const media = deviceCaptures(dir)
  const startMs = performance.now() - 6000
  const file = join(dir, 'source.mp4')
  await writeFile(file, 'captured')
  const device = { startRecording: () => ({ startMs, durationMs: 5080, stop: () => file }) }
  const visits = [{}, {}, {}]
  media.record(device, visits[0], 'morning', { continuous: true })
  for (const [i, offset] of [0, 850, 2370].entries()) {
    const at = '2027-01-0' + (1 + 3 * i) + 'T09:00:00Z'
    media.mark(device, visits[i], 'arrive', at, startMs + offset)
    media.mark(device, visits[i], 'choose', at, startMs + offset + 500)
    media.stop(visits[i])
  }
  await media.finish()
  const clips = visits.map(v => v.evidence[0])
  assert.deepEqual(clips.map(c => [c.file, c.start, c.end]), [
    ['morning.mp4', 0, 5], ['morning.mp4', 0.08, 5.08], ['morning.mp4', 0.08, 5.08]
  ])
  assert.deepEqual(clips.flatMap(c => c.marks.map(m => m.time)), [0, 0.5, 0.85, 1.35, 2.37, 2.87])
  assert.deepEqual(clips[2].marks[0], { action: 'arrive', at: '2027-01-07T09:00:00Z', time: 2.37 })
})

test('device work can continue while a requested screenshot or clip finishes', async t => {
  const dir = await folder(t)
  const media = deviceCaptures(dir)
  const clip = join(dir, 'clip.mp4')
  const wait = Promise.withResolvers()
  const device = {
    async screenshot(path) {
      await wait.promise
      await writeFile(path, 'image')
    },
    startRecording: () => ({
      startMs: performance.now() - 6000,
      async stop() {
        await wait.promise
        await writeFile(clip, 'frames')
        return clip
      }
    })
  }
  const visit = {}
  media.screenshot(device, visit, 'entry')
  media.record(device, visit, 'ride')
  media.stop(visit)
  assert.deepEqual(visit.evidence, [])
  wait.resolve()
  await media.finish()
  assert.deepEqual(visit.evidence.map(item => item.file).sort(), ['entry.png', 'ride.mp4'])
})

test('a device privacy change withholds pending files and errors stay local', async t => {
  const dir = await folder(t)
  const media = deviceCaptures(dir, device => {
    const initial = device.owner
    return () => initial !== device.owner ? 'Device changed users' : undefined
  })
  const source = join(dir, 'source.mp4')
  await writeFile(source, 'private')
  const device = {
    screenshot: path => writeFile(path, 'private'),
    startRecording: () => ({ startMs: performance.now() - 6000, stop: () => source })
  }
  const visit = {}, other = {}, unavailable = {}
  media.screenshot(device, visit, 'first')
  media.record(device, visit, 'first', { continuous: true })
  media.mark(device, other, 'switch', '2027-01-01T09:00:00Z')
  device.owner = 'next'
  media.screenshot({ screenshot() { throw Error('private detail') } }, unavailable, 'last')
  media.record({}, unavailable, 'last')
  await media.finish()
  assert.deepEqual(await readdir(dir), [])
  for (const result of [visit, other, unavailable]) {
    assert.ok(result.captureError)
    assert.ok(!result.evidence?.length)
    assert.ok(!JSON.stringify(result).includes('private detail'))
  }
  assert.equal(other.captureNote, 'Device changed users')
})

test('a change of owner during device shutdown withholds the recording', async t => {
  const dir = await folder(t)
  const file = join(dir, 'source.mp4')
  const media = deviceCaptures(dir, device => {
    const owner = device.owner
    return () => owner !== device.owner && 'Device changed users'
  })
  const device = {
    owner: 'first',
    startRecording: () => ({
      startMs: performance.now() - 6000,
      async stop() {
        await writeFile(file, 'private')
        device.owner = 'second'
        return file
      }
    })
  }
  const visit = {}
  media.record(device, visit, 'evening')
  await media.finish()
  assert.deepEqual(await readdir(dir), [])
  assert.deepEqual(visit.evidence, [])
  assert.equal(visit.captureNote, 'Device changed users')
})

test('visits before the first frame and simultaneous visits keep their chapters', async t => {
  const dir = await folder(t)
  const file = join(dir, 'source.mp4')
  await writeFile(file, 'captured')
  const media = deviceCaptures(dir)
  const startMs = performance.now() - 10000
  const device = { startRecording: () => ({ startMs, durationMs: 9000, stop: () => file }) }
  const visits = [{}, {}, {}, {}, {}]
  media.record(device, visits[0], 'morning', { continuous: true })
  for (const [i, offset] of [-100, -60, 1750, 1750, 9500].entries())
    media.mark(device, visits[i], 'arrive', '2027-01-0' + (i + 1) + 'T09:00:00Z', startMs + offset)
  await media.finish()
  const clips = visits.slice(0, 4).map(visit => visit.evidence[0])
  assert.deepEqual(clips.map(clip => clip?.marks[0].time), [0, 0, 1.75, 1.75])
  assert.ok(clips.every(clip => clip.end - clip.start >= 5 && clip.end <= 9))
  assert.equal(visits[4].captureNote, 'Visit outside the recording')
})
