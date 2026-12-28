import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export const minimumVideoMs = 5000

export async function finishVideo(recording, onStop) {
  while (performance.now() < recording.startMs + minimumVideoMs)
    await delay(Math.ceil(recording.startMs + minimumVideoMs - performance.now()))
  onStop?.()
  return recording.stop()
}

export function requestedCaptures(steps, preferences, moments) {
  const requests = new Map()
  for (const [actor, rules] of Object.entries(preferences)) {
    for (const rule of rules) {
      const { moment, day, hour, device } = rule
      for (const step of steps) {
        if (step.actor !== actor || (device && step.device !== device) || (day != null && day !== step.day) ||
            (hour != null && hour !== step.hour) || !moments(step).includes(moment)) continue
        if (!requests.has(step.id)) requests.set(step.id, [])
        requests.get(step.id).push(rule)
        if (!rule.every) break
      }
    }
  }
  return requests
}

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
  return ({ index, day, action, firstVisit, sensitive }) => {
    if (sensitive) return false
    return (
      !!(first && firstVisit) ||
      milestones.has(day) ||
      beats.has(action) ||
      (every > 0 && Number.isInteger(index) && index > 0 && index % every === 0)
    )
  }
}

export function clipRanges(steps, durationMs, { offsetMs = 0, minimumMs = 0 } = {}) {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !Number.isFinite(offsetMs) || !Number.isFinite(minimumMs) || minimumMs < 0)
    throw Error('Use a measured recording duration in milliseconds')
  const bound = (value) => Math.min(durationMs, Math.max(0, Math.round(value - offsetMs)))
  return steps.map(({ startMs, endMs, mode, sensitive }) => {
    if (sensitive || mode === 'server-only' || (startMs == null && endMs == null)) return null
    if (![startMs, endMs].every(Number.isFinite) || startMs < 0 || endMs < startMs)
      throw Error('Invalid checkpoint range')
    const start = bound(startMs)
    const end = bound(endMs)
    if (end <= start) return null
    const finish = Math.min(durationMs, Math.max(end, start + minimumMs))
    return { startMs: Math.max(0, Math.min(start, finish - minimumMs)), endMs: finish }
  })
}

const modes = ['server-only', 'client+server']
const named = (value) => typeof value === 'string' && value.trim()
const measured = (value) => value == null || (Number.isFinite(value) && value >= 0)
const flag = (value) => value == null || typeof value === 'boolean'

function fields(source, keys) {
  const values = {}
  for (const key of keys) {
    const value = source[key]
    if (value == null) continue
    if (!['string', 'number', 'boolean'].includes(typeof value)) throw Error('Expected a report label')
    values[key] = value
  }
  return values
}

function pairs(rows) {
  return rows?.map(([key, value]) => [String(key ?? ''), String(value ?? '')])
}

function evidenceStep(step, track) {
  const hybrid = track.mode === 'hybrid'
  const mode = step.mode ?? (hybrid ? undefined : track.mode)
  const platform = step.platform ?? (hybrid ? undefined : track.platform)
  if (
    !modes.includes(mode) ||
    (!hybrid && mode !== track.mode) ||
    !named(platform) ||
    (hybrid && !named(step.reason))
  )
    throw Error('Identify the event execution mode, platform and routing reason')
  if (
    !Number.isSafeInteger(step.day) ||
    step.day < 1 ||
    !step.actor ||
    !step.name ||
    typeof step.at !== 'string' ||
    !/(Z|[+-]\d\d:\d\d)$/.test(step.at) ||
    !Number.isFinite(Date.parse(step.at))
  )
    throw Error('Identify the day, zoned time, actor and action')

  const { status, renewed, clockGapMs, wallMs, clip } = step
  const observed = step.observed ?? (status === 'passed' || status === 'failed')
  const attempted = step.attempted ?? (observed || status === 'failed')
  if (
    !flag(step.sensitive) ||
    !flag(observed) ||
    !flag(attempted) ||
    (observed && !attempted) ||
    !flag(renewed) ||
    !measured(clockGapMs) ||
    !measured(wallMs)
  )
    throw Error('Invalid event measurements')

  const media = !!(step.frames?.length || clip)
  if (media && mode === 'server-only') throw Error('Device captures need a connected client run')
  if (media && step.sensitive) throw Error('Omit sensitive captures')
  const skip = step.sensitive || mode === 'server-only' || (!attempted && status !== 'failed')
  const capture = step.capture ?? (media ? 'captured' : skip ? 'skipped' : 'missing')
  if (!['captured', 'skipped', 'missing'].includes(capture) || (capture === 'captured') !== media)
    throw Error('Match the capture status to the supplied evidence')
  if (
    clip &&
    (!track.movie ||
      !Number.isFinite(clip.startMs) ||
      !Number.isFinite(clip.endMs) ||
      clip.startMs < 0 ||
      clip.endMs <= clip.startMs)
  )
    throw Error('Invalid recording clip')
  const frames = step.frames?.map((frame) => {
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(frame.image))
      throw Error('Use embedded screenshots')
    return fields(frame, ['image', 'label', 'caption'])
  })
  return {
    ...fields(step, [
      'id',
      'actor',
      'displayName',
      'day',
      'device',
      'action',
      'name',
      'reason',
      'summary',
      'detail',
      'heading',
      'parent',
      'status'
    ]),
    at: new Date(step.at).toISOString(),
    mode,
    platform,
    attempted,
    observed,
    clockGapMs,
    renewed,
    wallMs,
    capture,
    frames,
    clip: clip && { startMs: clip.startMs, endMs: clip.endMs },
    facts: pairs(step.facts),
    proof: pairs(step.proof)
  }
}

function evidenceTrack(track) {
  if (![...modes, 'hybrid'].includes(track.mode) || !named(track.platform) || !Array.isArray(track.steps))
    throw Error('Identify the execution mode and platform')
  const steps = track.steps.map((row) => evidenceStep(row, track))
  const count = steps.filter((row) => !row.parent).length
  const planned = track.planned ?? count
  if (!Number.isSafeInteger(planned) || planned < count || !measured(track.wallMs))
    throw Error('Check the planned count and run time')
  if (track.movie && !steps.some((row) => row.mode === 'client+server'))
    throw Error('Device captures need a connected client run')
  if (track.movie && !/^data:video\/mp4;base64,[A-Za-z0-9+/=]+$/.test(track.movie))
    throw Error('Use an embedded MP4')
  return {
    ...fields(track, ['mode', 'platform', 'label', 'context', 'scope', 'wallMs', 'movie']),
    metrics: pairs(track.metrics),
    planned,
    steps
  }
}

export function renderEvidence({ title, description = '', tracks }) {
  if (!title || !Array.isArray(tracks) || !tracks.length) throw Error('Choose a title and observed runs')
  const model = JSON.stringify({
    title: String(title),
    description: String(description),
    tracks: tracks.map(evidenceTrack)
  }).replaceAll('<', '\\u003c')
  const asset = (name) => readFileSync(new URL('../replay/' + name, import.meta.url), 'utf8')
  return asset('evidence.html')
    .replace('@@STYLE@@', () => asset('evidence.css'))
    .replace('@@SCRIPT@@', () => asset('evidence.js'))
    .replace('@@DATA@@', () => model)
}
