export function* samples({ duration, position = 0, operations, interval = 30 }) {
  if (
    ![duration, position, interval].every(Number.isFinite) ||
    duration <= 0 ||
    position < 0 ||
    position > duration ||
    interval < 1
  )
    throw Error('Invalid duration, starting position or sample interval')
  let elapsed = 0,
    playing = 0,
    foreground = 0
  function snapshot(kind) {
    return { kind, position, elapsed, playing, foreground, duration, complete: position >= duration }
  }
  yield snapshot('opened')
  for (const operation of operations) {
    if (operation.kind === 'seek') {
      if (!Number.isFinite(operation.to) || operation.to < 0 || operation.to > duration)
        throw Error('Invalid seek')
      position = operation.to
      yield snapshot('seek')
      continue
    }
    if (!['play', 'pause', 'stall', 'background'].includes(operation.kind))
      throw Error('Unknown media operation')
    let left = operation.seconds
    if (!Number.isFinite(left) || left <= 0) throw Error('Invalid duration in seconds')
    if (operation.kind === 'play' && left > duration - position) throw Error('Playback exceeds duration')
    while (left > 0) {
      const seconds = Math.min(interval, left)
      elapsed += seconds
      if (operation.kind === 'play') {
        playing += seconds
        position += seconds
      }
      if (operation.kind !== 'background') foreground += seconds
      left -= seconds
      yield snapshot(operation.kind)
    }
  }
  yield snapshot('stopped')
}
