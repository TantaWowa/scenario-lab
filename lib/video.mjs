import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

const fps = 12

async function encode(frames, duration, dest, width) {
  const enc = spawn(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-vcodec',
      'mjpeg',
      '-i',
      'pipe:0',
      '-vf',
      'scale=' + width + ':-2',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '3',
      '-crf',
      '21',
      '-preset',
      'fast',
      '-movflags',
      '+faststart',
      '-an',
      dest
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  )
  const closed = once(enc, 'close').catch(() => [-1])
  enc.stdin.on('error', () => {})
  const count = Math.ceil((duration * fps) / 1000)
  let cursor = -1,
    data
  try {
    for (let frame = 0; frame < count; frame++) {
      const tick = (frame * 1000) / fps
      if (!data || frames[cursor + 1]?.at <= tick) {
        do {
          cursor++
        } while (frames[cursor + 1]?.at <= tick)
        data = await readFile(frames[cursor].path)
      }
      if (!enc.stdin.write(data)) await Promise.race([once(enc.stdin, 'drain'), closed])
      if (enc.stdin.destroyed) break
    }
  } finally {
    enc.stdin.end()
  }
  const [status] = await closed
  if (status !== 0) throw Error('Could not encode the recording')
  return count * 1000 / fps
}

export function videoFrames(work, width = 1024) {
  const active = new Set()
  return {
    get active() { return active.size > 0 },
    add(data, priority = false) {
      const now = performance.now()
      for (const clip of active) {
        const { frames, folder } = clip
        if (!frames.length) clip.startMs = now
        const at = now - clip.startMs
        if (!priority && at - (frames.at(-1)?.at ?? -100) < 1000 / fps) continue
        const path = join(folder, 'frame' + frames.length + '.jpg')
        const saved = writeFile(path, data).catch(() => { clip.failed = true })
        frames.push({ path, at, saved })
      }
    },
    start(detach) {
      const folder = mkdtempSync(join(work, 'frames-'))
      const clip = { startMs: performance.now(), folder, frames: [] }
      active.add(clip)
      return {
        get startMs() { return clip.startMs },
        get durationMs() { return clip.durationMs },
        async stop() {
          active.delete(clip)
          const duration = performance.now() - clip.startMs
          try {
            if (!active.size) await detach?.()
            await Promise.all(clip.frames.map(frame => frame.saved))
            if (clip.failed) throw Error('Could not save the recording')
            if (!clip.frames.length) throw Error('No visible frames')
            const file = folder + '.mp4'
            clip.durationMs = await encode(clip.frames, duration, file, width)
            return file
          } finally {
            await rm(folder, { recursive: true, force: true })
          }
        }
      }
    }
  }
}
