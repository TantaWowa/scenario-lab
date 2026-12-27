import { createServer } from 'node:http'
import { journeyStudio } from './lib/journey-studio.mjs'
import { reportStudio } from './lib/report-studio.mjs'
import { verification } from './lib/verification.mjs'
import { readFile, readdir } from 'node:fs/promises'
import { resolve, join, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { template, generatePeople, descriptions } from './lib/templates.mjs'
import { study } from './lib/study.mjs'
import { saveRun, files } from './lib/report.mjs'

const types = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.json': 'application/json',
  '.csv': 'text/csv'
}
const assets = {
  '/': 'web/index.html',
  '/studio.css': 'web/studio.css',
  '/studio.js': 'web/studio.js',
  '/controls.js': 'web/controls.js',
  '/fields.js': 'web/fields.js',
  '/art.js': 'replay/art.js'
}
const journeyAssets = {
  '/': 'web/journey.html',
  '/art.js': 'replay/art.js',
  '/studio.css': 'web/studio.css',
  '/controls.js': 'web/controls.js',
  '/journey.css': 'web/journey.css',
  '/journey-forms.js': 'web/journey-forms.js',
  '/journey.js': 'web/journey.js'
}
const reportAssets = {
  '/report': 'web/report.html',
  '/studio.css': 'web/studio.css',
  '/controls.js': 'web/controls.js',
  '/report.js': 'web/report.js',
  '/report-details.js': 'web/report-details.js',
  '/report-fields.js': 'web/report-fields.js',
  '/report-editor.js': 'web/report-editor.js',
  '/report-replay.js': 'web/report-replay.js',
  '/report.css': 'web/report.css'
}
const runKey = /^[a-z0-9][a-z0-9-]{0,71}$/
const studioPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
const reportPolicy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
const short = (id, s) => ({
  id,
  title: s.title,
  app: s.app,
  project: s.project,
  startDate: s.startDate,
  days: s.days,
  seed: s.seed,
  model: s.model,
  observed: s.observed,
  observedState: s.observedState,
  players: s.players,
  events: s.events,
  totals: s.totals,
  created: s.created,
  elapsedMs: s.elapsedMs,
  checks: s.checks.length,
  passed: s.checks.filter((c) => c.passed).length,
  omitted: s.omitted
})

