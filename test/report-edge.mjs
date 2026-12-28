import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { edge, planJourney, runJourney, saveJourney } from '../index.mjs'
import { festivalDriver } from '../examples/festival.mjs'
import { studio } from '../studio.mjs'

const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_ROOT ?? '.', 'package.json'))('playwright')
const root = await mkdtemp(join(await realpath(tmpdir()), 'report-edge-'))
const example = async name => JSON.parse(await readFile('examples/' + name + '.json'))
const definitions = await example('definitions')
for (const id of ['opening-weekend', 'second-run']) {
  const plan = planJourney(definitions, await example('capabilities'), { campaign: 'festival' })
  const driver = festivalDriver()
  const perform = driver.perform
  driver.perform = event => {
    if (id === 'opening-weekend' && event.visitId === 'return/2/check') throw Error('Offline')
    return perform(event)
  }
  const run = await runJourney(plan, driver)
  await saveJourney(root, id, plan, run)
}
const event = {
  actor: 'lea', action: 'count', device: 'tablet', visitId: 'v1', at: '2028-02-28T07:00:00Z',
  mode: 'server-only', item: '</script><img src="https://invalid.example/show">'
}
await saveJourney(root, 'single-day', { events: [event], observations: { count: {} } },
  { steps: [{ ...event, passed: true }] })
const runs = ['opening-weekend', 'second-run', 'single-day'].map(name => join(root, name))
const server = studio({ runs })
const browser = await edge(chromium)
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', e => {
    console.error(e.message)
    errors.push(e.message)
  })
  page.on('request', request => {
    if (new URL(request.url()).origin !== origin && !request.url().startsWith('file:')) errors.push('Unexpected external request')
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const label = name => page.getByLabel(name, { exact: true })
  const press = name => button(name).press('Enter')
  const menu = name => page.getByRole('combobox', { name, exact: true })
  const choose = (name, value) => menu(name).selectOption({ value: String(value) })
  const apply = async () => {
    await press('Apply changes')
    await page.locator('#edit-layout').waitFor({ state: 'hidden' })
  }
  const capture = async (name, width = 1360, height = 900) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    if (process.env.SCENARIO_LAB_PROOF)
      await page.screenshot({ path: join(process.env.SCENARIO_LAB_PROOF, name + '.png') })
  }
  const load = async file => {
    const picker = page.waitForEvent('filechooser')
    await press('Open layout')
    await (await picker).setFiles(file)
  }
  const save = async (name, file) => {
    const download = page.waitForEvent('download')
    await press(name)
    await (await download).saveAs(file)
  }
  await page.goto(origin)
  await page.getByText('Journey timeline', { exact: true }).first().waitFor()
  await choose('Day in UTC', '2028-02-29')
  assert.equal(await page.locator('article details').count(), 2)
  await choose('Day in UTC', '')
  await choose('Recorded run', '2')
  await page.getByText('Server only · tablet').waitFor()
  assert.equal(await menu('Day in UTC').count(), 0)
  assert.equal(await page.locator('article svg, article img').count(), 0)
  await page.getByText('28 Feb 2028 · UTC').waitFor()
  await choose('Recorded run', '0')
  await menu('Day in UTC').waitFor()
  await load('examples/report.json')
  await page.getByText('Visits by day').waitFor()
  await capture('desktop')
  await capture('narrow', 390, 844)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await capture('small-scroll', 320, 730)
  await page.evaluate(() => scrollTo(0, 0))
  await press('Edit view Furthest playback')
  assert.ok(await label('Name').evaluate(el => document.activeElement === el))
  await page.keyboard.press('Tab')
  assert.ok(await menu('Position').evaluate(el => document.activeElement === el))
  await capture('edit', 390, 844)
  await page.keyboard.press('Escape')
  await page.locator('button[data-key=failed]').press('Enter')
  await page.getByText(/Action failed/).waitFor()
  await capture('failure')
  await page.keyboard.press('Escape')
  await press('+ Add section')
  await label('Name').fill('Playback')
  await choose('Position', '0')
  await apply()
  await press('+ Add view')
  await label('Name').fill('Watch time')
  await choose('View type', 'total')
  await choose('Measure', 'observed.position')
  await press('+ Add filter')
  await choose('Field', 'action')
  await choose('Condition', 'eq')
  await label('Value').fill('play')
  await apply()
  assert.equal(await page.locator('.single b').innerText(), '300 s')
  await press('+ Add view')
  await label('Name').fill('By device')
  await choose('View type', 'breakdown')
  await press('Apply changes')
  await page.locator('#issue').getByText(/groupBy/).waitFor()
  await press('+ Add group')
  await choose('Group by 1', 'device')
  await choose('Position', '0')
  await apply()
  assert.equal(await page.locator('article h3').first().innerText(), 'By device')
  await press('Edit view Watch time')
  await choose('Position', '0')
  await apply()
  assert.equal(await page.locator('article h3').first().innerText(), 'Watch time')
  await press('Edit section')
  await choose('Position', '1')
  await apply()
  await press('+ Add view')
  await label('Name').fill('Handoffs')
  await choose('View type', 'transition')
  await choose('Require a change in', 'device')
  await press('+ Add match')
  await choose('Match by actor and item, plus 1', 'action')
  await press('+ Compare previous and current')
  await choose('Previous value', 'observed.position')
  await choose('Actual', 'observed.position')
  await label('Tolerance (s)').fill('2')
  await apply()
  const saved = join(root, 'layout.json')
  await save('Save layout', saved)
  const layout = JSON.parse(await readFile(saved))
  assert.deepEqual(layout.sections.map(section => section.title), ['Overview', 'Playback', 'Journeys', 'Evidence'])
  assert.deepEqual(layout.views.at(-1).matchBy, ['action'])
  assert.equal(layout.views.at(-1).tolerance, 2)
  await press('Edit view Handoffs')
  await press('Remove view')
  await page.getByText('Handoffs', { exact: true }).waitFor({ state: 'hidden' })
  await load(saved)
  await page.getByText('Visits by day').waitFor()
  await choose('Recorded run', '1')
  await page.locator('[data-key=failed]').getByText('0').waitFor()
  const html = join(root, 'report.html')
  await save('Export HTML', html)
  const cli = execFileSync(process.execPath, ['lab.mjs', '--report', runs[1], '--report-definition', saved, '--html'])
  assert.deepEqual(await readFile(html), cli)
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(html).href)
  await page.getByText('Visits by day').waitFor()
  assert.equal(await page.locator('#tools button').count(), 0)
  await page.locator('#sections button').filter({ hasText: 'Playback' }).press('Enter')
  assert.equal(await page.locator('article').count(), 3)
  await page.locator('.single').first().press('Enter')
  await page.getByText(/position.*300 s.*fixture/).first().waitFor()
  assert.deepEqual(errors, [])
  console.log('Edge report passed · desktop and narrow, keyboard access, visual editing, validation, dataset switching, offline CLI parity')
} finally {
  await browser.close()
  server.close()
  await rm(root, { recursive: true, force: true })
}
