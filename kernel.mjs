export const second = 1000
export const day = 86400 * second

export function randomStream(seed, key = '') {
  let x = seed
  for (const letter of key) x = Math.imul(x ^ letter.codePointAt(0), 16777619)
  x ||= 0x1d51b37
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 4294967296
  }
}

export function weighted(random, choices) {
  const entries = Object.entries(choices)
  let roll = random() * entries.reduce((sum, [, value]) => sum + value, 0)
  for (const [name, value] of entries) {
    roll -= value
    if (roll < 0) return name
  }
  throw new Error('No positive choice weight')
}

export function midnight(date) {
  const time = Date.parse(date)
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== date
  )
    throw new Error('Invalid date ' + date)
  return time
}

export function* rounds({ seed, startDate, days, turnDays, choose }) {
  for (const [key, n, max] of [
    ['seed', seed, 4294967295],
    ['days', days, 3660],
    ['turnDays', turnDays, 31]
  ]) {
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(key + ' must be 1 to ' + max)
  }
  const epoch = midnight(startDate)
  for (let offset = 0; offset < days; offset += turnDays) {
    const turn = 1 + offset / turnDays
    const start = epoch + offset * day
    const length = Math.min(turnDays, days - offset)
    function actor(player) {
      const random = randomStream(seed, player + '/' + turn)
      function decide(phase, weights, recommended = weighted(random, weights)) {
        const choice = choose?.({ turn, player, phase, weights: { ...weights }, recommended }) ?? recommended
        if (typeof choice !== 'string' || !Object.hasOwn(weights, choice))
          throw new Error('Invalid ' + phase + ' for ' + player + ' on turn ' + turn + ': ' + choice)
        return choice
      }
      return { random, decide }
    }
    yield { epoch, turn, start, length, offset, actor }
  }
}

export function overrides(input) {
  if (!Array.isArray(input)) throw new Error('Choices must be a JSON array')
  const pending = new Map()
  for (const { turn, player, ...phases } of input) {
    if (
      !Number.isInteger(turn) ||
      turn < 1 ||
      typeof player !== 'string' ||
      !player ||
      !Object.keys(phases).length
    )
      throw new Error('An override needs a turn, player and at least one choice')
    for (const [phase, choice] of Object.entries(phases)) {
      const key = [turn, player, phase].join('/')
      if (typeof choice !== 'string' || pending.has(key))
        throw new Error('Invalid or duplicate override ' + key)
      pending.set(key, choice)
    }
  }
  function choose({ turn, player, phase }) {
    const key = [turn, player, phase].join('/')
    const override = pending.get(key)
    pending.delete(key)
    return override
  }
  function verify() {
    if (pending.size) throw new Error('Unused choice ' + pending.keys().next().value)
  }
  return { choose, verify }
}
