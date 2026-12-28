#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { template, saveRun, generatePeople, projects, planJourney, runJourney, saveJourney } from './index.mjs'

const standalone = !Object.keys(projects).length
if (standalone) await import('./examples/register.mjs')
const journeyOptions = ['definitions', 'capabilities', 'scenario', 'campaign', 'route', 'runners']
const strings = [
  ...journeyOptions,
  'control', 'preview', 'before', 'after', 'operator',
  'plan',
  'report-definition',
  'people',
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
    report: { type: 'string', multiple: true },
    html: { type: 'boolean' },
    studio: { type: 'boolean' },
    print: { type: 'boolean' },
    summary: { type: 'boolean' }
  }
})
if (values.help) {
  console.log(`scenario-lab [--plan file.json | --project ${Object.keys(projects).join('|')}] [--print]
  [--id unique-run-name] [--user v01|all] [--seed 316] [--start 2027-01-01]
  [--days 31] [--turn-days 1] [--model intent|weighted] [--add-users 10]
  [--access-days 7] [--session-days 35] [--reports reports] [--evidence evidence.json]
scenario-lab --definitions file.json --capabilities file.json (--scenario ID | --campaign ID)
  [--print] [--seed 316] [--user all] [--model weighted|intent] [--start 2027-01-01] [--days 7]
  [--route server-only|client+server|hybrid] [--runners 1] [--reports reports] [--id run-name]
scenario-lab --report RUN_FOLDER_OR_RECEIPT [--report-definition file.json] [--summary | --html [--people highlights.json]]
scenario-lab --studio --report RUN_FOLDER_OR_RECEIPT [--report OTHER_RUN] [--report-definition file.json]
scenario-lab --studio [--definitions file.json --capabilities file.json --reports reports]
scenario-lab --control describe|status|reports
scenario-lab --control preview|run (--id SAVED_RUN | --scenario ID) [--before VISIT | --after VISIT] [--operator agent|human] [--print]
scenario-lab --control start --preview PREVIEW_ID
scenario-lab --control transfer --id ACTIVE_RUN --operator agent|human
scenario-lab --control resume|stop --id ACTIVE_RUN
Set SCENARIO_LAB_PORT to the local app Studio port (default 5191).
scenario-lab --compare-runners 3
scenario-lab --compare-decisions local-port
scenario-lab --replay-decisions comparison.json`)
  process.exit()
}
async function reportCommand({ report: paths, studio, summary, html, people, 'report-definition': definition, ...other }) {
  if (people !== undefined && (!people || !html)) throw Error('Use --people FILE with --report and --html')
  if (!paths || Object.keys(other).length || (studio && (summary || html)))
    throw Error('Use --report with a saved run directory or receipt and optional --report-definition')
  if (studio) {
    const { startStudio } = await import('./studio.mjs')
    return startStudio({ runs: paths, reportDefinition: definition })
  }
  if (paths.length !== 1 || (html && summary)) throw Error('Choose one --report and either --html or --summary.')
  if (people) {
    const { peopleReplay } = await import('./lib/people-replay.mjs')
    return process.stdout.write(peopleReplay(paths[0], people, definition))
  }
  if (html) {
    const { reportStudio } = await import('./lib/report-studio.mjs')
    return process.stdout.write(reportStudio(paths, definition).post('export', { dataset: 0 }))
  }
  const { loadJourneyReport } = await import('./lib/journey-report.mjs')
  const report = await loadJourneyReport(paths[0], definition && JSON.parse(await readFile(definition, 'utf8')))
  if (summary) {
    const views = Object.fromEntries(report.views.map(({ id, groups }) =>
      [id, groups.map(({ by, value, unit, passed, failed, missing }) => ({ by, value, unit, passed, failed, missing }))]))
    console.log(JSON.stringify({ summary: report.summary, views }, null, 2))
  } else console.log(JSON.stringify(report, null, 2))
}

if (values.control) {
  const { control } = await import('./lib/control.mjs')
  try {
    console.log(JSON.stringify(await control(values), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
} else if ('people' in values || 'report' in values || 'report-definition' in values || values.summary || values.html) {
  await reportCommand(values)
} else if (values.studio) {
  for (const key of Object.keys(values))
    if (!['studio', 'definitions', 'capabilities', 'reports'].includes(key))
      throw Error('--' + key + ' cannot be used with --studio')
  const { startStudio } = await import('./studio.mjs')
  await startStudio({ definitions: values.definitions, capabilities: values.capabilities, folder: values.reports })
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
} else if (journeyOptions.some((key) => key in values)) {
  const allowed = [...journeyOptions, 'print', 'seed', 'user', 'model', 'start', 'days', 'reports', 'id']
  for (const key of Object.keys(values))
    if (!allowed.includes(key)) throw Error('--' + key + ' cannot be used with editable journeys')
  if (!values.definitions || !values.capabilities) throw Error('Supply --definitions and --capabilities')
  const definitions = JSON.parse(await readFile(values.definitions, 'utf8'))
  const capabilities = JSON.parse(await readFile(values.capabilities, 'utf8'))
  const plan = planJourney(definitions, capabilities, {
    scenario: values.scenario,
    campaign: values.campaign,
    user: values.user,
    model: values.model,
    route: values.route,
    startDate: values.start,
    days: 'days' in values ? Number(values.days) : undefined,
    seed: 'seed' in values ? Number(values.seed) : undefined
  })
  if (values.print) console.log(JSON.stringify(plan, null, 2))
  else {
    if (plan.project !== 'lantern') throw Error('Use --print to preview or runJourney with your project driver')
    const { festivalDriver } = await import('./examples/festival.mjs')
    const run = await runJourney(plan, festivalDriver(), { runners: Number(values.runners ?? 1) })
    const folder = resolve(values.reports ?? 'reports')
    const id = values.id ?? 'run-' + Date.now()
    await saveJourney(folder, id, plan, run)
    const receipt = pathToFileURL(resolve(folder, id, 'run.json'))
    for (const note of plan.notices) console.log(note)
    console.log('Fictional fixture · ' + run.coverage.observed + '/' + run.coverage.planned + ' visits observed')
    console.log(run.coverage.attempted + ' attempted · ' + run.steps.filter(step => step.error).length + ' errors')
    console.log(receipt.href)
  }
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
  console.log(resolve(folder, id, 'replay.html'))
}
