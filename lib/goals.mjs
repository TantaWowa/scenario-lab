export const matches = (row, kind) => {
  if (kind === 'handoff') return row.previousDevice && row.previousDevice !== row.device
  if (kind === 'stale') return row.kind === 'sync' && row.accepted === false
  if (kind === 'viewing') return ['play', 'resume', 'offline'].includes(row.kind)
  return row.kind === kind
}

export function validateGoals(goals, model) {
  return goals.map((g) => {
    const { kind, player, from = 1, to = model.meta.days, min = 1, max, title } = g
    if (
      !kind ||
      !title ||
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from < 1 ||
      to < from ||
      to > model.meta.days ||
      !Number.isInteger(min) ||
      min < 0 ||
      (max != null && (!Number.isInteger(max) || max < min))
    )
      throw Error('Invalid date or count for ' + title)
    if (player && !model.players.some((p) => p.id === player)) throw Error('Unknown player for ' + title)
    const hits = model.events.filter(
      (row) => (!player || row.player === player) && row.day >= from && row.day <= to && matches(row, kind)
    )
    const actual = hits.length
    const range = max == null ? 'at least ' + min : min === max ? 'exactly ' + min : min + ' to ' + max
    return {
      name: title,
      kind,
      player,
      actual,
      from,
      to,
      min,
      ...(max != null ? { max } : {}),
      passed: actual >= min && (max == null || actual <= max),
      detail: 'Days ' + from + '–' + to + ' · ' + actual + ' observed in simulation, expected ' + range,
      firstDay: hits[0]?.day
    }
  })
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
