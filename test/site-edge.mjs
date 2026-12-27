import assert from 'node:assert/strict'
import { once } from 'node:events'
import { access, readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'
import { edge } from '../index.mjs'

const files = await readdir('dist')
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }
const server = createServer(async (req, res) => {
  const name = req.url.replace(/^\/(scenario-lab\/)?/, '') || 'index.html'
  if (name === 'favicon.ico') return res.writeHead(204).end()
  if (!files.includes(name)) return res.writeHead(404).end()
  res.setHeader('Content-Type', types[extname(name)] + '; charset=utf-8')
  res.end(await readFile(join('dist', name)))
})
const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_ROOT ?? '.', 'package.json'))('playwright')
const browser = await edge(chromium)
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const issues = []
  for (const [mount, width] of [['/', 1440], ['/scenario-lab/', 390], ['/scenario-lab/', 320]]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } })
    page.setDefaultTimeout(4000)
    page.on('pageerror', (error) => issues.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') issues.push(message.text())
    })
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin === origin && url.pathname.startsWith(mount)) return route.continue()
      issues.push(url.href)
      return route.abort()
    })
    const base = origin + mount
    const paths = new Set()
    const links = new Set()
    for (const name of files.filter((file) => file.endsWith('.html'))) {
      await page.goto(base + name)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name)
      paths.add(base + name)
      for (const id of await page.locator('[id]').evaluateAll((nodes) => nodes.map((node) => node.id)))
        paths.add(base + name + '#' + id)
      for (const href of await page.locator('a[href]').evaluateAll((nodes) => nodes.map((node) => node.href)))
        links.add(href)
    }
    for (const link of links) {
      const repo = 'https://github.com/TantaWowa/scenario-lab'
      if (link === repo || link === 'https://www.npmjs.com/package/@tantawowa/scenario-lab') continue
      const prefix = repo + '/blob/main/'
      if (link.startsWith(prefix)) {
        const [file, anchor] = link.slice(prefix.length).split('#')
        await access(file)
        if (anchor) {
          const headings = (await readFile(file, 'utf8')).split('\n').filter(line => /^#+ /.test(line))
          assert.ok(headings.some(line => line.replace(/^#+ /, '').toLowerCase().replaceAll(' ', '-') === anchor), link)
        }
      } else assert.ok(paths.has(link), link)
    }
    await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
    await page.goto(base)
    assert.equal(await page.locator('#people button').count(), 20)
    assert.equal(await page.locator('#lanes .track').count(), 3)
    const toggle = page.locator('#toggle')
    const progress = () => page.locator('.track svg').first().evaluate((svg) => svg.getBoundingClientRect().x)
    if (width === 390) {
      assert.equal(await toggle.getAttribute('aria-label'), 'Play animation')
      assert.match(await page.innerText('#clock'), /Day 70 of 365/)
    } else if (width === 1440) {
      assert.equal(await toggle.getAttribute('aria-label'), 'Pause animation')
      const start = await progress()
      await page.waitForFunction(() => document.querySelector('#clock').textContent.includes('Day 70 of 365'), null, { timeout: 6000 })
      assert.ok(await progress() > start)
      await toggle.click()
      const stopped = await progress()
      await page.waitForTimeout(120)
      assert.equal(await progress(), stopped)
    }
    await page.getByLabel('Show day 70', { exact: true }).click()
    assert.match(await page.innerText('#moment'), /Apple TV.*web.*7:11/)
    await page.locator('#follow').click()
    assert.equal(await page.inputValue('#seek'), '70')
    assert.match(await page.innerText('#events'), /Apple TV → Web · 7:11/)
    await page.getByLabel('Show day 365').click()
    assert.match(await page.innerText('#moment'), /100 times/)
    await page.getByRole('button', { name: 'Sep 29 · Session expires' }).click()
    assert.equal(await page.inputValue('#seek'), '272')
    assert.match(await page.innerText('#events'), /Session ended.*Signed in/s)
    await page.locator('#people button').filter({ hasText: 'Max Heath' }).click()
    assert.equal(await page.inputValue('#seek'), '272')
    assert.match(await page.innerText('#events'), /No events/)
    await page.locator('#earlier').click()
    assert.equal(await page.inputValue('#seek'), '17')
    await page.locator('#sync').click()
    await page.getByLabel('Show day 4').click()
    await page.locator('#follow').click()
    assert.equal(await page.inputValue('#seek'), '4')
    assert.match(await page.innerText('#moment'), /1:40.*5:00/)
    assert.match(await page.locator('#lanes .lane').nth(1).innerText(), /Sync.*iPhone/s)
    await page.getByLabel('Show day 5').click()
    assert.match(await page.innerText('#moment'), /6:30.*Apple TV.*14:00/)
    await page.getByLabel('Restart animation').click()
    assert.match(await page.innerText('#clock'), /Day 1 of 5/)
    await toggle.click()
    if (width === 1440) {
      await page.getByLabel('Play timeline').click()
      await page.waitForFunction(() => document.getElementById('seek').value === '5')
      await page.getByLabel('Pause timeline').click()
      assert.match(await page.innerText('#events'), /iPhone → Apple TV/)
      await page.locator('#back').click()
    }
    const press = (key) => page.keyboard.press(key)
    await page.locator('#seek').focus()
    await press('ArrowRight')
    assert.match(await page.innerText('#events'), /iPhone → Apple TV/)
    await press('End')
    assert.equal(await page.inputValue('#seek'), '365')
    assert.match(await page.innerText('#events'), /iPhone → Apple TV/)
    await press('Home')
    await press('Tab')
    await press('Enter')
    assert.match(await page.innerText('#name'), /Everyone/)
    await press('Tab')
    await press('End')
    assert.match(await page.innerText('#name'), /Kira Ito/)
    await press('Home')
    assert.match(await page.innerText('#name'), /Jo Vale/)
    await press('ArrowDown')
    assert.match(await page.innerText('#name'), width > 760 ? /Ren Pike/ : /Niko Glen/)
    await page.locator('#writes tr.late a').click()
    assert.match(await page.innerText('#events'), /Web → iPhone · 5:00 → 6:30/)
    await page.locator('#events summary').nth(1).press('Enter')
    assert.match(await page.innerText('#events'), /later position/)
    await page.locator('#proof').click()
    await page.locator('a[href="evidence.html"]').click()
    assert.match(await page.innerText('#totals'), /4 \/ 4/)
    await page.selectOption('#day', '4')
    assert.match(await page.innerText('#list'), /Older update ignored/)
    assert.match(await page.innerText('#facts'), /100 s.*300 s/s)
    await page.locator('#proof').press('Enter')
    assert.match(await page.innerText('#observed'), /2027-01-02.*2027-01-03/s)
    await page.close()
  }
  const staticPage = await browser.newPage({ javaScriptEnabled: false })
  await staticPage.goto(origin)
  assert.equal(await staticPage.locator('#writes tr').count(), 4)
  assert.deepEqual(await staticPage.locator('#writes tr.late td').allTextContents(), ['4', 'iPhone', '1:40', '5:00'])
  await staticPage.close()
  assert.deepEqual(issues, [])
  console.log('Edge passed · root and nested paths, local links, 3 widths, keyboard, day, person and stored position')
} finally {
  await browser.close()
  server.close()
}
