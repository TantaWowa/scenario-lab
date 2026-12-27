import { day } from './kernel.mjs'
import { phone, television } from './policy.mjs'

export const adminKinds = ['publish', 'withdraw', 'theme', 'feature']
export const playKinds = ['play', 'resume', 'offline']

export function totals(events) {
  const count = (kind) => events.filter((e) => e.kind === kind).length
  const plays = events.filter((e) => playKinds.includes(e.kind))
  return {
    visits: count('visit'),
    plays: plays.length,
    seconds: plays.reduce((s, e) => s + e.seconds, 0),
    completions: count('complete'),
    refreshes: count('refresh'),
    expired: count('expire'),
    downloads: count('download'),
    chats: count('chat'),
    shares: count('share'),
    adminChanges: events.filter((e) => adminKinds.includes(e.kind)).length,
    signins: count('signin'),
    signouts: count('signout'),
    syncs: count('sync'),
    handoffs: plays.filter((e) => e.previousDevice && e.previousDevice !== e.device).length
  }
}

function checkSession(e, client, time, auth, check) {
  const lifetime = auth.sessionDays * day
  const access = auth.accessDays * day
  if (e.kind === 'expire') {
    check('Sessions', client.until && client.until <= time)
    client.until = 0
  } else if (e.kind === 'signin') {
    check('Sessions', !client.until && e.version === 1)
    client.version = 1
    client.until = time + lifetime
    client.access = Math.min(time + access, client.until)
  } else if (e.kind === 'refresh') {
    check('Sessions', client.access <= time && client.until > time && e.version === client.version + 1)
    client.version = e.version
    client.access = Math.min(time + access, client.until)
  } else if (e.kind === 'signout') {
    check('Sessions', time < client.access && time < client.until)
    client.until = 0
    client.downloads.clear()
  } else if (!['visit', 'offline', 'complete'].includes(e.kind)) {
    check('Sessions', time < client.access && time < client.until)
  }
}

function checkWatch(e, state, client, title, time, check) {
  const offline = e.kind === 'offline'
  const prior = offline ? client.lastKnown[e.content] : state.positions[e.content]
  check('Playback', e.from >= 0 && e.from < e.to && e.to <= title.duration && e.seconds === e.to - e.from)
  check('Playback', time - state.visit.at === e.seconds * 1000)
  if (e.kind === 'resume')
    check('Resume points', prior?.to === e.from && prior?.to > 0 && e.previousDevice === prior?.device)
  if (e.kind === 'play') check('Playback', !e.from)
  const position = { to: e.to, at: time, device: e.device }
  if (offline) {
    check('Offline sync', client.downloads.has(e.content))
    check('Resume points', e.from === (prior?.to < title.duration ? prior.to : 0))
    client.pending.push({ content: e.content, ...position })
    if (e.to === title.duration) client.downloads.delete(e.content)
  } else {
    state.positions[e.content] = position
  }
  client.lastKnown[e.content] = position
  if (e.to === title.duration) state.terminal = { title: e.content, time }
}

function checkSync(e, state, client, check) {
  const row = client.pending.shift()
  const latest = state.positions[e.content]
  check(
    'Offline sync',
    row && row.content === e.content && row.to === e.to && row.at === Date.parse(e.occurredAt)
  )
  check('Offline sync', e.accepted === (!latest || latest.at < row?.at))
  if (row && e.accepted) state.positions[e.content] = { at: row.at, to: row.to, device: e.device }
  client.lastKnown[e.content] = state.positions[e.content]
}

function checkMembership(e, title, state, check) {
  const list = {
    save: 'saved',
    unsave: 'saved',
    like: 'liked',
    unlike: 'liked',
    follow: 'followed',
    unfollow: 'followed'
  }[e.kind]
  if (!list) return
  const id = list === 'followed' ? title.series : title.id
  const removing = e.kind.startsWith('un')
  check('Library', state[list].has(id) === removing)
  if (removing) state[list].delete(id)
  else state[list].add(id)
}

