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
    'art.js', 'evidence.html', 'explore.js', 'guide.html', 'index.html',
    'mark.svg', 'observatory.svg', 'replay.html', 'style.css', 'summary.html'
  ])
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  const club = JSON.parse(html.split('<script id="club" type="application/json">')[1].split('</script>')[0])
  assert.equal(club.people.length, 20)
  assert.equal(new Set(club.events.map((row) => row.player)).size, 20)
  assert.equal(club.daily.length, 120)
  assert.equal(club.daily.reduce((total, day) => total + day.events, 0), club.events.length)
  assert.deepEqual(club.receipts.map(({ day, seconds, stored }) => [day, seconds, stored]), [
    [3, 300, 300], [4, 100, 300], [4, 390, 390], [5, 840, 840]
  ])
  await writeFile(join(dir, 'unrelated.txt'), 'private')
  await assert.rejects(buildSite(dir), /clean output directory/)
  assert.equal(await readFile(join(dir, 'unrelated.txt'), 'utf8'), 'private')
})
