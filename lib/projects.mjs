const registry = new Map()
const safeKey = (id) => typeof id === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(id) && !(id in Object.prototype)
const mediaActions = [
  'play',
  'resume',
  'browse',
  'download',
  'offline',
  'save',
  'unsave',
  'follow',
  'unfollow',
  'like',
  'unlike',
  'share',
  'chat'
]
export const mediaEvents = [
  'complete',
  'sync',
  'stale',
  'viewing',
  'handoff',
  'publish',
  'withdraw',
  'theme',
  'feature'
]
const protectedEvents = new Set([
  ...mediaEvents,
  'visit',
  'signin',
  'signout',
  'refresh',
  'expire',
  'events',
  'days',
  'active',
  'seconds',
  'visits',
  'refreshes',
  'signins',
  'expired',
  'handoffs',
  'name',
  'devices',
  'id',
  'role',
  'persona'
])

export const projects = Object.create(null)

export function registerProject({
  id,
  name,
  kind = 'routine',
  plan,
  actions,
  available,
  afterAction,
  training,
  primary,
  profile
}) {
  if (!safeKey(id) || registry.has(id)) throw Error('Provide a unique project ID in lowercase')
  if (!['routine', 'media'].includes(kind) || !name || typeof name !== 'string')
    throw Error('A project needs a name and a supported kind')
  if (!plan?.scenario || (plan.project && plan.project !== id))
    throw Error('Provide this project’s starter plan')
  if (
    profile &&
    (!Array.isArray(profile) ||
      profile.length !== 2 ||
      !safeKey(profile[0]) ||
      ['goal', 'id', 'name', 'role', 'devices', 'interests', 'persona'].includes(profile[0]) ||
      typeof profile[1] !== 'string')
  )
    throw Error('Choose a separate profile field and label')
  const media = kind === 'media'
  if (!media && !Object.keys(actions ?? {}).length) throw Error('Provide at least one activity')
  const entries = media ? [] : Object.entries(actions)
  for (const [key, action] of entries) {
    if (
      !safeKey(key) ||
      protectedEvents.has(key) ||
      ![action?.label, action?.text, action?.why].every((v) => typeof v === 'string' && v.trim())
    )
      throw Error('Invalid activity ' + key)
  }
  const highlights = entries.map(([k, v]) => [k, v.label])
  const metric = primary ?? (media ? ['plays', 'Plays'] : highlights[0])
  if (
    !Array.isArray(metric) ||
    metric.length !== 2 ||
    metric.some((v) => typeof v !== 'string') ||
    (!media && !Object.hasOwn(actions, metric[0]))
  )
    throw Error('Choose a primary count and label')
  const ui = {
    id,
    name,
    kind,
    primary: metric,
    profile,
    actions: media ? mediaActions : Object.keys(actions),
    highlights
  }
  const defaults = {
    version: 1,
    title: name,
    startDate: '2027-01-01',
    days: 31,
    turnDays: 1,
    seed: 316,
    accessDays: 7,
    sessionDays: 35,
    scope: 'all',
    model: 'intent',
    choices: [],
    goals: [],
    checkpoints: [],
    ...plan,
    project: id,
    scenario: { editorial: [], catalog: [], initialConfig: {}, ...plan.scenario }
  }
  const words = training ?? Object.fromEntries(entries.map(([key, action]) => [key, action.why]))
  const saved = structuredClone({ ui, plan: defaults, actions, training: words })
  const options = available ?? (() => Object.fromEntries(entries.map(([key]) => [key, 1])))
  if (typeof options !== 'function' || (afterAction && typeof afterAction !== 'function'))
    throw Error('Project rules must be functions')
  registry.set(id, { ...saved, available: options, afterAction })
  projects[id] = name
  return id
}

export function definition(id) {
  const config = registry.get(id)
  if (!config) throw Error('Unknown project. Register its module before opening a plan.')
  return config
}

export function descriptions() {
  return Array.from(registry.values(), ({ ui }) => structuredClone(ui))
}

export function template(id = registry.keys().next().value) {
  return structuredClone(definition(id).plan)
}
