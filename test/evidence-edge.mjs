import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { edge, journeyActivity, renderEvidence } from '../index.mjs'
import { peoplePage } from '../lib/people-replay.mjs'

const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_ROOT ?? '.', 'package.json'))('playwright')
const browser = await edge(chromium)
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  page.setDefaultTimeout(4000)
  const issues = []
  page.on('pageerror', (error) => issues.push(error.message))
  const { movie, image } = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const context = canvas.getContext('2d')
    const stream = canvas.captureStream(20)
    const record = new MediaRecorder(stream, { mimeType: 'video/mp4;codecs=avc1.42001E' })
    const data = new Promise((resolve, reject) => {
      record.ondataavailable = ({ data }) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.readAsDataURL(new Blob([data], { type: 'video/mp4' }))
      }
      record.onerror = reject
    })
    record.start()
    for (let i = 0; i < 50; i++) {
      context.fillRect(i * 6, 0, 6, 180)
      await new Promise((done) => setTimeout(done, 50))
    }
    record.stop()
    return { movie: await data, image: canvas.toDataURL() }
  })
  const steps = Array.from({ length: 263 }, (_, i) => {
    const day = Math.floor((i * 120) / 263) + 1
    const first = i === 0
    const last = i === 262
    const failed = i === 131
    const client = first || last || failed || i % 3 === 0
    const frames = first || failed ? [{ label: 'Receipt', image }] : []
    const clip = first ? { startMs: 100, endMs: 600 } : last ? { startMs: 1500, endMs: 2100 } : null
    return {
      actor: 'person-' + (i % 22),
      device: i % 2 ? 'Phone' : 'Tablet',
      day,
      at: new Date(Date.UTC(2027, 0, day)).toISOString(),
      action: first || last ? 'review' : 'save',
      name: 'Event ' + (i + 1),
      mode: client ? 'client+server' : 'server-only',
      platform: client ? 'Web' : 'API',
      reason: client ? 'Milestone' : 'Background',
      status: failed ? 'failed' : 'passed',
      observed: !failed,
      clockGapMs: i % 7,
      renewed: first || last,
      wallMs: i + 1,
      capture: frames.length || clip ? 'captured' : i === 3 ? 'missing' : 'skipped',
      frames,
      clip
    }
  })
  await page.setContent(
    renderEvidence({
      title: 'Four months',
      tracks: [
        { mode: 'hybrid', label: 'Hybrid', platform: 'Web', wallMs: 5000, planned: 270, steps, movie },
        { mode: 'server-only', label: 'Server', platform: 'API', steps: [steps[1]] }
      ]
    })
  )
  const select = (id, value) => page.selectOption('#' + id, value)
  const count = async (n) => assert.equal(await page.locator('#list button').count(), n)
  const selected = async (n) => {
    assert.equal(await page.textContent('#action'), 'Event ' + n)
    assert.equal(await page.textContent('#list [aria-pressed=true] strong'), 'Event ' + n)
  }
  const clip = async (start, end) => {
    await page.click('#play')
    await page.waitForFunction(() => !document.querySelector('video').paused)
    const playingAt = await page.locator('video').evaluate((player) => player.currentTime)
    assert.ok(playingAt >= start - 0.01 && playingAt < end)
    await page.waitForFunction(() => document.querySelector('video').paused)
    const pausedAt = await page.locator('video').evaluate((player) => player.currentTime)
    assert.ok(Math.abs(pausedAt - end) < 0.01)
  }
  await count(263)
  await selected(132)
  assert.equal(await page.textContent('#days [aria-current]'), '60')
  assert.ok(
    await page.locator('#days [aria-current]').evaluate((day) => {
      const strip = day.parentElement.getBoundingClientRect()
      const tile = day.getBoundingClientRect()
      return tile.left >= strip.left && tile.right <= strip.right
    })
  )
  assert.deepEqual(await page.locator('#totals strong').allTextContents(), [
    '262 / 270',
    '1',
    '6 ms',
    '2',
    '5.0 s'
  ])
  assert.deepEqual(await page.locator('#coverage b').allTextContents(), ['173', '90', '3', '259', '1'])
  await select('result', 'failed')
  await count(1)
  await select('route', 'server-only')
  await count(0)
  assert.ok(await page.isVisible('#empty'))
  await page.click('#clear')
  await select('evidence', 'missing')
  await selected(4)
  assert.ok(await page.isHidden('#capture'))
  await page.click('#clear')
  await select('evidence', 'captured')
  await count(3)
  await select('device', 'Tablet')
  await select('event', 'review')
  await select('actor', 'person-0')
  await select('day', '1')
  await count(1)
  await selected(1)
  await clip(0.1, 0.6)
  await page.click('#frames button')
  assert.ok(await page.isVisible('#screen'))
  for (const width of [768, 320, 390]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  }
  await page.click('#clear')
  await select('day', '120')
  await page.locator('#list button').last().click()
  await selected(263)
  assert.ok(await page.isHidden('#screen'))
  await clip(1.5, 2.1)
  await page.click('#playAll')
  await count(263)
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Event 1')
  await page.locator('#between').waitFor()
  assert.equal(await page.locator('#list [aria-pressed=true]').count(), 0)
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Event 263')
  await selected(263)
  await page.click('#tracks button:last-child')
  await count(1)
  await selected(2)
  assert.ok(await page.isHidden('#capture'))
  assert.ok(await page.isHidden('#playAll'))

  const events = ['first', 'second'].map((actor, i) => ({
    actor, visitId: String(i + 1), device: 'web', action: 'open', at: new Date(Date.UTC(2027, 0, i + 1)).toISOString()
  }))
  const recording = journeyActivity({ name: 'Chapters', events }, {
    steps: events.map(({ visitId, action, at }, time) => ({
      visitId, attempted: true, evidence: [{ file: 'screen.mp4', marks: [{ time, action, at }] }]
    }))
  })
  await page.goto('about:blank')
  await page.setContent(peoplePage({ ...recording, media: { 'screen.mp4': movie } }))
  for (const index of [1, 0]) {
    await page.locator('[data-chapter]').nth(index).click()
    assert.equal(await page.getAttribute('#rows .active', 'data-actor'), events[index].actor)
    assert.equal(await page.getAttribute('#aside .picked', 'data-visit'), events[index].visitId)
    assert.equal(await page.textContent('#stamp span'), `Day ${index + 1} of 2`)
    await page.locator(`[data-chapter="${index}"][aria-current=true]`).waitFor()
  }
  assert.deepEqual(issues, [])
  console.log(
    'Edge passed · hybrid counts, filters, failure and sparse captures, first and last clips, whole recording, chapters'
  )
} finally {
  await browser.close()
}
