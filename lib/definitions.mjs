import { day, midnight } from '../kernel.mjs'

const routes = ['server-only', 'client+server']
const numeric = ['integer', 'number']

function check(valid, path, message) {
  if (!valid) throw Error(path + ' ' + message)
}

function record(value, path, fields) {
  check(value && Object.getPrototypeOf(value) === Object.prototype, path, 'must be a JSON object')
  for (const key of Reflect.ownKeys(value)) {
    const field = path + '.' + String(key)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    check(
      typeof key === 'string' && descriptor.enumerable && descriptor.value !== undefined,
      field,
      'must be JSON data'
    )
    id(key, field)
    if (fields && !fields.includes(key))
      throw Error(field + ' is unsupported' + (fields.length ? '. Choose from ' + fields.join(', ') : ''))
  }
  return value
}

function entries(value, path) {
  const rows = Object.entries(record(value, path))
  check(rows.length, path, 'needs at least one entry')
  return rows
}

function list(value, path, allowEmpty = false) {
  check(
    Array.isArray(value) && (allowEmpty || value.length),
    path,
    'needs a list' + (allowEmpty ? '' : ' with at least one entry')
  )
  check(
    Object.getPrototypeOf(value) === Array.prototype && Reflect.ownKeys(value).length === value.length + 1,
    path,
    'must contain only JSON array data'
  )
  for (let i = 0; i < value.length; i++)
    check(
      Object.getOwnPropertyDescriptor(value, i)?.value !== undefined,
      path + '[' + i + ']',
      'must be JSON data'
    )
  return value
}

function text(value, path) {
  check(typeof value === 'string' && value.trim(), path, 'needs a nonempty string')
}

function id(value, path) {
  check(
    typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value) && !(value in Object.prototype),
    path,
    'needs a valid ID'
  )
}

function range(value, path, min, max, integer = true) {
  check(
    (integer ? Number.isInteger(value) : Number.isFinite(value)) && value >= min && value <= max,
    path,
    'must be ' + (integer ? 'an integer ' : '') + 'from ' + min + ' to ' + max
  )
}

function choice(value, path, options) {
  check(options.length, path, 'has no available choices')
  check(options.includes(value), path, 'must be one of ' + options.join(', '))
}

function names(value, path, options, allowEmpty = false) {
  list(value, path, allowEmpty)
  for (const name of value) {
    text(name, path)
    if (options) choice(name, path, options)
  }
  check(new Set(value).size === value.length, path, 'contains duplicates')
}

export function scalar(value, rule, path) {
  const { type, min, max, choices } = rule
  if (type === 'string') text(value, path)
  else if (type === 'boolean') check(typeof value === 'boolean', path, 'must be a boolean')
  else {
    check(
      type === 'integer' ? Number.isSafeInteger(value) : Number.isFinite(value),
      path,
      'must be a finite ' + type
    )
    if (min !== undefined) check(value >= min, path, 'must be at least ' + min)
    if (max !== undefined) check(value <= max, path, 'must be at most ' + max)
  }
  if (choices) choice(value, path, choices)
}

function rules(map, path, extra) {
  const fields = ['type', 'min', 'max', 'choices', extra]
  for (const [key, rule] of Object.entries(record(map, path))) {
    const field = path + '.' + key
    record(rule, field, fields)
    choice(rule.type, field + '.type', ['string', 'boolean', ...numeric])
    if ('unit' in rule) {
      check(numeric.includes(rule.type), field + '.unit', 'requires a numeric observation')
      text(rule.unit, field + '.unit')
    }
    if ('required' in rule)
      check(typeof rule.required === 'boolean', field + '.required', 'must be a boolean')
    if ('tolerance' in rule) {
      check(numeric.includes(rule.type), field + '.tolerance', 'requires numeric state')
      scalar(rule.tolerance, { type: 'number', min: 0 }, field + '.tolerance')
    }
    for (const limit of ['min', 'max']) {
      if (!(limit in rule)) continue
      check(numeric.includes(rule.type), field + '.' + limit, 'requires a numeric field')
      scalar(rule[limit], { type: rule.type }, field + '.' + limit)
    }
    check(!(rule.min > rule.max), field, 'needs min no greater than max')
    if ('choices' in rule) {
      const { choices, ...base } = rule
      for (const value of list(choices, field + '.choices')) scalar(value, base, field + '.choices')
    }
  }
}

