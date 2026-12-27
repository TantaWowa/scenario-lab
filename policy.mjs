import { bias } from './lib/intent.mjs'
import { day, second } from './kernel.mjs'

export const phone = (device) => ['iPhone', 'Android'].includes(device)
export const television = (device) => ['Roku', 'Android TV', 'Apple TV'].includes(device)

export function visitTime(routine, start, length, random, decide, forced) {
  let arrival
  let chanceOfRest = 1
  for (let i = 0; i < length; i++) {
    const midnight = start + i * day
    const weekend = [0, 6].includes(new Date(midnight).getUTCDay())
    const p = weekend ? (routine.weekendChance ?? routine.chance) : routine.chance
    chanceOfRest *= 1 - p
    if (arrival === undefined && random() < p) arrival = midnight
  }
  const weights = { visit: 1 - chanceOfRest, rest: chanceOfRest }
  const action = decide('attendance', weights, arrival === undefined ? 'rest' : 'visit')
  if (action === 'rest') return
  return (forced?.midnight ?? arrival ?? start) + (routine.hour * 3600 + Math.floor(random() * 3600)) * second
}

export function viewingBudget(routine, random) {
  return Math.floor(routine.budget * (0.4 + 1.4 * random()))
}

export function chooseDevice(player, routine, decide) {
  const weights = Object.fromEntries(
    player.devices.map((device, i) => [
      device,
      routine.focus === 'download' && phone(device) ? 7 : i === 0 ? 4 : 2
    ])
  )
  return decide('device', weights)
}

export function interests(player, title) {
  const topic = player.interests.indexOf(title.topic)
  return topic === 0 ? 8 : topic === 1 ? 5 : 1
}

export function choosePlan({ scores, viewer, device, library, account, local, config, routine, decide, now }) {
  const titleList = library.filter((t) => t.available)
  const partial = titleList.filter(
    (t) => account.positions[t.id]?.to > 0 && account.positions[t.id].to < t.duration
  )
  const unseen = titleList.filter((t) => !account.positions[t.id])
  const actions = {}
  const candidates = {}
  function offer(kind, weight, titles) {
    if (!titles.length) return
    actions[kind] = weight
    candidates[kind] = titles
  }
  const focus = routine.focus
  const mobile = phone(device)
  const watched = titleList.filter((t) => account.positions[t.id])
  const saved = (t) => account.saved.has(t.id)
  offer('browse', 10, titleList)
  offer('play', 30, unseen.length ? unseen : titleList)
  offer('resume', partial.length > 2 ? 50 : 35, partial)
  offer(
    'save',
    8,
    titleList.filter((t) => !saved(t))
  )
  offer('unsave', 2, titleList.filter(saved))
  offer(
    'like',
    5,
    watched.filter((t) => !account.liked.has(t.id))
  )
  offer(
    'unlike',
    1,
    watched.filter((t) => account.liked.has(t.id))
  )
  offer(
    'follow',
    4,
    watched.filter((t) => !account.followed.has(t.series))
  )
  offer(
    'unfollow',
    1,
    watched.filter((t) => account.followed.has(t.series))
  )
  if (!television(device)) {
    if (config.chat) offer('chat', 5, titleList)
    if (config.sharing) offer('share', 4, titleList)
  }
  if (mobile && config.downloads)
    offer(
      'download',
      9,
      titleList.filter((t) => !local.downloads.has(t.id))
    )
  if (mobile && local.expires > now)
    offer(
      'offline',
      focus === 'download' ? 54 : 24,
      titleList.filter((t) => local.downloads.has(t.id))
    )
  if (actions[focus]) actions[focus] += 49
  bias(actions, scores)
  const kind = decide('action', actions)
  const weights = Object.fromEntries(
    candidates[kind].map((t) => [
      t.id,
      interests(viewer, t) *
        (saved(t) ? 3 : 1) *
        (account.followed.has(t.series) ? 2 : 1) *
        (t.published && now - t.published < 7 * day ? 3 : 1)
    ])
  )
  const chosen = decide('title', weights)
  const title = candidates[kind].find((t) => t.id === chosen)
  const reasons = {
    resume: 'Pick up an unfinished episode',
    save: 'Keep something for a later visit',
    unsave: 'Tidy the watch list',
    offline: 'Use a copy stored on this phone',
    download: 'Keep a copy for the next journey',
    share: 'Send a recommendation to a friend',
    chat: 'Ask a question about this topic',
    like: 'Keep a favourite close at hand',
    unlike: 'Remove an old favourite',
    follow: 'Look out for the next episode',
    unfollow: 'Make room for a different series',
    browse: 'Explore the catalogue',
    play: saved(title)
      ? 'Watch a saved title'
      : viewer.interests.includes(title.topic)
        ? 'A match for ' + title.topic.toLowerCase()
        : 'Try a different topic'
  }
  const total = Object.values(actions).reduce((a, b) => a + b, 0)
  const probabilities = scores
    ? Object.fromEntries(
        Object.entries(actions).map(([action, weight]) => [action, Math.round((weight / total) * 1000) / 10])
      )
    : undefined
  return { kind, title, reason: reasons[kind], options: Object.keys(actions), probabilities }
}
