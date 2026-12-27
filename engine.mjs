import { session } from './lib/session.mjs'
export { session }
import { day, second, rounds } from './kernel.mjs'
import { prepare } from './scenario.mjs'
import { visitTime, chooseDevice, choosePlan, viewingBudget } from './policy.mjs'
import { intents } from './lib/intent.mjs'
import { audit, totals } from './audit.mjs'

function administer({ player, kind, key, value, reason, content }, at, world) {
  const change = { player, device: 'Web', kind, reason }
  const title = (kind === 'publish' || kind === 'withdraw') && world.library.find((t) => t.id === content)
  if (title) {
    value = kind === 'publish'
    title.available = value
    if (value) title.published = at
    change.content = content
    change.summary = (value ? 'Published ' : 'Withdrew ') + title.title
  } else {
    world.config[key] = value
    change.key = key
    change.value = value
    change.summary =
      kind === 'feature' ? (value ? 'Enabled ' : 'Disabled ') + key : 'Changed ' + key + ' to ' + value
  }
  world.emit(at, change)
}

function reconcile(positions, pending) {
  const merged = { ...positions }
  for (const row of pending) {
    if ((merged[row.content]?.at ?? -Infinity) < row.at)
      merged[row.content] = { at: row.at, to: row.to, device: row.device }
  }
  return merged
}

function updateLibrary(account, kind, title) {
  const verbs = {
    save: ['saved', 'add', 'Saved '],
    unsave: ['saved', 'delete', 'Removed from Watch Later · '],
    like: ['liked', 'add', 'Liked '],
    unlike: ['liked', 'delete', 'Removed like · '],
    follow: ['followed', 'add', 'Followed '],
    unfollow: ['followed', 'delete', 'Unfollowed ']
  }
  const [list, action, verb] = verbs[kind]
  const id = list === 'followed' ? title.series : title.id
  account[list][action](id)
  return verb + (list === 'followed' ? title.series : title.title)
}

function visit({ viewer, at, decide, random, routine, forced }, world) {
  const { auth } = world
  const account = world.accounts[viewer.id]
  const device = chooseDevice(viewer, routine, decide)
  const local = (account.clients[device] ??= {
    downloads: new Set(),
    pending: [],
    lastKnown: {},
    expires: -Infinity,
    until: 0
  })
  const onlinePositions = reconcile(account.positions, local.pending)
  const { kind, title, reason, options, probabilities } = choosePlan({
    scores: world.scores?.get(viewer.id),
    viewer,
    device,
    library: world.library,
    account: { ...account, positions: onlinePositions },
    local,
    config: world.config,
    routine,
    decide,
    now: at
  })
  const content = title.id
  const offline = kind === 'offline'
  const emit = (time, action, summary, why, data = {}) =>
    world.emit(time, {
      player: viewer.id,
      device,
      kind: action,
      summary,
      reason: why,
      ...data
    })
  emit(at, 'visit', offline ? 'Opened Downloads' : 'Opened ' + world.app, reason, {
    choice: kind,
    ...(forced ? { scripted: true } : {}),
    options,
    ...(probabilities ? { probabilities } : {}),
    network: offline ? 'offline' : 'online'
  })
  if (!offline) {
    session(local, at, auth, emit)
    for (const row of local.pending) {
      const accepted = (account.positions[row.content]?.at ?? -Infinity) < row.at
      emit(
        at,
        'sync',
        accepted ? 'Synced offline progress' : 'Kept newer progress',
        accepted ? 'This device is back online' : 'A different device reported a later position',
        {
          content: row.content,
          to: row.to,
          accepted,
          occurredAt: new Date(row.at).toISOString()
        }
      )
      if (accepted) account.positions[row.content] = { at: row.at, to: row.to, device }
    }
    local.pending = []
    local.lastKnown = { ...account.positions }
  }
  const budget = forced?.seconds ?? viewingBudget(routine, random)
  const watch = ['play', 'resume', 'offline'].includes(kind)
  const previous = local.lastKnown[content]
  const from = (kind === 'resume' || offline) && previous?.to < title.duration ? previous.to : 0
  const to = Math.min(title.duration, from + budget)
  if (forced?.seconds && (!watch || budget + from > title.duration))
    throw Error('Scripted viewing length is invalid for ' + viewer.id + ' on ' + title.id)
  const finish = at + (watch ? to - from : 30 + Math.floor(random() * 100)) * second
  if (!offline) session(local, finish, auth, emit)
  if (watch) {
    const playback = { content, from, to, seconds: to - from }
    if (kind === 'resume' && previous?.device) playback.previousDevice = previous.device
    const label = offline ? 'Watched offline · ' : kind === 'play' ? 'Played ' : 'Resumed '
    emit(finish, kind, label + title.title, reason, playback)
    local.lastKnown[content] = { to, at: finish, device }
    if (offline) local.pending.push({ content, to, at: finish, device })
    else account.positions[content] = { to, at: finish, device }
    if (to === title.duration) {
      emit(finish, 'complete', 'Finished ' + title.title, 'Reached the end', { content })
      if (offline) local.downloads.delete(content)
    }
  } else {
    if (kind === 'download') local.downloads.add(content)
    const verbs = { browse: 'Browsed ', download: 'Downloaded ', chat: 'Asked about ', share: 'Shared ' }
    const summary = verbs[kind] ? verbs[kind] + title.title : updateLibrary(account, kind, title)
    emit(finish, kind, summary, reason, { content })
  }
  if (!offline && decide('sessionEnd', { signout: 0.021, keep: 0.979 }) === 'signout') {
    emit(finish, 'signout', 'Signed out', 'End access on this device')
    local.until = 0
    local.downloads.clear()
  }
}

