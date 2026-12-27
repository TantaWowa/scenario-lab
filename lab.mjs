#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { template, saveRun, generatePeople, projects } from './index.mjs'

const standalone = !Object.keys(projects).length
if (standalone) await import('./examples/register.mjs')
const strings = [
  'plan',
  'project',
  'id',
  'seed',
  'days',
  'turn-days',
  'start',
  'model',
  'user',
  'access-days',
  'session-days',
  'evidence',
  'reports',
  'add-users',
  'compare-runners',
  'compare-decisions',
  'replay-decisions'
]
const { values } = parseArgs({
  options: {
    ...Object.fromEntries(strings.map((key) => [key, { type: 'string' }])),
    help: { type: 'boolean' },
    studio: { type: 'boolean' },
    print: { type: 'boolean' }
  }
})
if (values.help) {
  console.log(`scenario-lab [--plan file.json | --project ${Object.keys(projects).join('|')}] [--print]
  [--id unique-run-name] [--user v01|all] [--seed 316] [--start 2027-01-01]
  [--days 31] [--turn-days 1] [--model intent|weighted] [--add-users 10]
  [--access-days 7] [--session-days 35] [--reports reports] [--evidence evidence.json]
scenario-lab --studio
scenario-lab --compare-runners 3
scenario-lab --compare-decisions local-port
scenario-lab --replay-decisions comparison.json`)
  process.exit()
}
if (values.studio) {
  if (Object.keys(values).length !== 1) throw Error('Use --studio on its own')
  const { startStudio } = await import('./studio.mjs')
  await startStudio()
} else if ('compare-runners' in values || 'compare-decisions' in values || 'replay-decisions' in values) {
  if (!standalone || Object.keys(values).length !== 1) throw Error('Use the standalone fictional sample only')
  let report
  if ('compare-runners' in values) {
    const { compareRunners } = await import('./examples/runners.mjs')
    report = await compareRunners(Number(values['compare-runners']))
  } else {
    const { compare, replay } = await import('./examples/decisions.mjs')
    report =
      'compare-decisions' in values
        ? await compare(values['compare-decisions'])
        : replay(JSON.parse(await readFile(values['replay-decisions'], 'utf8')))
  }
  await new Promise((done) => process.stdout.write(JSON.stringify(report, null, 2) + '\n', done))
  process.exit()
} else {
  if (values.plan && values.project) throw Error('Choose either a plan file or a project')
  const plan = values.plan ? JSON.parse(await readFile(values.plan, 'utf8')) : template(values.project)
  for (const [name, key] of Object.entries({ user: 'scope', start: 'startDate', model: 'model' }))
    if (name in values) plan[key] = values[name]
  for (const [name, key] of Object.entries({
    seed: 'seed',
    days: 'days',
    'turn-days': 'turnDays',
    'access-days': 'accessDays',
    'session-days': 'sessionDays'
  }))
    if (name in values) plan[key] = Number(values[name])
  if (values['add-users']) plan.scenario.players.push(...generatePeople(plan, Number(values['add-users'])))
  if (values.print) {
    console.log(JSON.stringify(plan, null, 2))
    process.exit()
  }
  const id = values.id ?? 'run-' + Date.now()
  const folder = resolve(values.reports ?? 'reports')
  const summary = await saveRun(folder, id, plan, { evidence: values.evidence })
  const failed = summary.checks.filter((c) => !c.passed)
  console.log(
    summary.app +
      ' · ' +
      summary.days +
      (summary.days === 1 ? ' day · ' : ' days · ') +
      summary.players +
      (summary.players === 1 ? ' person · ' : ' people · ') +
      summary.elapsedMs +
      ' ms in simulation'
  )
  console.log(summary.totals)
  for (const detail of summary.omitted) console.log(detail)
  console.log(summary.checks.length - failed.length + '/' + summary.checks.length + ' checks passed')
  for (const c of failed) console.error(c.name + ' · ' + c.detail)
  console.log(resolve(folder, id, 'replay.html'))
  if (failed.length) process.exitCode = 1
}
