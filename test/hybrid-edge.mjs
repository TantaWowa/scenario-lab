import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import { browserSessions, calendar, drive, edge, visitRoutes } from '../index.mjs'

const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_ROOT ?? '.', 'package.json'))('playwright')
const seed = 97
const visit = (day, hour, device, entry, options) => ({
  actor: 'jo',
  at: new Date(Date.UTC(2027, 0, day, hour)).toISOString(),
  device,
  entry,
  ...options
})
const events = [
  visit(1, 0, 'phone', 'First', { force: 'server-only', reason: 'Start the journal' }),
  visit(1, 1, 'phone', '', { milestone: true, reason: 'Handoff' }),
  visit(1, 2, 'tablet', 'Second', { milestone: true, reason: 'Second device' }),
  visit(1, 3, 'phone', 'Draft', { milestone: true, reason: 'Offline edit', offline: true }),
  visit(3, 0, 'tablet', 'Third'),
  visit(3, 1, 'tablet', 'Fourth'),
  visit(3, 2, 'phone', '', { milestone: true, reason: 'Reconnect' })
]

function journal() {
  const input = document.querySelector('input')
  const button = document.querySelector('button')
  button.onclick = async () => {
    button.disabled = true
    if (input.value) localStorage.pending = input.value
    if (navigator.onLine) {
      const sync = () => fetch('/entries', { method: 'POST', body: localStorage.pending ?? '' })
      let response = await sync()
      if (response.status === 401) {
        await fetch('/renew', { method: 'POST' })
        response = await sync()
      }
      if (!response.ok) throw Error('Sync failed')
      localStorage.cache = (await response.json()).entries.join(', ')
      localStorage.removeItem('pending')
    }
    document.querySelector('output').textContent = localStorage.cache
    input.value = ''
    button.disabled = false
  }
}

async function replay(browser, mode) {
  const clock = calendar()
  const sessions = new Map()
  const entries = []
  const actor = 'jo'
  let expiries = 0
  const server = createServer(async (req, res) => {
    if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin))
      return res.writeHead(403).end()
    const cookie = req.headers.cookie
    if (req.url === '/' || (req.url === '/renew' && sessions.has(cookie))) {
      const key = 'session=' + randomUUID()
      sessions.delete(cookie)
      sessions.set(key, Date.parse(clock.now()) + 86400000)
      res.setHeader('Set-Cookie', key + '; HttpOnly; SameSite=Strict; Path=/')
      if (req.url === '/renew') return res.writeHead(204).end()
      res.setHeader('Content-Type', 'text/html')
      return res.end(
        `<h1>${actor}</h1><input><button>Sync</button><output></output><script>(${journal})()</script>`
      )
    }
    if (req.url !== '/entries') return res.writeHead(404).end()
    if (!req.headers['x-fixture'] && !(sessions.get(cookie) > Date.parse(clock.now()))) {
      expiries++
      return res.writeHead(401).end()
    }
    const entry = await text(req)
    if (entry) entries.push(entry)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ actor, at: clock.now(), entries }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const pool = browserSessions(browser, { origin })
  const api = async (entry) => {
    const response = await fetch(origin + '/entries', {
      method: entry ? 'POST' : 'GET',
      body: entry || undefined,
      headers: { 'x-fixture': 'journal' }
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  const deferred = new Map()
  let page
  const adapter = {
    advanceTo: clock.advanceTo,
    readTime: clock.now,
    async confirm(event) {
      if (event.mode === 'server-only') return api()
      page = await pool.changeUser(event.actor, event.device, event.at)
      page.setDefaultTimeout(4000)
      if (page.url() === 'about:blank') await page.goto(origin)
      return page.evaluate(() => ({
        actor: document.querySelector('h1').textContent,
        at: new Date().toISOString()
      }))
    },
    async perform({ device, entry, offline, mode }) {
      const expired = expiries
      let before, after
      if (mode === 'server-only') {
        if (offline) deferred.set(device, entry)
        else {
          await api(deferred.get(device) ?? entry)
          deferred.delete(device)
        }
      } else {
        const state = () =>
          page.evaluate(() => ({
            cache: document.querySelector('output').textContent,
            pending: localStorage.pending ?? ''
          }))
        before = await state()
        await page.context().setOffline(!!offline)
        await page.locator('input').fill(entry)
        await page.getByRole('button').click()
        await page.locator('button:enabled').waitFor()
        after = await state()
      }
      return { facts: { ...(await api()), before, after, expired: expiries > expired } }
    },
    failureEvidence(_event, _id, error) {
      console.error(error.message)
    }
  }
  try {
    const route = visitRoutes({ mode, seed, sample: 0.25, client: 'Edge' })
    const run = await drive({ actors: { jo: {} }, seed, events }, adapter, {
      route,
      requireConfirmation: true
    })
    assert.equal(run.passed, true)
    assert.deepEqual(run.coverage, { planned: 7, attempted: 7, observed: 7 })
    assert.ok(run.steps.every((s) => s.reason && s.facts.at === s.at && s.facts.actor === s.actor))
    if (mode === 'hybrid') {
      assert.deepEqual(
        run.steps.map((step) => step.mode),
        [
          'server-only',
          'client+server',
          'client+server',
          'client+server',
          'server-only',
          'client+server',
          'client+server'
        ]
      )
      assert.equal(run.steps[5].reason, 'Seeded sample')
    } else assert.ok(run.steps.every((step) => step.mode === mode))
    const history = run.steps.map((step) => step.facts.entries)
    assert.deepEqual(
      history.map((rows) => rows.length),
      [1, 1, 2, 2, 3, 4, 5]
    )
    assert.deepEqual(history.at(-1), ['First', 'Second', 'Third', 'Fourth', 'Draft'])
    if (mode !== 'server-only') {
      const [, first, tablet, offline, , , reconnect] = run.steps.map((step) => step.facts)
      assert.equal(pool.stats().peak, 2)
      assert.equal(first.after.cache, 'First')
      assert.deepEqual(tablet.before, { cache: '', pending: '' })
      assert.deepEqual(offline.after, { cache: 'First', pending: 'Draft' })
      assert.deepEqual(reconnect.before, offline.after)
      assert.equal(reconnect.expired, true)
      assert.deepEqual(reconnect.after, { cache: entries.join(', '), pending: '' })
    } else assert.equal(pool.stats().opened, 0)
    console.log(mode, run.coverage, { devices: pool.stats().peak, expiries })
    if (mode === 'hybrid')
      for (const step of run.steps)
        console.log(step.device, step.mode, step.reason, step.facts.after ?? step.facts.entries)
    return history
  } finally {
    await pool.close()
    await new Promise((done) => server.close(done))
  }
}

const browser = await edge(chromium)
try {
  const control = await replay(browser, 'server-only')
  for (const mode of ['client+server', 'hybrid']) assert.deepEqual(await replay(browser, mode), control)
} finally {
  await browser.close()
}