async function catalog(folder) {
  const entries = await readdir(folder, { withFileTypes: true }).catch((e) => {
    if (e.code === 'ENOENT') return []
    throw e
  })
  const list = []
  for (const d of entries) {
    if (!d.isDirectory() || !runKey.test(d.name)) continue
    try {
      const summary = JSON.parse(await readFile(join(folder, d.name, 'summary.json'), 'utf8'))
      list.push(short(d.name, summary))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  return list.sort((a, b) => b.created.localeCompare(a.created))
}

async function body(req) {
  const data = []
  let length = 0
  for await (const part of req) {
    length += part.length
    if (length > 1_000_000) throw Error('Plans must be under 1 MB')
    data.push(part)
  }
  return JSON.parse(Buffer.concat(data).toString('utf8'))
}

export function studio({ folder = resolve('reports'), adapter, definitions, capabilities, createDriver, replayDriver, runs, reportDefinition } = {}) {
  const journey = definitions !== undefined || (capabilities !== undefined && !runs) || createDriver
    ? journeyStudio({ folder, definitions, capabilities, createDriver })
    : null
  if (replayDriver && !capabilities) throw Error('Reopening requires trusted project capabilities.')
  const reports = journey || runs ? reportStudio(runs, reportDefinition, { folder, capabilities, replayDriver }) : null
  let operating = false
  async function operate(action) {
    if (operating) throw Error('Wait for the current device operation to finish.')
    operating = true
    try {
      return await action()
    } finally {
      operating = false
    }
  }
  const pages = journey ? { ...journeyAssets, ...reportAssets } : runs ? { ...reportAssets, '/': 'web/report.html' } : assets
  const app = verification(folder, adapter)
  return createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort
    function send(status, payload, mime = 'application/json', policy = studioPolicy) {
      res.writeHead(status, {
        'Content-Type': mime + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': policy
      })
      res.end(Buffer.isBuffer(payload) ? payload : JSON.stringify(payload))
    }
    const blocked = () => send(403, { error: 'Use the local editor on this computer.' })
    const missing = () => send(404, { error: 'No such resource' })
    if (
      req.socket.localAddress !== '127.0.0.1' ||
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      return blocked()
    const path = req.url
    try {
      if (req.method === 'POST') {
        if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json')
          return blocked()
        if (reports) {
          if (replayDriver && ['/api/report/targets', '/api/report/reopen'].includes(path)) {
            const data = await body(req)
            const result = path === '/api/report/targets' ? await reports.replay('targets', data)
              : await operate(() => reports.replay('reopen', data))
            return send(200, result)
          }
          const action = path.match(/^\/api\/report\/(open|preview|export)$/)
          if (action) {
            const result = reports.post(action[1], await body(req))
            if (action[1] !== 'export') return send(200, result)
            res.setHeader('Content-Disposition', 'attachment; filename="report.html"')
            return send(200, Buffer.from(result), 'text/html')
          }
          if (!journey) return missing()
        }
        if (journey) {
          const action = path.match(/^\/api\/journey\/(preview|save|run|generate)$/)
          if (!action) return missing()
          const data = await body(req)
          const submit = () => journey.post(action[1], data)
          const result = await (action[1] === 'run' ? operate(submit) : submit())
          if (action[1] === 'run') reports.add(join(folder, result.id))
          return send(action[1] === 'run' ? 201 : 200, result)
        }
        if (path === '/api/verify' && app.start) {
          const input = await body(req)
          if (typeof input?.id !== 'string' || !runKey.test(input.id) || Object.keys(input).length !== 1)
            return blocked()
          return send(202, await app.start(input.id))
        }
        if (!['/api/runs', '/api/generate', '/api/validate'].includes(path)) return missing()
        const data = await body(req)
        if (path === '/api/validate') {
          study(data)
          return send(200, { valid: true })
        }
        if (path === '/api/generate') return send(200, generatePeople(data.plan, data.count))
        const id = 'run-' + Date.now() + '-' + randomUUID().slice(0, 6)
        const s = await saveRun(folder, id, data)
        return send(201, short(id, s))
      }
      if (req.method !== 'GET') return blocked()
      if (Object.hasOwn(pages, path)) {
        const file = pages[path]
        const policy = file === 'web/report.html' ? studioPolicy + '; media-src data:' : studioPolicy
        return send(200, await readFile(new URL(file, import.meta.url)), types[extname(file)], policy)
      }
      if (reports && path === '/api/report') return send(200, reports.open())
      if (reports && !journey) return missing()
      if (journey) {
        if (path === '/api/journey') return send(200, journey.open())
        const match = path.match(/^\/reports\/(journey-[a-f0-9-]+)\/((?:plan|run)\.json)$/)
        const data = match && journey.receipt(match[1], match[2])
        return data ? send(200, data) : missing()
      }
      if (path === '/api/adapter') return send(200, app.status())
      if (path === '/api/runs') return send(200, await catalog(folder))
      if (path === '/api/projects') return send(200, descriptions())
      const pack = path.match(/^\/api\/template\/([a-z][a-z0-9-]{0,63})$/)
      if (pack && descriptions().some((p) => p.id === pack[1])) return send(200, template(pack[1]))
      const match = path.match(/^\/reports\/([a-z0-9-]+)\/([a-z.]+)$/)
      if (match && runKey.test(match[1]) && (files.includes(match[2]) || match[2] === 'observed.html')) {
        const [, id, file] = match
        const data = await readFile(join(folder, id, file))
        if (file.endsWith('.csv'))
          res.setHeader('Content-Disposition', 'attachment; filename="' + id + '-' + file + '"')
        return send(200, data, types[extname(file)], reportPolicy)
      }
      return missing()
    } catch (error) {
      if (error.code === 'ENOENT') return missing()
      if (error instanceof SyntaxError) return send(400, { error: 'Check the JSON syntax.' })
      if (error.code) return send(500, { error: 'Unable to read or write the local report.' })
      send(error.status ?? 400, { error: String(error.message).slice(0, 240) })
    }
  })
}

export async function startStudio(options) {
  if (!options?.definitions && !descriptions().length) await import('./examples/register.mjs')
  const server = studio(options)
  server.listen(Number(process.env.SCENARIO_LAB_PORT ?? 5191), '127.0.0.1', () =>
    console.log('Scenario Lab · http://127.0.0.1:' + server.address().port)
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await startStudio()