export function validateCapabilities(caps) {
  record(caps, 'capabilities', ['project', 'roles', 'devices', 'actions', 'destinations', 'sessionStates', 'sessionActions'])
  id(caps.project, 'capabilities.project')
  names(caps.roles, 'capabilities.roles')
  names(caps.devices, 'capabilities.devices')
  for (const key of ['sessionStates', 'sessionActions']) {
    if (!(key in caps)) continue
    for (const [name, label] of entries(caps[key], 'capabilities.' + key)) text(label, key + '.' + name)
  }
  const { destinations = {} } = caps
  for (const [screen, destination] of Object.entries(record(destinations, 'capabilities.destinations'))) {
    const path = 'capabilities.destinations.' + screen
    record(destination, path, ['devices', 'params', 'state'])
    if ('devices' in destination) names(destination.devices, path + '.devices', caps.devices)
    if ('state' in destination) rules(destination.state, path + '.state', 'tolerance')
    if ('params' in destination) {
      names(destination.params, path + '.params')
      for (const key of destination.params) {
        id(key, path + '.params')
        check(!Object.hasOwn(destination.state ?? {}, key), path, 'repeats ' + key + ' in state')
      }
    }
  }
  for (const [key, action] of entries(caps.actions, 'capabilities.actions')) {
    const path = 'capabilities.actions.' + key
    record(action, path, ['roles', 'devices', 'routes', 'parameters', 'observations', 'captures', 'points'])
    if ('roles' in action) names(action.roles, path + '.roles', caps.roles)
    if ('devices' in action) names(action.devices, path + '.devices', caps.devices)
    if ('routes' in action) names(action.routes, path + '.routes', routes)
    if ('captures' in action) names(action.captures, path + '.captures')
    if ('parameters' in action) rules(action.parameters, path + '.parameters', 'required')
    if ('observations' in action) rules(action.observations, path + '.observations', 'unit')
    if ('points' in action) {
      for (const [point, screen] of entries(action.points, path + '.points')) {
        const field = path + '.points.' + point
        choice(screen, field, Object.keys(destinations))
        for (const key of destinations[screen].params ?? [])
          check(Object.hasOwn(action.parameters ?? {}, key), field, 'needs a parameter ' + key)
      }
    }
  }
}

function expectation(wanted, rule, path) {
  if (wanted === null || typeof wanted !== 'object') return scalar(wanted, rule, path)
  record(wanted, path, ['not', 'equals', 'tolerance'])
  if ('not' in wanted) {
    check(Object.keys(wanted).length === 1, path, 'needs only one comparison')
    return scalar(wanted.not, rule, path + '.not')
  }
  check(numeric.includes(rule.type), path + '.tolerance', 'requires a number')
  scalar(wanted.equals, rule, path + '.equals')
  check(
    Number.isFinite(wanted.tolerance) && wanted.tolerance >= 0,
    path + '.tolerance',
    'must be zero or more'
  )
}

const visitFields = ['time', 'device', 'route', 'action', 'params']

export function locationValue(value, rule, path) {
  scalar(value, rule, path)
  if (typeof value === 'string')
    check(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value), path, 'requires a public alias')
}

export function captureScreen(row, path, caps) {
  const { point, timing } = record(row.capture, path + '.capture', ['point', 'timing'])
  const action = caps.actions[row.action]
  choice(point, path + '.capture.point', Object.keys(action.points ?? {}))
  choice(timing, path + '.capture.timing', ['disabled', 'immediate', 'deferred'])
  const screen = action.points[point]
  const { devices = caps.devices, params = [], state = {} } = caps.destinations[screen]
  choice(row.device, path + '.device', devices)
  for (const key of params)
    locationValue(row.params?.[key], action.parameters[key], path + '.params.' + key)
  for (const [key, rule] of Object.entries(state))
    if (Object.hasOwn(row.params ?? {}, key)) locationValue(row.params[key], rule, path + '.params.' + key)
  return screen
}

function visit(row, path, persona, caps) {
  check(
    typeof row.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.time),
    path + '.time',
    'must use HH:mm UTC'
  )
  choice(row.action, path + '.action', Object.keys(caps.actions))
  const action = caps.actions[row.action]
  choice(row.device, path + '.device', persona.devices)
  if (action.devices) choice(row.device, path + '.device', action.devices)
  const options = action.routes ?? routes
  const route = 'route' in row ? row.route : persona.route
  choice(route, path + '.route', options.length === 2 ? [...options, 'hybrid'] : options)
  const { parameters = {} } = action
  const { params = {} } = row
  record(params, path + '.params', Object.keys(parameters))
  for (const [key, rule] of Object.entries(parameters)) {
    const field = path + '.params.' + key
    if (Object.hasOwn(params, key)) scalar(params[key], rule, field)
    else check(!rule.required, field, 'is required for ' + row.action)
  }
  if ('captures' in row) names(row.captures, path + '.captures', action.captures ?? [], true)
  if ('capture' in row) captureScreen(row, path, caps)
}

export function validateStateAction(rule, caps, path = 'whenStateAction') {
  record(rule, path, ['states', 'action'])
  names(rule.states, path + '.states', Object.keys(caps.sessionStates ?? {}))
  choice(rule.action, path + '.action', Object.keys(caps.sessionActions ?? {}))
}

function validatePersona(persona, path, caps) {
  record(persona, path, ['goal', 'interests', 'devices', 'route', 'habits', 'whenStateAction'])
  text(persona.goal, path + '.goal')
  if ('whenStateAction' in persona) validateStateAction(persona.whenStateAction, caps, path + '.whenStateAction')
  names(persona.interests, path + '.interests', undefined, true)
  names(persona.devices, path + '.devices', caps.devices)
  choice(persona.route, path + '.route', [...routes, 'hybrid'])
  for (const [i, habit] of list(persona.habits, path + '.habits', true).entries()) {
    const field = path + '.habits[' + i + ']'
    record(habit, field, [...visitFields, 'chance', 'weekendChance'])
    visit(habit, field, persona, caps)
    range(habit.chance, field + '.chance', 0, 1, false)
    if ('weekendChance' in habit) range(habit.weekendChance, field + '.weekendChance', 0, 1, false)
  }
}

