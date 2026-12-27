import { day, midnight } from './kernel.mjs'

function validKeys(items, name) {
  const ids = new Set()
  for (const { id } of items) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id) || id in Object.prototype || ids.has(id))
      throw new Error('Invalid or duplicate ' + name + ' ID ' + id)
    ids.add(id)
  }
}

export function validatePlayers(players, routines) {
  validKeys(players, 'player')
  for (const p of players) {
    if (
      ![p.name, p.persona].every((v) => typeof v === 'string' && v) ||
      !Array.isArray(p.interests) ||
      !Array.isArray(p.devices) ||
      !p.devices.length ||
      new Set(p.devices).size !== p.devices.length ||
      p.devices.some((d) => typeof d !== 'string' || !d || d in Object.prototype)
    )
      throw new Error('Invalid profile ' + p.id)
    if (p.role === 'admin' && p.devices.includes('Web')) continue
    const r = routines[p.persona]
    if (
      p.role !== 'viewer' ||
      !r ||
      typeof r.chance !== 'number' ||
      r.chance < 0 ||
      r.chance > 1 ||
      !Number.isInteger(r.hour) ||
      r.hour < 0 ||
      r.hour > 21 ||
      !Number.isInteger(r.budget) ||
      r.budget < 3 ||
      r.budget > 3900 ||
      typeof r.focus !== 'string' ||
      r.focus in Object.prototype ||
      ('weekendChance' in r &&
        !(typeof r.weekendChance === 'number' && r.weekendChance >= 0 && r.weekendChance <= 1))
    )
      throw new Error('Invalid routine for ' + p.id)
  }
}

export function prepare(scenario, startDate) {
  const { players, catalog, initialConfig, routines, editorial } = structuredClone(scenario)
  validatePlayers(players, routines)
  validKeys(catalog, 'content')
  for (const t of catalog) {
    if (
      ![t.series, t.title, t.topic].every((v) => typeof v === 'string' && v) ||
      !Number.isInteger(t.duration) ||
      t.duration <= 0 ||
      typeof t.available !== 'boolean'
    )
      throw new Error('Invalid title ' + t.id)
  }
  for (const [key, value] of Object.entries({
    font: '',
    accent: '',
    chat: true,
    sharing: true,
    downloads: true
  }))
    if (typeof initialConfig[key] !== typeof value) throw new Error('Missing or invalid initialConfig.' + key)
  const admins = new Set(players.filter((p) => p.role === 'admin').map((p) => p.id))
  const active = new Map(catalog.map((t) => [t.id, t.available]))
  if (!catalog.some((t) => t.available)) throw new Error('At least one title must be available')
  for (const item of editorial) {
    if (item.date) {
      if (item.day !== undefined) throw new Error('Use either day or date on each editorial entry')
      item.day = 1 + (midnight(item.date) - midnight(startDate)) / day
    }
    if (!admins.has(item.player) || !Number.isInteger(item.day) || item.day < 1 || !item.reason)
      throw new Error('Invalid admin or date for ' + item.kind)
  }
  const config = { ...initialConfig }
  editorial.sort((a, b) => a.day - b.day)
  for (const { kind, key, content, value } of editorial) {
    if (kind === 'publish' || kind === 'withdraw') {
      const next = kind === 'publish'
      if (!active.has(content) || active.get(content) === next)
        throw new Error('Invalid ' + kind + ' for ' + content)
      active.set(content, next)
      if (![...active.values()].some(Boolean)) throw new Error('Cannot withdraw every title')
    } else {
      const type = { theme: 'string', feature: 'boolean' }[kind]
      if (
        !type ||
        !Object.hasOwn(config, key) ||
        typeof config[key] !== type ||
        typeof value !== type ||
        config[key] === value
      )
        throw new Error('Invalid ' + kind + ' for ' + key)
      config[key] = value
    }
  }
  return { players, catalog, initialConfig, routines, editorial }
}
