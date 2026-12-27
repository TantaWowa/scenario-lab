export async function advanceDuration({
  at,
  seconds,
  interval = 30,
  first = interval,
  maxSamples,
  clock,
  sample,
  signal
}) {
  const start = Date.parse(at)
  if (typeof at !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(at) || !Number.isFinite(start))
    throw Error('A duration needs a start with a timezone')
  const [total, period, initial] = [seconds, interval, first].map((value) => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value * 1000) || value <= 0)
      throw Error('Use positive durations in seconds with millisecond precision')
    return value * 1000
  })
  if (typeof clock?.advanceTo !== 'function' || typeof sample !== 'function')
    throw Error('Supply a clock and a sample hook')
  if (maxSamples != null && (!Number.isSafeInteger(maxSamples) || maxSamples < 1))
    throw Error('Use a positive integer sample limit')
  const stepSize = maxSamples > 1 ? Math.max(period, Math.ceil((total - initial) / (maxSamples - 1))) : period
  const end = new Date(start + total).toISOString()
  let elapsed = 0,
    count = 0
  while (elapsed < total) {
    signal?.throwIfAborted()
    const step = Math.min(total - elapsed, maxSamples === 1 ? total : elapsed ? stepSize : initial)
    elapsed += step
    const at = new Date(start + elapsed).toISOString()
    await clock.advanceTo(at)
    await sample({ at, elapsed: elapsed / 1000, seconds: step / 1000, final: elapsed === total })
    count++
  }
  return { end, count }
}
