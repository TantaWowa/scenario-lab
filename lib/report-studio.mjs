import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { check, list, record } from './definitions.mjs'
import { journeyReport } from './journey-report.mjs'
import { local } from './journey-studio.mjs'
import { replayStudio } from './replay-studio.mjs'
import { reportLayout } from './report-views.mjs'

function localJSON(file) {
  local(file)
  return JSON.parse(readFileSync(file, 'utf8'))
}

function sessionLabels(tables) {
  const aliases = new Map()
  function label(value) {
    if (typeof value !== 'string') return value
    if (!aliases.has(value)) aliases.set(value, 'Session ' + (aliases.size + 1))
    return aliases.get(value)
  }
  for (const row of tables.visits.rows) {
    label(row.session)
    for (const entry of row.history) label(entry.session)
  }
  const session = key => key === 'session' || key === 'previous.session'
  return function (key, value) {
    if (session(key)) return label(value)
    if (key === 'value' && session(this.field)) return Array.isArray(value) ? value.map(label) : label(value)
    if ((key === 'expected' || key === 'actual') && 'passed' in this && aliases.has(value)) return aliases.get(value)
    return value
  }
}

const formats = {
  png: ['image/png', bytes => bytes.toString('hex', 0, 8) === '89504e470d0a1a0a'],
  jpeg: ['image/jpeg', bytes => bytes.toString('hex', 0, 3) === 'ffd8ff'],
  webp: ['image/webp', bytes => bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'],
  mp4: ['video/mp4', bytes => bytes.toString('latin1', 4, 8) === 'ftyp'],
  webm: ['video/webm', bytes => bytes.toString('hex', 0, 4) === '1a45dfa3']
}

export function reviewedMedia(folder, evidence) {
  const media = Object.create(null)
  let size = 0
  for (const { file } of evidence.rows) {
    if (Object.hasOwn(media, file)) continue
    const path = join(folder, file)
    try {
      size += local(path).size
      check(size <= 100_000_000, 'Media', 'exceeds 100 MB. Select a smaller reviewed set.')
      const ext = file.split('.').pop().toLowerCase()
      const [mime, matches] = formats[ext === 'jpg' ? 'jpeg' : ext]
      const bytes = readFileSync(path)
      media[file] = matches(bytes) ? 'data:' + mime + ';base64,' + bytes.toString('base64') : null
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      media[file] = null
    }
  }
  return media
}

function editable(definition) {
  record(definition, 'report')
  if (definition.sections !== undefined) return definition
  const views = [...list(definition.views ?? [], 'views', true)]
  for (const [kind, title] of [['timeline', 'Journey timeline'], ['evidence', 'Evidence']]) {
    if (views.some(v => v?.kind === kind)) continue
    let id = kind
    while (views.some(v => v?.id === id)) id += '-1'
    views.push({ id, kind, title })
  }
  return { ...definition, views, sections: [{ title: 'Overview', views: views.map(view => view?.id) }] }
}

export function reportStudio(paths = [], definitionFile, options = {}) {
  const initial = editable(definitionFile ? localJSON(resolve(definitionFile)) : {})
  const { views, sections, ...declaration } = initial
  const runs = []
  function add(path) {
    const target = resolve(path)
    const file = lstatSync(target).isDirectory() ? join(target, 'run.json') : target
    const folder = dirname(file)
    runs.push({ file, folder, name: basename(folder) })
  }
  for (const path of paths) add(path)

  function render({ dataset, definition = initial }, action = 'open') {
    check(Number.isInteger(dataset) && runs[dataset], 'Run', 'is unavailable. Choose a listed dataset.')
    const run = runs[dataset]
    const { views, sections, ...source } = editable(definition)
    check(isDeepStrictEqual(source, declaration), 'Project declarations differ.',
      'Start Studio with the matching --report-definition.')
    if (!run.base) {
      const plan = localJSON(join(run.folder, 'plan.json'))
      const receipt = localJSON(run.file)
      const report = journeyReport(plan, receipt, declaration, basename(run.file))
      if (!declaration.input && receipt.runId) {
        run.maskSessions = true
        run.replay = replayStudio(options, plan, receipt, report.tables.visits.rows, reviewedMedia)
      }
      run.media = reviewedMedia(run.folder, report.tables.evidence)
      run.base = report
    }
    const layout = reportLayout({ views, sections }, run.base.tables)
    if (action === 'preview') return layout
    const snapshot = { name: run.name, report: { ...run.base, ...layout }, media: run.media }
    if (run.replay?.attempts.length) snapshot.later = run.replay.attempts
    if (action === 'open' && run.replay?.runId) snapshot.runId = run.replay.runId
    return action === 'export' ? standalone(snapshot, run.maskSessions) : snapshot
  }

  return {
    add,
    open: () => ({ datasets: runs.map(run => run.name), definition: initial }),
    replay(action, data) {
      check(Number.isInteger(data?.dataset) && runs[data.dataset]?.replay, 'Run', 'is unavailable.')
      const { replay, folder, file } = runs[data.dataset]
      return replay.post(action, data, localJSON(join(folder, 'plan.json')), localJSON(file))
    },
    post(action, data) {
      record(data, 'request', ['dataset', 'definition'])
      return render(data, action)
    }
  }
}

function standalone(snapshot, maskSessions) {
  const asset = name => readFileSync(new URL('../web/' + name, import.meta.url), 'utf8')
  const script = asset('controls.js') + '\n' + asset('report-details.js') + '\n' + asset('report.js')
  const digest = createHash('sha256').update(script).digest('base64')
  const policy = `default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'`
  const labels = maskSessions ? sessionLabels(snapshot.report.tables) : undefined
  const data = JSON.stringify(snapshot, labels).replaceAll('<', '\\u003c')
  return asset('report.html')
    .replace(/<link rel="stylesheet"[^]*?<\/head>/, () => `<meta http-equiv="Content-Security-Policy" content="${policy}">
<style>${asset('studio.css')}${asset('report.css')}</style></head>`)
    .replace('</body>', () => `<script id="snapshot" type="application/json">${data}</script><script>${script}</script></body>`)
}
