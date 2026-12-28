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

export const matches = (row, kind) => {
  if (kind === 'handoff') return row.previousDevice && row.previousDevice !== row.device
  if (kind === 'stale') return row.kind === 'sync' && row.accepted === false
  if (kind === 'viewing') return ['play', 'resume', 'offline'].includes(row.kind)
  return row.kind === kind
}

export function milestones(requests, model) {
  return requests.map((mark) => {
    const { day, title, player, kind, format = 'screenshot' } = mark
    if (
      (!day && !kind) ||
      !title ||
      (day && (!Number.isInteger(day) || day < 1 || day > model.meta.days)) ||
      !['video', 'screenshot', 'note'].includes(format)
    )
      throw Error('Invalid checkpoint ' + title)
    if (player && !model.players.some((p) => p.id === player)) throw Error('Unknown player for ' + title)
    const index = model.events.findIndex(
      (e) => (!day || e.day === day) && (!player || e.player === player) && (!kind || matches(e, kind))
    )
    const event = model.events[index]
    return {
      title,
      player: player || event?.player,
      day: day || event?.day,
      kind,
      format,
      action: event?.kind,
      step: event ? index + 1 : null,
      at: event?.at,
      status: event ? (format === 'note' ? 'marked' : 'planned') : 'unmatched'
    }
  })
}
