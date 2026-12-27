import { rounds, day, second } from '../kernel.mjs'
import { visitTime, chooseDevice } from '../policy.mjs'
import { session } from './session.mjs'
import { intents, bias } from './intent.mjs'

export function simulateRoutine({
  scenario,
  scheduled,
  choose,
  seed,
  startDate,
  days,
  turnDays,
  model,
  config,
  accessDays,
  sessionDays
}) {
  const { players, catalog, initialConfig, routines } = scenario
  const auth = { accessDays, sessionDays }
  const meta = { version: 1, mode: 'simulation', model, seed, startDate, days, turnDays, initialConfig, auth }
  const scores = model === 'intent' ? intents({ players }, config.training) : null
  const accounts = new Map(players.map((p) => [p.id, { state: {}, devices: new Map() }]))
  const events = []
  for (const { turn, epoch, start, length, actor } of rounds({ seed, startDate, days, turnDays, choose })) {
    for (const p of players) {
      const r = routines[p.persona]
      const { state, devices } = accounts.get(p.id)
      for (const forced of scheduled.get(turn + '/' + p.id) ?? [null]) {
        const { decide, random } = actor(forced?.key ?? p.id)
        const time = visitTime(r, start, length, random, decide, forced)
        if (time == null) continue
        const today = Math.floor((time - epoch) / day) + 1
        const device = chooseDevice(p, r, decide)
        if (!devices.has(device)) devices.set(device, {})
        const local = devices.get(device)
        const weights = { ...config.available({ ...state }, today, structuredClone(p)) }
        if (!Object.keys(weights).length || Object.keys(weights).some((k) => !Object.hasOwn(config.actions, k)))
          throw Error('Return at least one available project activity')
        if (weights[r.focus]) weights[r.focus] += 8
        bias(weights, scores?.get(p.id))
        const kind = decide('action', weights)
        const { text: summary, why: reason } = config.actions[kind]
        const emit = (at, kind, summary, reason, data = {}) =>
          events.push({
            day: today,
            turn,
            at: new Date(at).toISOString(),
            player: p.id,
            device,
            kind,
            summary,
            reason,
            ...data
          })
        emit(time, 'visit', 'Opened ' + config.ui.name, reason, {
          choice: kind,
          options: Object.keys(weights),
          scripted: !!forced
        })
        session(local, time, auth, emit)
        emit(time + second * 60, kind, summary, reason)
        config.afterAction?.(state, kind, today)
        state[kind] = today
        if (decide('sessionEnd', { signout: 0.02, keep: 0.98 }) === 'signout') {
          emit(time + second * 60, 'signout', 'Signed out', 'Leave this device')
          local.until = 0
        }
      }
    }
  }
  events.sort((a, b) => a.at.localeCompare(b.at))
  const count = (kind) => events.filter((e) => e.kind === kind).length
  const actions = Object.keys(config.actions)
  const totals = {
    visits: count('visit'),
    refreshes: count('refresh'),
    expired: count('expire'),
    signins: count('signin'),
    ...Object.fromEntries(actions.map((key) => [key, count(key)]))
  }
  const checks = [
    {
      name: 'Visit outcomes',
      passed: actions.reduce((sum, k) => sum + totals[k], 0) === totals.visits,
      detail: 'Exactly one primary action per visit'
    },
    {
      name: 'Calendar',
      passed: events.every((e) => e.day >= 1 && e.day <= days),
      detail: 'Every action falls inside the run'
    }
  ]
  return { meta, players, catalog, events, totals, checks }
}
