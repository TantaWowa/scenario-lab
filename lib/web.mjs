import { userInfo } from 'node:os'

export async function edge(chromium, { headless = true } = {}) {
  return chromium.launch({ channel: 'msedge', headless, env: { ...process.env, HOME: userInfo().homedir } })
}

export function localOrigin(input) {
  const u = new URL(input)
  if (
    !['127.0.0.1', '[::1]'].includes(u.hostname) ||
    !['http:', 'https:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.pathname !== '/' ||
    u.search ||
    u.hash ||
    !u.port
  )
    throw Error('Expected a loopback origin with an explicit port')
  return u.origin
}

export function browserSessions(browser, { origin: input, capacity = 2, options = () => ({}) }) {
  const origin = localOrigin(input)
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 8) throw Error('Choose 1 to 8 active pages')
  const warm = new Map(),
    parked = new Map()
  const stats = { opened: 0, reused: 0, restored: 0, peak: 0 }
  let active,
    busy = false
  async function open(key, actor, device) {
    if (warm.size >= capacity) {
      const [victim, previous] = warm.entries().next().value
      await previous.page.close()
      parked.set(victim, previous.context)
      warm.delete(victim)
    }
    const retained = parked.get(key)
    const context =
      retained ??
      (await browser.newContext({
        ...options(actor, device),
        baseURL: origin,
        storageState: undefined,
        serviceWorkers: 'block',
        acceptDownloads: false
      }))
    try {
      if (!retained)
        await context.route('**/*', (route) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
        )
      if (!retained) await context.routeWebSocket('**/*', (socket) => socket.close())
      const page = await context.newPage()
      if (retained) stats.restored++
      stats.opened++
      parked.delete(key)
      return { context, page }
    } catch (error) {
      await context.close()
      throw error
    }
  }
  async function changeUser(actor, device, at) {
    if (busy) throw Error('Wait for the previous switch')
    if (![actor, device].every((value) => typeof value === 'string' && value))
      throw Error('An actor and a device are required')
    busy = true
    try {
      const key = JSON.stringify([actor, device])
      let slot = warm.get(key)
      if (slot) {
        stats.reused++
        warm.delete(key)
      } else slot = await open(key, actor, device)
      warm.set(key, slot)
      active = slot
      stats.peak = Math.max(stats.peak, warm.size)
      if (at != null) await changeSystemTime(at)
      return slot.page
    } finally {
      busy = false
    }
  }
  async function changeSystemTime(at) {
    if (!active) throw Error('Choose an actor first')
    const date = new Date(at)
    if (!Number.isFinite(date.valueOf())) throw Error('Invalid clock time')
    await active.context.clock.setFixedTime(date)
  }
  async function close() {
    await Promise.all([...parked.values()].map((context) => context.close()))
    parked.clear()
    await Promise.all([...warm.values()].map(({ context }) => context.close()))
    warm.clear()
    active = undefined
  }
  return { changeUser, changeSystemTime, close, stats: () => ({ ...stats }) }
}
