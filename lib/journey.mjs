import { day, midnight, randomStream, rounds } from '../kernel.mjs'
import { validateDefinitions } from './definitions.mjs'
import { bias, train } from './intent.mjs'
import { visitRoutes } from './time.mjs'

function select({ scenarios, campaigns }, { scenario, campaign }) {
  if ((scenario === undefined) === (campaign === undefined)) throw Error('Choose one scenario or campaign')
  if (campaign !== undefined) {
    if (typeof campaign !== 'string' || !Object.hasOwn(campaigns, campaign))
      throw Error('Unknown campaign ' + campaign)
    return campaigns[campaign]
  }
  if (typeof scenario !== 'string' || !Object.hasOwn(scenarios, scenario))
    throw Error('Unknown scenario ' + scenario)
  const { title, events } = scenarios[scenario]
  return {
    title,
    days: events.reduce((last, event) => Math.max(last, event.day), 1),
    startDate: '2027-01-01',
    seed: 316,
    scenarios: [{ scenario, day: 1 }]
  }
}

function habitScores({ goal, interests, habits }) {
  const descriptions = habits.map(({ action, params = {} }, index) => [
    index,
    [action, ...Object.values(params)].join(' ')
  ])
  return train(Object.fromEntries(descriptions))([goal, ...interests].join(' '))
}

export function planJourney(definitions, capabilities, options = {}) {
  const { project, personas, scenarios } = validateDefinitions(definitions, capabilities)
  const selected = select(definitions, options)
  const {
    user = 'all',
    model = 'weighted',
    startDate = selected.startDate,
    seed = selected.seed,
    days = selected.days,
    route
  } = options
  if (!['weighted', 'intent'].includes(model)) throw Error('Choose a weighted or intent model')
  if (!Number.isInteger(days) || days < 1 || days > 3660) throw Error('Use 1 to 3660 days')
  const epoch = midnight(startDate)
  if (typeof startDate !== 'string' || epoch + days * day > Date.UTC(10000, 0, 1))
    throw Error('Choose a start date that fits the run')
  const routes = new Map(
    ['server-only', 'client+server', 'hybrid'].map((mode) => [mode, visitRoutes({ mode, seed })])
  )
  if (route !== undefined && !routes.has(route)) throw Error('Choose server-only, client+server or hybrid')
  const actors = {}
  const available = new Set()
  const notices = []
  const events = []
  const busy = new Map()

  function add(step, actor, date, visitId, required, dependsOn = []) {
    const { device, action, time, params = {}, captures = [] } = step
    const at = new Date(epoch + (date - 1) * day).toISOString().slice(0, 10) + 'T' + time + ':00.000Z'
    const slot = actor + '/' + at
    const prior = busy.get(slot)
    if (prior) {
      if (required) throw Error(actor + ' has a conflict at ' + at + ' between ' + prior + ' and ' + visitId)
      notices.push(actor + ' skipped ' + action + ' at ' + at + ' for ' + prior)
      return
    }
    if (date > days) throw Error(visitId + ' requires day ' + date)
    busy.set(slot, visitId)
    const paths = capabilities.actions[action].routes
    const persona = personas[actors[actor].persona]
    const mode = step.route ?? (paths?.length === 1 ? paths[0] : (route ?? persona.route))
    const visit = {
      visitId,
      actor,
      device,
      session: actor + ':' + device,
      ...(persona.whenStateAction && { whenStateAction: persona.whenStateAction }),
      day: date,
      at,
      action,
      params,
      required,
      dependsOn,
      captures
    }
    if (step.capture) {
      visit.capture = step.capture
      visit.screen = capabilities.actions[action].points[step.capture.point]
    }
    const target = routes.get(mode)(visit)
    const resources = target.mode === 'client+server' ? [device] : []
    events.push({ ...visit, ...target, resources })
  }

  for (const [index, entry] of selected.scenarios.entries()) {
    const { actors: cast, events: required } = scenarios[entry.scenario]
    const bind = (key) => entry.bind?.[key] ?? key
    const participants = Object.keys(cast).map(bind)
    for (const actor of participants) available.add(actor)
    if (user !== 'all' && !participants.includes(user)) {
      notices.push(
        'Skipped ' + entry.scenario + ' for ' + participants.join(', ') + ' when focusing on ' + user
      )
      continue
    }
    for (const [alias, actor] of Object.entries(cast)) actors[bind(alias)] ??= actor
    const key = (id) => [entry.scenario, index + 1, id].join('/')
    for (const step of required)
      add(step, bind(step.actor), entry.day + step.day - 1, key(step.id), true, step.dependsOn?.map(key))
  }
  if (!Object.keys(actors).length)
    throw Error('Unknown participant ' + user + '. Choose ' + [...available].join(', '))

  const routines = []
  for (const [actor, { persona }] of Object.entries(actors)) {
    if (user !== 'all' && actor !== user) {
      notices.push('Kept required steps for ' + actor + ' alongside ' + user)
      continue
    }
    const scores = model === 'intent' && habitScores(personas[persona])
    for (const [index, habit] of personas[persona].habits.entries())
      routines.push({ actor, index, habit, scores })
  }
  for (const { start, turn } of rounds({ seed, days, startDate, turnDays: 1 })) {
    const weekend = [0, 6].includes(new Date(start).getUTCDay())
    for (const { actor, index, habit, scores } of routines) {
      const key = ['habit', actor, index, turn].join('/')
      const chance = weekend ? (habit.weekendChance ?? habit.chance) : habit.chance
      const weights = { [index]: chance }
      bias(weights, scores)
      if (randomStream(seed, key)() < weights[index] / (weights[index] + 1 - chance))
        add(habit, actor, turn, key, false)
    }
  }
  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  const observations = Object.fromEntries(
    Object.entries(capabilities.actions).map(([key, action]) => [key, action.observations ?? {}])
  )
  return structuredClone({
    project,
    name: selected.title,
    seed,
    startDate,
    days,
    model,
    actors,
    events,
    notices,
    observations,
    ...(events.some(event => event.capture) && { destinations: capabilities.destinations })
  })
}