function checkFeature(e, client, config, check) {
  if (e.kind === 'chat') check('Feature gates', config.chat && !television(e.device))
  if (e.kind === 'share') check('Feature gates', config.sharing && !television(e.device))
  if (e.kind === 'download') {
    check('Feature gates', config.downloads && phone(e.device))
    check('Offline sync', !client.downloads.has(e.content))
    client.downloads.add(e.content)
  }
}

const sessionKinds = ['signin', 'refresh', 'expire', 'signout', 'sync']

function checkViewer(e, state, client, title, time, config, auth, check) {
  checkSession(e, client, time, auth, check)
  checkFeature(e, client, config, check)
  if (e.kind === 'visit') {
    check(
      'Decisions',
      !state.visit ||
        (state.visit.done &&
          (state.visit.turn !== e.turn || (e.scripted && state.visit.scripted && state.visit.day < e.day)))
    )
    check('Decisions', e.options?.includes(e.choice))
    check('Playback', !state.terminal)
    state.visit = {
      at: time,
      device: e.device,
      choice: e.choice,
      turn: e.turn,
      scripted: e.scripted,
      day: e.day
    }
    if (e.network === 'online') client.lastKnown = { ...state.positions }
  } else if (e.kind === 'complete') {
    check('Playback', state.terminal?.title === e.content && state.terminal.time === time)
    state.terminal = undefined
  } else if (e.kind === 'sync') {
    checkSync(e, state, client, check)
  } else if (!sessionKinds.includes(e.kind)) {
    const visit = state.visit
    check('Decisions', !!visit && !visit.done && visit.device === e.device && visit.choice === e.kind)
    check('Catalogue', title?.available)
    if (!visit || !title) return
    visit.done = true
    if (playKinds.includes(e.kind)) checkWatch(e, state, client, title, time, check)
    checkMembership(e, title, state, check)
  }
}

export function audit({ meta, players, catalog, events, totals: recorded }) {
  const stats = {}
  let row = 0
  function check(name, condition) {
    const test = (stats[name] ??= { name, passed: true, count: 0 })
    test.count++
    if (!condition && test.passed) {
      test.passed = false
      test.detail = 'First failure at event ' + row
    }
  }
  const people = new Map(players.map((p) => [p.id, p]))
  const library = new Map(catalog.map((t) => [t.id, { ...t }]))
  const config = { ...meta.initialConfig }
  const viewers = {}
  const epoch = Date.parse(meta.startDate)
  let previous = epoch
  for (const e of events) {
    row++
    const time = Date.parse(e.at)
    const delta = Math.floor((time - epoch) / day)
    check(
      'Timeline',
      time >= previous &&
        e.day === delta + 1 &&
        e.day <= meta.days &&
        e.turn === 1 + Math.floor(delta / meta.turnDays)
    )
    previous = time
    const person = people.get(e.player)
    const admin = adminKinds.includes(e.kind)
    check('Devices', person?.devices.includes(e.device) && (person.role === 'admin') === admin)
    const title = library.get(e.content)
    if (admin) {
      if (e.kind === 'theme' || e.kind === 'feature') {
        check('Feature gates', typeof config[e.key] === typeof e.value && config[e.key] !== e.value)
        config[e.key] = e.value
      } else {
        check('Catalogue', title && title.available === (e.kind === 'withdraw'))
        if (title) title.available = e.kind === 'publish'
      }
      continue
    }
    const state = (viewers[e.player] ??= {
      clients: {},
      positions: {},
      saved: new Set(),
      liked: new Set(),
      followed: new Set()
    })
    const client = (state.clients[e.device] ??= { pending: [], downloads: new Set(), lastKnown: {} })
    checkViewer(e, state, client, title, time, config, meta.auth, check)
  }
  for (const state of Object.values(viewers)) {
    check('Decisions', state.visit?.done)
    check('Playback', !state.terminal)
  }
  for (const [key, count] of Object.entries(totals(events))) check('Event totals', recorded?.[key] === count)
  return Object.values(stats).map(({ name, passed, count, detail }) => ({
    name,
    passed,
    detail: detail ?? count + ' assertions passed'
  }))
}