export function* turns({
  seed = 316,
  startDate = '2027-01-01',
  days = 120,
  turnDays = 1,
  accessDays = 7,
  sessionDays = 35,
  choose,
  model = 'weighted',
  scenario,
  app = 'the app',
  training,
  scheduled = new Map()
} = {}) {
  if (
    !Number.isInteger(accessDays) ||
    !Number.isInteger(sessionDays) ||
    accessDays < 1 ||
    accessDays > sessionDays ||
    sessionDays > 36500
  )
    throw new Error('Access days and session days must satisfy 1 <= access <= session <= 36500')
  const { players, catalog, initialConfig, routines, editorial } = prepare(scenario, startDate)
  const auth = { accessDays, sessionDays }
  const meta = { version: 1, mode: 'simulation', model, seed, startDate, days, turnDays, auth, initialConfig }
  const viewers = players.filter((p) => p.role === 'viewer')
  const accounts = Object.fromEntries(
    viewers.map((p) => [
      p.id,
      {
        positions: {},
        saved: new Set(),
        liked: new Set(),
        followed: new Set(),
        clients: {}
      }
    ])
  )
  const scores = model === 'intent' ? intents({ players }, training) : null
  const world = { app, scores, accounts, auth, library: structuredClone(catalog), config: { ...initialConfig } }
  const events = []
  for (const { epoch, turn, start, length, offset, actor } of rounds({
    seed,
    startDate,
    days,
    turnDays,
    choose
  })) {
    const rows = []
    world.emit = (time, row) =>
      rows.push({ day: Math.floor((time - epoch) / day) + 1, turn, at: new Date(time).toISOString(), ...row })
    const visits = []
    for (const viewer of viewers) {
      const routine = routines[viewer.persona]
      for (const forced of scheduled.get(turn + '/' + viewer.id) ?? [null]) {
        const { random, decide } = actor(forced?.key ?? viewer.id)
        const at = visitTime(routine, start, length, random, decide, forced)
        if (at !== undefined) visits.push({ viewer, at, decide, random, routine, forced })
      }
    }
    for (const entry of editorial) {
      const index = entry.day - 1
      if (index >= offset && index < offset + length)
        visits.push({ entry, at: epoch + index * day + 5 * 3600 * second })
    }
    visits.sort((a, b) => a.at - b.at)
    for (const item of visits) {
      if (item.entry) administer(item.entry, item.at, world)
      else visit(item, world)
    }
    rows.sort((a, b) => a.at.localeCompare(b.at))
    events.push(...rows)
    yield { turn, day: offset + length, events: structuredClone(rows) }
  }
  const ledger = { meta, players, catalog, events, totals: totals(events) }
  return { ...ledger, checks: audit(ledger) }
}

export function simulate(options = {}) {
  const run = turns(options)
  let step = run.next()
  while (!step.done) step = run.next()
  return step.value
}