function validateScenario(scenario, path, personas, caps) {
  record(scenario, path, ['title', 'actors', 'events'])
  text(scenario.title, path + '.title')
  for (const [key, actor] of entries(scenario.actors, path + '.actors')) {
    const field = path + '.actors.' + key
    record(actor, field, ['persona', 'role', 'name'])
    if ('name' in actor) text(actor.name, field + '.name')
    choice(actor.persona, field + '.persona', Object.keys(personas))
    choice(actor.role, field + '.role', caps.roles)
    for (const habit of personas[actor.persona].habits)
      choice(actor.role, field + '.role for ' + habit.action, caps.actions[habit.action].roles ?? caps.roles)
  }
  const seen = new Map()
  for (const [i, event] of list(scenario.events, path + '.events').entries()) {
    const field = path + '.events[' + i + ']'
    record(event, field, [...visitFields, 'id', 'day', 'actor', 'dependsOn', 'expect', 'captures', 'capture'])
    id(event.id, field + '.id')
    check(!seen.has(event.id), field + '.id', 'duplicates ' + event.id)
    range(event.day, field + '.day', 1, 3660)
    choice(event.actor, field + '.actor', Object.keys(scenario.actors))
    const actor = scenario.actors[event.actor]
    visit(event, field, personas[actor.persona], caps)
    choice(
      actor.role,
      field + '.actor ' + event.actor + ' role',
      caps.actions[event.action].roles ?? caps.roles
    )
    if ('dependsOn' in event) {
      names(event.dependsOn, field + '.dependsOn', [...seen.keys()], true)
      for (const key of event.dependsOn) {
        const prior = seen.get(key)
        check(
          prior.day < event.day || (prior.day === event.day && prior.time < event.time),
          field + '.dependsOn',
          'requires an earlier time for ' + key
        )
      }
    }
    seen.set(event.id, event)
  }
}

function validateCampaign(campaign, path, scenarios) {
  record(campaign, path, ['title', 'startDate', 'days', 'seed', 'scenarios'])
  text(campaign.title, path + '.title')
  range(campaign.days, path + '.days', 1, 3660)
  range(campaign.seed, path + '.seed', 1, 4294967295)
  text(campaign.startDate, path + '.startDate')
  try {
    if (midnight(campaign.startDate) + (campaign.days - 1) * day >= Date.UTC(10000, 0, 1)) throw Error()
  } catch {
    throw Error(path + '.startDate needs a valid YYYY-MM-DD date that fits the campaign')
  }
  const identities = new Map()
  for (const [i, entry] of list(campaign.scenarios, path + '.scenarios').entries()) {
    const field = path + '.scenarios[' + i + ']'
    record(entry, field, ['scenario', 'day', 'bind'])
    choice(entry.scenario, field + '.scenario', Object.keys(scenarios))
    range(entry.day, field + '.day', 1, campaign.days)
    const { actors, events } = scenarios[entry.scenario]
    check(
      events.every((event) => event.day + entry.day - 1 <= campaign.days),
      field + '.day',
      'places events past campaign day ' + campaign.days
    )
    const { bind = {} } = entry
    record(bind, field + '.bind', Object.keys(actors))
    const local = new Set()
    for (const [alias, actor] of Object.entries(actors)) {
      const key = Object.hasOwn(bind, alias) ? bind[alias] : alias
      id(key, field + '.bind.' + alias)
      check(!local.has(key), field + '.bind', 'identifies multiple actors as ' + key)
      const other = identities.get(key)
      check(
        !other || (other.persona === actor.persona && other.role === actor.role),
        field + '.bind',
        'gives ' + key + ' a conflicting persona or role'
      )
      local.add(key)
      identities.set(key, actor)
    }
  }
}

export function validateDefinitions(input, capabilities) {
  validateCapabilities(capabilities)
  record(input, 'definitions', ['version', 'project', 'personas', 'scenarios', 'campaigns'])
  check(input.version === 1, 'version', 'must be 1')
  choice(input.project, 'project', [capabilities.project])
  for (const [key, persona] of entries(input.personas, 'personas'))
    validatePersona(persona, 'personas.' + key, capabilities)
  for (const [key, scenario] of entries(input.scenarios, 'scenarios'))
    validateScenario(scenario, 'scenarios.' + key, input.personas, capabilities)
  for (const [key, campaign] of Object.entries(record(input.campaigns, 'campaigns')))
    validateCampaign(campaign, 'campaigns.' + key, input.scenarios)
  return input
}

export function parseDefinitions(text, capabilities) {
  check(typeof text === 'string', 'definitions', 'must be JSON text')
  return validateDefinitions(JSON.parse(text), capabilities)
}

export { check, choice, expectation, id, list, names, record, text }
