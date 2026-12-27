import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generatePeople, renderEvidence, renderReplay, study, summarize, template } from '../index.mjs'
import { printable } from '../lib/print.mjs'
import '../examples/register.mjs'
import { checkProgress } from '../examples/progress.mjs'

function evidence({ steps, coverage }) {
  return renderEvidence({
    title: 'Can an old phone overwrite a newer save?',
    description: 'Jo watches Inside the observatory. Four updates reach a local SQLite database. The phone sends its offline position two days late.',
    tracks: [{
      mode: 'server-only',
      platform: 'SQLite',
      label: 'The winter film club',
      context: 'One fictional viewer and one film. The stored timestamp decides which position wins.',
      scope: 'The device labels describe the inputs. This checks storage only. No app or player ran.',
      planned: coverage.planned,
      steps: steps.map((step) => ({
        ...step,
        displayName: 'Jo Vale',
        name: step.device + ' · ' + (step.action === 'sync' ? 'Send offline progress' : 'Save progress'),
        status: step.error ? 'failed' : 'passed',
        summary: step.facts.accepted ? 'New position saved' : 'Older update ignored',
        detail: step.facts.accepted
          ? 'The submitted timestamp is now the latest for this film.'
          : 'The phone recorded this position before the web save. SQLite kept the newer timestamp.',
        facts: [['Submitted', step.seconds + ' s'], ['Stored', step.facts.seconds + ' s']],
        proof: [['Submitted timestamp', step.recorded], ['Stored timestamp', step.facts.recorded]]
      }))
    }]
  })
}

const asset = (name) => new URL(name, import.meta.url)
const source = (name) => readFile(asset(name), 'utf8')

export async function buildSite(folder) {
  const plan = template('lantern')
  plan.days = 120
  plan.scenario.players.push(...generatePeople(plan, 15))
  const run = study(plan)
  const summary = summarize(run)
  const progress = await checkProgress(run)
  if (!progress.passed || progress.coverage.observed !== 4 || summary.checks.some((check) => !check.passed))
    throw Error('Check the film club example before publishing')
  const data = {
    people: summary.people.map(({ id, name, persona, days }) => ({ id, name, persona, days })),
    daily: summary.daily.map(({ date, events }) => ({ date, events })),
    events: run.events.map(({ player, day, at, device, previousDevice, summary, reason, from, to }) =>
      ({ player, day, at, device, previousDevice, summary, reason, from, to })),
    receipts: progress.steps.map(({ day, device, seconds, facts }) => ({ day, device, seconds, stored: facts.seconds }))
  }
  const layout = await source('layout.html')
  const wrap = (title, body) => layout.replace('@@title@@', title).replace('@@body@@', () => body)
  const index = (await source('index.html')).replace('@@data@@', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  const files = {
    'index.html': wrap('Scenario Lab · Replay months of app use', index),
    'guide.html': wrap('Integration guide · Scenario Lab', await source('guide.html')),
    'replay.html': await renderReplay(run),
    'summary.html': printable(summary, run),
    'evidence.html': evidence(progress)
  }
  const assets = ['style.css', 'explore.js', 'mark.svg', 'observatory.svg', '../replay/art.js']
  const allowed = new Set([...Object.keys(files), ...assets.map((name) => basename(name))])
  await mkdir(folder, { recursive: true })
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !allowed.has(entry.name)) throw Error('Choose a clean output directory for the public site')
  }
  for (const [name, body] of Object.entries(files)) await writeFile(join(folder, name), body)
  for (const name of assets) await copyFile(asset(name), join(folder, basename(name)))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildSite(fileURLToPath(asset('../dist')))
}
