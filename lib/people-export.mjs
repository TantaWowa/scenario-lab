import { spawn } from 'node:child_process'
import { createReadStream, constants } from 'node:fs'
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { once } from 'node:events'
import { pipeline } from 'node:stream/promises'
import { local } from './journey-studio.mjs'
import { captureMedia, peoplePage } from './people-replay.mjs'

const types = { '.mp4':'video/mp4', '.webm':'video/webm', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp' }

export async function sendAsset(folder, name, req, res) {
  const path = join(folder, name)
  const { size } = local(path)
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  const start = Number(range?.[1] || 0)
  const end = Math.min(size - 1, Number(range?.[2] || size - 1))
  if (start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
  res.writeHead(range ? 206 : 200, {
    'Content-Type': types[extname(name)],
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
    ...(range && { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size })
  })
  await pipeline(createReadStream(path, { start, end }), res)
}

export async function exportReplay(folder, data, res) {
  const media = captureMedia(folder, data.visits)
  const temp = await mkdtemp(join(folder, '.export-'))
  try {
    await writeFile(join(temp, 'index.html'), peoplePage({ ...data, media }))
    await writeFile(join(temp, 'activity.json'), JSON.stringify(data))
    for (const file of Object.keys(media))
      await copyFile(join(folder, file), join(temp, file), constants.COPYFILE_FICLONE)
    const archive = spawn('zip', ['-q', '-X', '-r', '-', '.'], { cwd: temp, stdio: ['ignore','pipe','ignore'] })
    const done = once(archive, 'close')
    res.setHeader('Content-Type', 'application/zip')
    res.setHeader('Content-Disposition', 'attachment; filename="' + data.run.id + '.zip"')
    res.setHeader('Cache-Control', 'no-store')
    res.once('close', () => { if (archive.exitCode == null) archive.kill() })
    const [[code]] = await Promise.all([done, pipeline(archive.stdout, res, { end: false })])
    if (code !== 0) throw Error('Could not create the report ZIP')
    res.end()
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
