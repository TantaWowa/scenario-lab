import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  generatePeople, planJourney, renderEvidence, renderReplay, runJourney, saveJourney, study, summarize, template
} from '../index.mjs'
import { festivalDriver } from '../examples/festival.mjs'
import { peopleReplay } from '../lib/people-replay.mjs'
import { printable } from '../lib/print.mjs'
import '../examples/register.mjs'
import { checkProgress } from '../examples/progress.mjs'

function evidence({ steps, coverage }) {
  return renderEvidence({
    title: 'Offline sync across devices',
    description: 'Compare the submitted and stored timestamps for four playback updates. On day 4, the phone sends a position it recorded on day 2.',
    tracks: [{
      mode: 'server-only',
      platform: 'SQLite',
      label: 'Playback progress',
      context: 'The test accepts an update only if the viewing time is newer than the stored timestamp.',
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

async function calendar(directory, campaign) {
  const fixture = async name => JSON.parse(await source(directory + '/' + name + '.json'))
  const plan = planJourney(await fixture('definitions'), await fixture('capabilities'), { campaign })
  const run = await runJourney(plan, festivalDriver())
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'festival-'))
  try {
    await saveJourney(dir, 'opening', plan, run)
    return peopleReplay(join(dir, 'opening'), await fixture('highlights'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function buildSite(folder) {
  const plan = template('lantern')
  plan.days = 365
  plan.scenario.players.push(...generatePeople(plan, 15))
  const run = study(plan)
  const summary = summarize(run)
  const progress = await checkProgress(run)
  if (!progress.passed || progress.coverage.observed !== 4 || summary.checks.some((check) => !check.passed))
    throw Error('Check the offline sync example before publishing')
  function highlights(players, days) {
    return players.map((id) => {
      const events = run.events.filter((event) => event.player === id)
      return days.map((day) => {
        const today = events.filter((event) => event.day === day)
        const action = today.find((event) => event.kind === 'sync' || event.kind === 'expire') ?? today.at(-1)
        if (!action) throw Error(`Missing highlight for ${id} on day ${day}`)
        const { player, kind, device, previousDevice, from, to } = action
        return { day, player, kind, device, previousDevice, from, to }
      })
    })
  }
  const data = {
    year: highlights(['v01', 'v02', 'v09'], [1, 70, 170, 272, 365]),
    preview: highlights(['v01', 'v05', 'v09'], [1, 2, 3, 4, 5]),
    people: summary.people.map(({ id, name, persona, days, handoffs }) => ({ id, name, persona, days, handoffs })),
    daily: summary.daily.map(({ date, events }) => ({ date, events })),
    events: run.events.map(({ player, day, at, device, previousDevice, summary, reason, from, to }) =>
      ({ player, day, at, device, previousDevice, summary, reason, from, to })),
    receipts: progress.steps.map(({ day, device, seconds, facts }) => ({ day, device, seconds, stored: facts.seconds }))
  }
  const position = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  const writes = data.receipts.map(({ day, device, seconds, stored }) => {
    const sourceName = device.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    return `<tr${seconds === stored ? '' : ' class="late"'}>
      <td>${day}</td><td>${sourceName}</td><td>${position(seconds)}</td><td>${position(stored)}</td>
    </tr>`
  }).join('')
  const layout = await source('layout.html')
  const wrap = (title, description, body) => layout
    .replace('@@title@@', title)
    .replace('@@description@@', description)
    .replace('@@body@@', () => body)
  const figures = [
    ['Simulated days', plan.days],
    ['People', run.players.length],
    ['Visits', run.totals.visits],
    ['Device handoffs', run.totals.handoffs],
    ['Expired sessions', run.totals.expired]
  ].map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${value.toLocaleString('en-US')}</dd></div>`
  ).join('')
  const index = (await source('index.html'))
    .replace('@@figures@@', figures)
    .replace('@@handoffs@@', data.people[0].handoffs)
    .replace('@@writes@@', () => writes)
    .replace('@@data@@', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  const files = {
    'index.html': wrap('Scenario Lab · Simulate a year in the life of your app',
      'Simulate a year of people using your app. Coordinate client and server clocks, switch between saved device sessions and replay the moments that matter.', index),
    'guide.html': wrap('Integration guide · Scenario Lab',
      'Create people and routines in Studio, coordinate client and server clocks and connect a driver to run a year of activity across devices.', await source('guide.html')),
    'cli.html': wrap('CLI reference · Scenario Lab',
      'Commands, flags, defaults, output files and exit codes for Scenario Lab simulations, journeys and reports.', await source('cli.html')),
    'replay.html': await renderReplay(run),
    'people.html': await calendar('../examples', 'festival'),
    'club.html': await calendar('club', 'afterDark'),
    'summary.html': printable(summary, run),
    'evidence.html': evidence(progress)
  }
  const assets = ['style.css', 'explore.js', 'mark.svg']
  const allowed = new Set([...Object.keys(files), ...assets])
  await mkdir(folder, { recursive: true })
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !allowed.has(entry.name)) throw Error('Choose a clean output directory for the public site')
  }
  for (const [name, body] of Object.entries(files)) await writeFile(join(folder, name), body)
  for (const name of assets) await copyFile(asset(name), join(folder, name))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildSite(fileURLToPath(asset('../dist')))
}
