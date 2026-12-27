const local = process.env.NODE_ENV === 'test' || process.env.APP_ENV === 'local'
if (
  !local ||
  !process.send ||
  process.env.SCENARIO_CLOCK !== 'isolated-child' ||
  process.env.NODE_ENV === 'production'
)
  throw Error('The scenario clock needs a forked local test process')

const RealDate = Date
let delta
const now = () => RealDate.now() + (delta ?? 0)
global.Date = new Proxy(RealDate, {
  apply() {
    return new RealDate(now()).toString()
  },
  construct(target, args, constructor) {
    return Reflect.construct(target, args.length ? args : [now()], constructor)
  },
  get(target, key, receiver) {
    return key === 'now' ? now : Reflect.get(target, key, receiver)
  }
})

process.on('message', (request) => {
  if (request?.type !== 'scenario-clock') return
  const { id, offsetMs } = request
  if (
    !Number.isSafeInteger(offsetMs) ||
    (delta != null && offsetMs < delta) ||
    Math.abs(offsetMs) > 86400000 * 3660
  ) {
    process.send({ type: 'scenario-clock', id, error: 'Clock can only move forward within ten years' })
    return
  }
  delta = offsetMs
  process.send({ type: 'scenario-clock', id, now: new Date().toISOString(), milliseconds: Date.now() })
})
