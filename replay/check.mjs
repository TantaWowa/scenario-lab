import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { userInfo } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [replay = 'replay.html', preview] = process.argv.slice(2)
const html = await readFile(replay, 'utf8')
const { ledger, frames } = JSON.parse(
  html.split('<script id="recording" type="application/json">')[1].split('</script>')[0]
)
const { meta, players, totals } = ledger
const { chromium } = createRequire(
  process.env.PLAYWRIGHT_ROOT ? resolve(process.env.PLAYWRIGHT_ROOT, 'package.json') : import.meta.url
)('playwright')
const browser = await chromium.launch({ channel: 'msedge', env: { ...process.env, HOME: userInfo().homedir } })
const diagnostics = []
try {
  const visit = async (width, height) => {
    const page = await browser.newPage({ viewport: { width, height } })
    page.on('pageerror', (e) => diagnostics.push(e.message))
    await page.route(/^https?:/, (r) => {
      diagnostics.push('External request blocked')
      return r.abort()
    })
    await page.goto(pathToFileURL(resolve(replay)).href)
    await page.waitForSelector('.player', { timeout: 3000 })
    assert.equal(await page.locator('.player').count(), players.length)
    if (preview) await page.screenshot({ path: preview + '-' + width + '.png', fullPage: true })
    const overflow = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
    assert.equal(overflow[0], overflow[1])
    if (await page.locator('#detail').isVisible())
      assert.ok(await page.evaluate(() =>
        document.querySelector('#personal-feed').getBoundingClientRect().bottom <=
        document.querySelector('#detail').getBoundingClientRect().bottom
      ), 'Personal history must fit in the profile panel at ' + width + 'px')
    return page
  }
  const page = await visit(1440, 960)
  assert.equal(
    await page.locator('.metric .number').first().textContent(),
    totals.visits.toLocaleString('en-US')
  )
  const checkActivity = async (day) => {
    for (const id of ['v01', 'a01']) {
      const events = ledger.events.filter((e) => e.player === id && e.day <= day)
      const row = page.locator('#tile-' + id)
      assert.equal(await row.locator('.last-device').textContent(), events.at(-1)?.device || '—')
      assert.equal(await row.locator('.last-event').textContent(), events.at(-1)?.summary || 'No events yet')
      assert.equal(await row.locator('.volume').textContent(), events.length.toLocaleString('en-US'))
      assert.equal(Boolean(await row.locator('path').getAttribute('d')), events.length > 0)
    }
  }
  await checkActivity(meta.days)
  await page.click('#checks')
  assert.equal(await page.locator('#dialog .status').count(), ledger.checks.length)
  await page.keyboard.press('Escape')
  if (frames.length) {
    await page.click('#captures')
    assert.equal(await page.locator('#dialog figure').count(), frames.length)
    await page.evaluate(() =>
      Promise.all(Array.from(document.querySelectorAll('figure img'), (i) => i.decode()))
    )
    await page.keyboard.press('Escape')
  }
  await page.click('#restart')
  await checkActivity(Math.min(meta.turnDays, meta.days))
  assert.equal(await page.textContent('#day'), 'Day ' + Math.min(meta.turnDays, meta.days) + ' / ' + meta.days)
  await page.click('#next')
  assert.equal(
    await page.textContent('#day'),
    'Day ' + Math.min(2 * meta.turnDays, meta.days) + ' / ' + meta.days
  )
  await page.selectOption('#speed', '8')
  await page.click('#play')
  await page.waitForFunction(
    (start) => Number(document.getElementById('day').textContent.match(/^Day (\d+)/)[1]) > start,
    meta.turnDays * 2,
    { timeout: 3000 }
  )
  await page.click('#play')
  await page.locator('#seek').press('End')
  assert.equal(await page.textContent('#day'), 'Day ' + meta.days + ' / ' + meta.days)
  await page.click('#tile-a01')
  assert.equal(await page.textContent('#profile h3'), players.find((p) => p.id === 'a01').name)
  await page.click('#only-player')
  assert.equal(await page.inputValue('#search'), players.find((p) => p.id === 'a01').name)
  await page.click('#tabs [data-tab=changes]')
  assert.equal(await page.locator('#change-feed .item').count(), Math.min(80, totals.adminChanges))
  await page.click('#tabs [data-tab=report]')
  if (preview) await page.screenshot({ path: preview + '-report.png', fullPage: true })
  await page.click('button[data-group=handoffs]')
  assert.equal(await page.locator('#event-feed .item').count(), Math.min(totals.handoffs, 80))
  await page.selectOption('#group', 'stale')
  assert.equal(
    await page.locator('#event-feed .item').count(),
    ledger.events.filter((e) => e.kind === 'sync' && !e.accepted).length
  )
  await page.click('#tabs [data-tab=report]')
  await page.click('#auth-log')
  assert.equal(await page.inputValue('#group'), 'session')
  await page.click('#event-feed button.jump')
  await page.click('#tabs [data-tab=players]')
  const small = await visit(390, 844)
  await small.click('#tile-v02')
  assert.equal(await small.locator('#detail').isVisible(), true)
  if (preview) await small.screenshot({ path: preview + '-mobile-profile.png', fullPage: true })
  await small.click('#close-profile')
  assert.equal(await small.locator('#detail').isVisible(), false)
  await visit(1280, 800)
  await visit(1024, 768)
  await visit(320, 600)
  assert.deepEqual(diagnostics, [])
  console.log(
    'Edge passed · 5 viewports, roster, playback, jump, filters, analytics, checks, ' +
      frames.length +
      ' captures'
  )
} finally {
  await browser.close()
  if (diagnostics.length) console.error(diagnostics)
}
