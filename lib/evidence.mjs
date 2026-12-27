import { readFileSync } from 'node:fs'

export function captures({ every = 0, days = [], actions = [], first = false } = {}) {
  if (
    !Number.isSafeInteger(every) ||
    every < 0 ||
    !Array.isArray(days) ||
    !days.every((d) => Number.isSafeInteger(d) && d > 0) ||
    !Array.isArray(actions) ||
    !actions.every((a) => typeof a === 'string' && a) ||
    typeof first !== 'boolean'
  )
    throw Error('Choose days, actions or an interval for screenshots')
  const milestones = new Set(days)
  const beats = new Set(actions)
  return ({ index, day, action, firstVisit, failed }) =>
    !!failed ||
    !!(first && firstVisit) ||
    milestones.has(day) ||
    beats.has(action) ||
    (every > 0 && Number.isInteger(index) && index > 0 && index % every === 0)
}

export function clipRanges(steps, durationMs, { offsetMs = 0 } = {}) {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !Number.isFinite(offsetMs))
    throw Error('Use a measured recording duration in milliseconds')
  const bound = (value) => Math.min(durationMs, Math.max(0, Math.round(value - offsetMs)))
  return steps.map(({ startMs, endMs }) => {
    if (![startMs, endMs].every(Number.isFinite) || startMs < 0 || endMs < startMs)
      throw Error('Invalid checkpoint range')
    const start = bound(startMs)
    const end = bound(endMs)
    return end > start ? { startMs: start, endMs: end } : null
  })
}

export function renderEvidence({ title, description = '', tracks }) {
  if (!title || !Array.isArray(tracks) || !tracks.length) throw Error('Choose a title and observed runs')
  for (const track of tracks) {
    if (
      !['server-only', 'client+server'].includes(track.mode) ||
      !track.platform ||
      !Array.isArray(track.steps)
    )
      throw Error('Identify the execution mode and platform')
    if (track.mode === 'server-only' && (track.movie || track.steps.some((s) => s.frames?.length || s.clip)))
      throw Error('Device captures need a connected client run')
    if (track.movie && !/^data:video\/mp4;base64,[A-Za-z0-9+/=]+$/.test(track.movie))
      throw Error('Use an embedded MP4')
    for (const step of track.steps) {
      if (!Number.isSafeInteger(step.day) || step.day < 1 || !step.actor || !step.at || !step.name)
        throw Error('Identify the day, time, actor and action')
      if (
        step.clip &&
        (!track.movie ||
          !Number.isFinite(step.clip.startMs) ||
          !Number.isFinite(step.clip.endMs) ||
          step.clip.startMs < 0 ||
          step.clip.endMs <= step.clip.startMs)
      )
        throw Error('Invalid recording clip')
      if (step.frames?.some((f) => !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(f.image)))
        throw Error('Use embedded screenshots')
    }
  }
  const model = JSON.stringify({ title, description, tracks }).replaceAll('<', '\\u003c')
  const asset = (name) => readFileSync(new URL('../replay/' + name, import.meta.url), 'utf8')
  return asset('evidence.html')
    .replace('@@STYLE@@', () => asset('evidence.css'))
    .replace('@@SCRIPT@@', () => asset('evidence.js'))
    .replace('@@DATA@@', () => model)
}
