import { once } from 'node:events'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { studio } from '../studio.mjs'
import { attachObservations } from '../index.mjs'
import { edge, browserSessions } from '../lib/web.mjs'

const folder = await mkdtemp(join(tmpdir(), 'scenario-lab-edge-'))
const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_ROOT ?? '.', 'package.json'))('playwright')
const browser = await edge(chromium)
const server = studio({
  folder,
  adapter: {
    project: 'lantern',
    name: 'Test adapter',
    async run(id, progress) {
      progress(1)
      await attachObservations(join(folder, id), {
        title: 'Browser test',
        scope: 'Local fixture',
        sections: [{ label: 'Passed' }]
      })
      return true
    }
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const issues = []
const session = browserSessions(browser, { origin, capacity: 1 })
try {
  const a = await session.changeUser('A', 'Web', '2027-01-01T04:00:00Z')
  await a.goto(origin)
  await a.evaluate(() => localStorage.setItem('lab-user', 'A'))
  const b = await session.changeUser('B', 'Web', '2027-01-02T04:00:00Z')
  await b.goto(origin)
  assert.equal(await b.evaluate(() => localStorage.getItem('lab-user')), null)
  const again = await session.changeUser('A', 'Web', '2027-03-01T04:00:00Z')
  await again.goto(origin)
  assert.equal(await again.evaluate(() => localStorage.getItem('lab-user')), 'A')
  assert.equal(await again.evaluate(() => new Date().toISOString()), '2027-03-01T04:00:00.000Z')
  const mobile = await session.changeUser('A', 'iPhone', '2027-03-01T04:00:00Z')
  await mobile.goto(origin)
  assert.equal(await mobile.evaluate(() => localStorage.getItem('lab-user')), null)
  assert.equal(session.stats().peak, 1)
  assert.equal(browser.contexts().flatMap((c) => c.pages()).length, 1)
  await session.close()
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  page.setDefaultTimeout(4500)
  const click = (sel) => page.locator(sel).first().click()
  const set = (name, value) =>
    page
      .locator('[name="' + name + '"]')
      .first()
      .fill(String(value))
  const pick = (name, value) =>
    page
      .locator('[name="' + name + '"]')
      .first()
      .selectOption(value)
  const view = (name) => click('[data-screen="' + name + '"]')
  const assertWidth = async () => {
    const [size, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert.equal(size, width)
  }
  const open = async (path) => {
    await page.goto(origin + path)
    await page.waitForSelector('#screen .panel')
  }
  page.on('pageerror', (error) => issues.push(error.message))
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text().slice(0, 120))
  })
  await open('/')
  assert.equal(await page.textContent('#people-count'), '5')
  const counts = () => page.locator('#plan-stats b').allTextContents()
  assert.deepEqual(await counts(), ['5', '3'])
  await set('days', 2)
  assert.deepEqual(await counts(), ['2', '0'])
  assert.match(await page.textContent('#scheduled'), /2 Jan 2027/)
  await set('days', 31)
  await pick('scope', 'v01')
  assert.deepEqual(await counts(), ['5', '0'])
  await pick('scope', 'all')
  await view('people')
  await click('[data-edit=generate]')
  await set('count', 2)
  await click('dialog button.primary')
  await page.waitForFunction(() => document.getElementById('people-count').textContent === '7')
  await set('name', 'New test person')
  await set('goal', 'Ask a question about each topic')
  await page.reload()
  await view('people')
  await page.fill('#filter', 'New test person')
  assert.equal(await page.locator('#list button').count(), 1)
  await view('schedule')
  await click('[data-edit=choices]')
  await set('date', '2027-01-25')
  await pick('action', 'browse')
  await click('dialog button.primary')
  await page.getByText('Jo Vale · browse', { exact: true }).waitFor()
  await view('goals')
  await click('[data-edit=checkpoints]')
  await set('title', 'Capture a browse')
  await pick('kind', 'browse')
  await pick('format', 'note')
  await click('dialog button.primary')
  await view('setup')
  await pick('scope', 'v01')
  await click('#run')
  await page.locator('.record').waitFor()
  const href = await page.locator('.record a.primary').first().getAttribute('href')
  const id = href.split('/')[2]
  const data = JSON.parse(await readFile(join(folder, id, 'run.json'), 'utf8'))
  assert.equal(data.players.length, 1)
  const capture = data.checkpoints.find(c => c.title === 'Capture a browse')
  assert.equal(capture.status, 'marked')
  assert.equal(data.events[capture.step - 1].kind, 'browse')
  await page.goto(origin + href)
  await page.waitForSelector('#tile-v01')
  await click('[data-tab=calendar]')
  await click('#matrix [data-actor=v01][data-day="4"]')
  await click('#inspect-date')
  const expected = data.events.filter((e) => e.day === 4).length
  assert.equal(await page.locator('#event-feed .item').count(), expected)
  await open('/')
  await view('runs')
  await click('[data-replay]')
  await page.locator('a[href$="/observed.html"]').first().waitFor()
  assert.equal(await page.locator('[data-replay]').count(), 0)
  await click('[data-copy]')
  await page.waitForSelector('#setup')
  assert.equal(await page.inputValue('[name=scope]'), 'v01')
  for (const project of ['atlas', 'workshop', 'lantern']) {
    await page.selectOption('#project', project)
    await page.waitForFunction((p) => localStorage.getItem('current') === p, project)
    await view('setup')
    await click('[data-length="120"]')
    await click('#run')
    await page.locator('.record').first().waitFor()
    const target = await page.locator('.record a.primary').first().getAttribute('href')
    await page.goto(origin + target)
    await page.waitForSelector('#tile-v01')
    await click('[data-tab=report]')
    await click('[data-tab=calendar]')
    await click('#month-back')
    await assertWidth()
    await open('/')
  }
  const reports = page.locator('#select-report')
  await reports.selectOption(id)
  assert.equal(await page.locator('.latest .proof').getAttribute('href'), '/reports/' + id + '/observed.html')
  const simulated = await reports
    .locator('option')
    .evaluateAll((items, checked) => items.find((item) => item.value !== checked).value, id)
  await reports.selectOption(simulated)
  assert.equal(await page.locator('.latest .proof').count(), 0)
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    for (const name of ['setup', 'people', 'schedule', 'goals', 'runs', 'json']) {
      await view(name)
      await assertWidth()
    }
  }
  assert.deepEqual(issues, [])
  console.log(
    'Edge passed · profile generation and edits, capture calendar, solo run, reports, custom notes, all 3 templates and 3 editor widths'
  )
} finally {
  await session.close()
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
  await rm(folder, { recursive: true, force: true })
  if (issues.length) console.error(issues.slice(0, 3))
}
