import { simulate } from '../engine.mjs'
import { validatePlayers } from '../scenario.mjs'
import { day, midnight, overrides } from '../kernel.mjs'
import { milestones, validateGoals } from './goals.mjs'
import { projects, definition, mediaEvents } from './projects.mjs'
import { simulateRoutine } from './routine.mjs'

function array(rows, max, name) {
  if (!Array.isArray(rows) || rows.length > max) throw Error('Enter up to ' + max + ' ' + name)
}

function validate(plan) {
  const {
    version,
    project,
    model,
    scope,
    title,
    startDate,
    days,
    turnDays,
    accessDays,
    sessionDays,
    scenario,
    choices,
    goals,
    checkpoints
  } = plan
  if (version !== 1 || !Object.hasOwn(projects, project) || !['intent', 'weighted'].includes(model))
    throw Error('Unknown plan version, project or decision model')
  if (typeof title !== 'string' || !title.trim() || title.length > 120)
    throw Error('Enter a title of up to 120 characters')
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > 3660 ||
    !Number.isInteger(turnDays) ||
    turnDays < 1 ||
    turnDays > 31
  )
    throw Error('Use 1–3660 days and 1–31 days per turn')
  if (
    !Number.isInteger(accessDays) ||
    !Number.isInteger(sessionDays) ||
    accessDays < 1 ||
    accessDays > sessionDays ||
    sessionDays > 36500
  )
    throw Error('Access must last at least one day and end no later than the session')
  if (midnight(startDate) + days * day >= Date.UTC(10000, 0, 1)) throw Error('Choose an earlier start date')
  array(scenario.players, 200, 'people')
  array(scenario.editorial, 500, 'admin changes')
  array(scenario.catalog, 500, 'catalogue items')
  array(choices, 5000, 'required actions')
  array(goals, 100, 'expectations')
  array(checkpoints, 100, 'checkpoints')
  validatePlayers(scenario.players, scenario.routines)
  const people = new Map(scenario.players.map((p) => [p.id, p]))
  if (
    !scenario.players.some((p) => p.role === 'viewer') ||
    (scope !== 'all' && people.get(scope)?.role !== 'viewer')
  )
    throw Error('Choose at least one active user')
  for (const p of people.values()) {
    if ((p.goal != null && typeof p.goal !== 'string') || !p.interests.every((v) => typeof v === 'string'))
      throw Error('Check the goal and interests for ' + p.id)
  }
  const { ui } = definition(project)
  const media = ui.kind === 'media'
  const actions = media ? [...ui.actions, ...mediaEvents] : ui.actions
  const outcomes = new Set([...actions, 'visit', 'signin', 'signout', 'refresh', 'expire'])
  for (const c of [...goals, ...checkpoints]) {
    if (c.kind != null && !outcomes.has(c.kind)) throw Error('Unknown event for ' + c.title)
    if (c.day != null && (!Number.isInteger(c.day) || c.day < 1)) throw Error('Invalid day for ' + c.title)
    if (c.player && !people.has(c.player)) throw Error('Unknown player for ' + c.title)
    if (typeof c.title !== 'string' || !c.title.trim())
      throw Error('Add a name for each expectation and capture')
  }
  for (const c of choices) {
    if (people.get(c.player)?.role !== 'viewer' || !Number.isInteger(c.day) || c.day < 1)
      throw Error('Choose a user and day for each scripted action')
    if (c.seconds != null && (!media || !Number.isInteger(c.seconds) || c.seconds < 1 || c.seconds > 7200))
      throw Error('Choose 1 to 7200 seconds of playback')
  }
  if (!media && (scenario.editorial.length || scenario.players.some((p) => p.role === 'admin')))
    throw Error('Use a media project for admin actions')
}

function scripts({ startDate, turnDays, choices }) {
  const epoch = midnight(startDate)
  const schedule = new Map()
  const stages = []
  for (const { day: index, player, attendance = 'visit', seconds, ...phases } of choices.toSorted(
    (a, b) => a.day - b.day
  )) {
    const turn = 1 + Math.floor((index - 1) / turnDays)
    const id = turn + '/' + player
    const pending = schedule.get(id) ?? []
    if (pending.at(-1)?.day === index)
      throw Error('Only one scripted action per day for ' + player + ' on day ' + index)
    const key = pending.length ? player + '@day' + index : player
    if (attendance === 'rest' && (seconds != null || Object.keys(phases).length))
      throw Error('A rest day cannot have an action')
    if ('turn' in phases || 'key' in phases) throw Error('Use a day for scripted actions')
    stages.push({ turn, player: key, attendance, ...phases })
    pending.push({ key, day: index, seconds, midnight: epoch + (index - 1) * day })
    schedule.set(id, pending)
  }
  return { scheduled: schedule, ...overrides(stages) }
}

export function study(input) {
  const plan = structuredClone(input)
  validate(plan)
  const { project, scenario, scope, days, title } = plan
  const includes = (row) => scope === 'all' || !row.player || row.player === scope
  const omitted = []
  function active(rows, label) {
    const subset = rows.filter((row) => includes(row) && !(row.day > days))
    if (subset.length < rows.length)
      omitted.push(rows.length - subset.length + ' ' + label + ' outside the selected dates or users')
    return subset
  }
  if (scope !== 'all') scenario.players = scenario.players.filter((p) => p.id === scope)
  for (const item of scenario.editorial) {
    if (!item.date) continue
    if (item.day != null) throw Error('Use either day or date on each editorial entry')
    item.day = 1 + (midnight(item.date) - midnight(plan.startDate)) / day
    delete item.date
  }
  scenario.editorial = active(scenario.editorial, 'changes')
  plan.choices = active(plan.choices, 'scripted actions')
  if (scenario.players.length * Math.ceil(days / plan.turnDays) > 85000)
    throw Error('Reduce people or turns to stay under 85,000 decisions')
  const { scheduled, choose, verify } = scripts(plan)
  const config = definition(project)
  const run = config.ui.kind === 'media' ? simulate : simulateRoutine
  const result = run({ ...plan, choose, scheduled, config, app: config.ui.name, training: config.training })
  verify()
  const checks = validateGoals(active(plan.goals, 'expectations'), result)
  result.checkpoints = milestones(active(plan.checkpoints, 'checkpoints'), result)
  result.checks.push(...checks)
  Object.assign(result.meta, { project, title, app: projects[project], scope, omitted, choices: plan.choices })
  return result
}

export function scenarioFor(ledger) {
  const { meta, players, events, checkpoints = [] } = ledger
  const actors = Object.fromEntries(players.map((p) => [p.id, p]))
  const timeline = events.map((e, i) => ({
    actor: e.player,
    at: e.at,
    title: e.summary,
    action: {
      kind: e.kind,
      device: e.device,
      ...Object.fromEntries(
        ['choice', 'content', 'seconds', 'from', 'to', 'key', 'value', 'network', 'accepted']
          .filter((k) => e[k] != null)
          .map((k) => [k, e[k]])
      )
    },
    captures: checkpoints.filter((m) => m.step === i + 1)
  }))
  return { name: meta.title, seed: meta.seed, actors, events: timeline }
}
