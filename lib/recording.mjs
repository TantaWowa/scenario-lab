import { execFile } from 'node:child_process'
import { rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { clipRanges, finishVideo, minimumVideoMs } from './evidence.mjs'

const run = promisify(execFile)
const safeName = /^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/

function unavailable(visit, reason) {
  visit.captureError = true
  visit.captureNote ??= reason
}

async function duration(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
  return Number(stdout) * 1000
}

function chapters(rows, file, startMs, durationMs) {
  const visits = [...rows.keys()]
  const starts = visits.map(visit => Math.max(0, (rows.get(visit)[0]?.ms ?? startMs) - startMs))
  const spans = starts.map((startMs, i) => ({
    startMs, endMs: Math.max(startMs + minimumVideoMs, starts[i + 1] ?? durationMs)
  }))
  const clips = clipRanges(spans, durationMs, { minimumMs: minimumVideoMs })
  for (const [i, visit] of visits.entries()) {
    const clip = clips[i]
    if (!clip) {
      unavailable(visit, 'Visit outside the recording')
      continue
    }
    const marks = rows.get(visit)
      .filter(point => point.ms < startMs + durationMs)
      .map(({ action, at, ms }) => ({ action, at, time: Math.max(0, ms - startMs) / 1000 }))
    visit.evidence.push({ file, start: clip.startMs / 1000, end: clip.endMs / 1000, marks })
  }
}

export function deviceCaptures(folder, guard) {
  const pending = []
  const stops = new Map()
  const movies = new Map()

  function screenshot(device, visit, name, moment) {
    visit.evidence ??= []
    if (typeof name !== 'string' || !safeName.test(name)) return unavailable(visit, 'Invalid capture name')
    const file = name + '.png'
    const temp = join(folder, '.' + file)
    async function save() {
      const withheld = guard?.(device)
      const frame = await device.screenshot(temp, moment)
      const reason = withheld?.(frame)
      if (reason) return unavailable(visit, reason)
      await rename(temp, join(folder, file))
      visit.evidence.push({ file })
    }
    pending.push(save().catch(() => unavailable(visit, 'Screenshot unavailable'))
      .finally(() => rm(temp, { force: true }).catch(() => {})))
  }

  function record(device, visit, name, { continuous = false } = {}) {
    if (movies.has(device) || stops.has(visit)) return
    visit.evidence ??= []
    if (typeof name !== 'string' || !safeName.test(name)) return unavailable(visit, 'Invalid capture name')
    const file = name + '.mp4'
    const rows = new Map([[visit, []]])
    if (continuous) movies.set(device, rows)
    let withheld
    async function start() {
      withheld = guard?.(device)
      return device.startRecording()
    }
    const ready = start().catch(() => null)
    stops.set(continuous ? device : visit, async () => {
      let reason
      try {
        const recording = await ready
        if (!recording) throw Error('Unavailable')
        function checkPrivacy() {
          try { reason ||= withheld?.() }
          catch { reason = 'Capture withheld' }
        }
        const source = await finishVideo(recording, checkPrivacy)
        checkPrivacy()
        if (reason) await rm(source, { force: true })
        else {
          const length = continuous && (recording.durationMs ?? await duration(source))
          await rename(source, join(folder, file))
          if (continuous) chapters(rows, file, recording.startMs, length)
          else visit.evidence.push({ file })
          return
        }
      } catch (error) {
        reason ??= error?.message === 'No visible frames' ? 'No visible frames' : 'Video recording unavailable'
      }
      for (const row of rows.keys()) unavailable(row, reason)
    })
  }

  function mark(device, visit, action, at, ms = performance.now()) {
    const rows = movies.get(device)
    if (!rows) return
    visit.evidence ??= []
    if (!rows.has(visit)) rows.set(visit, [])
    rows.get(visit).push({ action, at, ms })
  }

  function stop(key) {
    const close = stops.get(key)
    if (close) pending.push(close())
    stops.delete(key)
  }

  return {
    screenshot, record, mark, stop,
    get recording() { return movies.size > 0 },
    async finish() {
      for (const key of stops.keys()) stop(key)
      movies.clear()
      await Promise.all(pending)
    }
  }
}
