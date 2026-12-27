function instant(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  if (!Number.isFinite(time) || !/(Z|[+-]\d\d:\d\d)$/.test(value)) throw Error('Supply a valid instant with a timezone')
  return time
}

export function verifyClock({ at, readings, toleranceMs = 0 }) {
  if (!Number.isSafeInteger(toleranceMs) || toleranceMs < 0) throw Error('Use a nonnegative tolerance in milliseconds')
  const entries = Object.entries(readings ?? {})
  if (!entries.length || Array.isArray(readings)) throw Error('Supply named clock readings')
  let earliest = { name: 'schedule', time: instant(at) }
  let latest = earliest
  for (const [name, value] of entries) {
    const time = instant(value)
    if (time < earliest.time) earliest = { name, time }
    if (time > latest.time) latest = { name, time }
  }
  const maxDriftMs = latest.time - earliest.time
  if (maxDriftMs > toleranceMs)
    throw Error(`Clock drift of ${maxDriftMs} ms between ${earliest.name} and ${latest.name} exceeds ${toleranceMs} ms`)
  return { at, readings: Object.fromEntries(entries), maxDriftMs }
}

function milliseconds(value) {
  const ms = typeof value === 'number' ? Math.round(value * 1000) : NaN
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms / 1000 !== value)
    throw Error('Use positive durations in seconds with millisecond precision')
  return ms
}

export async function advanceDuration({
  at,
  seconds,
  interval = 30,
  first = interval,
  thresholds = [],
  maxSamples,
  clock,
  sample,
  signal
}) {
  const start = instant(at)
  const [total, period, initial] = [seconds, interval, first].map(milliseconds)
  if (typeof clock?.advanceTo !== 'function' || typeof sample !== 'function')
    throw Error('Supply a clock and a sample hook')
  if (maxSamples != null && (!Number.isSafeInteger(maxSamples) || maxSamples < 1))
    throw Error('Use a positive integer sample limit')
  if (!Array.isArray(thresholds)) throw Error('Use an array of elapsed thresholds in seconds')
  const firstSample = maxSamples === 1 ? total : Math.min(initial, total)
  const required = new Set([firstSample, total])
  for (const threshold of thresholds) {
    const time = milliseconds(threshold)
    if (time > total) throw Error('A threshold cannot exceed the duration')
    required.add(time)
  }
  if (maxSamples != null && required.size > maxSamples) throw Error('Required samples exceed the sample limit')
  const pending = [...required].sort((a, b) => b - a)
  const gaps = (maxSamples ?? Infinity) - required.size + 1
  const stepSize = Math.max(period, Math.ceil((total - firstSample) / gaps))
  let regular = firstSample + stepSize
  const end = new Date(start + total).toISOString()
  let elapsed = 0,
    count = 0
  while (elapsed < total) {
    signal?.throwIfAborted()
    const next = Math.min(regular, pending.at(-1))
    if (next === pending.at(-1)) pending.pop()
    if (next === regular) regular += stepSize
    const step = next - elapsed
    elapsed = next
    const at = new Date(start + elapsed).toISOString()
    await clock.advanceTo(at)
    await sample({ at, elapsed: elapsed / 1000, seconds: step / 1000, final: elapsed === total })
    count++
  }
  return { end, count }
}
