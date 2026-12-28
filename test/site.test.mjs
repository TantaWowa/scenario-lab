import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildSite } from '../site/build.mjs'

test('public demo builds only fictional artifacts and reads back the stale update', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'film-club-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await buildSite(dir)
  assert.deepEqual((await readdir(dir)).sort(), [
    'cli.html', 'club.html', 'evidence.html', 'explore.js', 'guide.html', 'index.html',
    'mark.svg', 'people.html', 'replay.html', 'style.css', 'summary.html'
  ])
  for (const [file, visits] of [['people.html', 6], ['club.html', 72]]) {
    const calendar = await readFile(join(dir, file), 'utf8')
    const recording = JSON.parse(calendar.split('id="recording">')[1].split('</script>')[0])
    assert.equal(recording.summary.recorded, visits)
    assert.ok(recording.visits.every(visit => visit.source === 'fixture'))
    assert.deepEqual(recording.media, {})
  }
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  const club = JSON.parse(html.split('<script id="club" type="application/json">')[1].split('</script>')[0])
  assert.equal(club.people.length, 20)
  assert.equal(new Set(club.events.map((row) => row.player)).size, 20)
  assert.equal(club.daily.length, 365)
  assert.equal(club.daily.at(-1).date, '2027-12-31')
  const [year] = club.year
  assert.deepEqual(year.map(({ day, device, kind }) => [day, device, kind]), [
    [1, 'iPhone', 'download'], [70, 'Web', 'resume'], [170, 'Apple TV', 'complete'],
    [272, 'iPhone', 'expire'], [365, 'Apple TV', 'resume']
  ])
  assert.equal(year[1].previousDevice, 'Apple TV')
  assert.equal(year[1].from, 431)
  assert.equal(year[4].previousDevice, 'iPhone')
  const handoffs = club.events.filter((row) => row.previousDevice && row.previousDevice !== row.device)
  assert.equal(handoffs.filter((row) => row.player === year[0].player).length, 100)
  assert.equal(handoffs.length, 225)
  assert.equal(club.daily.reduce((total, day) => total + day.events, 0), club.events.length)
  const [jo] = club.preview
  assert.deepEqual(jo.map((row) => row.kind), ['download', 'offline', 'play', 'sync', 'resume'])
  assert.equal(jo[1].to, jo[3].to)
  assert.equal(jo[2].to, club.receipts[1].stored)
  assert.equal(jo[3].to, club.receipts[1].seconds)
  assert.equal(jo[4].from, club.receipts[2].stored)
  assert.equal(jo[4].to, club.receipts[3].stored)
  assert.deepEqual(club.receipts.map(({ day, seconds, stored }) => [day, seconds, stored]), [
    [3, 300, 300], [4, 100, 300], [4, 390, 390], [5, 840, 840]
  ])
  await writeFile(join(dir, 'unrelated.txt'), 'private')
  await assert.rejects(buildSite(dir), /clean output directory/)
  assert.equal(await readFile(join(dir, 'unrelated.txt'), 'utf8'), 'private')
})
