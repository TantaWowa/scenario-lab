import { descriptions } from './lib/projects.mjs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const loadJSON = async (path) => JSON.parse(await readFile(path, 'utf8'))
const load = (file) => readFile(new URL('replay/' + file, import.meta.url), 'utf8')
export async function renderReplay(ledger, evidencePath, inputs = []) {
  if (
    ledger.meta?.mode !== 'simulation' ||
    !Number.isSafeInteger(ledger.meta.days) ||
    ledger.meta.days < 1 ||
    !Number.isSafeInteger(ledger.meta.turnDays) ||
    ledger.meta.turnDays < 1 ||
    !ledger.players?.length ||
    !Array.isArray(ledger.events) ||
    !Array.isArray(ledger.checks)
  ) {
    throw new Error('Expected a Scenario Lab simulation ledger.')
  }
  const playerIds = new Set(ledger.players.map((p) => p.id))
  if (
    playerIds.size !== ledger.players.length ||
    ledger.events.some(
      (e) => !playerIds.has(e.player) || !Number.isSafeInteger(e.day) || e.day < 1 || e.day > ledger.meta.days
    )
  ) {
    throw new Error('Invalid player or day in the simulation ledger.')
  }

  const frames = []
  for (const frame of evidencePath ? await loadJSON(evidencePath) : []) {
    const { file, title, caption, day, actorId } = frame
    if (
      !file ||
      !title ||
      !caption ||
      (actorId != null && !playerIds.has(actorId)) ||
      (day != null && (!Number.isSafeInteger(day) || day < 1 || day > ledger.meta.days))
    ) {
      throw new Error('Evidence needs a file, title, caption and valid optional day or actorId.')
    }
    const path = resolve(dirname(evidencePath), file)
    inputs.push(path)
    frames.push({ title, caption, day, actorId, image: await mediaData(path) })
  }

  const html = await load('template.html')
  const parts = {
    css: await load('style.css'),
    js: (await load('art.js')) + '\n' + (await load('timeline.js')) + '\n' + (await load('player.js')),
    data: JSON.stringify({
      ledger,
      frames,
      ui: descriptions().find((d) => d.id === ledger.meta.project)
    }).replaceAll('<', '\\u003c')
  }
  return html.replace(/@@(css|js|data)@@/g, (_, key) => parts[key])
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [ledgerPath = 'run.json', outputPath = 'replay.html', evidencePath] = process.argv.slice(2)
  const inputs = [ledgerPath, evidencePath].filter(Boolean).map((p) => resolve(p))
  const ledger = await loadJSON(ledgerPath)
  const html = await renderReplay(ledger, evidencePath, inputs)
  if (inputs.includes(resolve(outputPath))) throw new Error('The output would replace a source file.')
  await writeFile(outputPath, html)
  console.log(
    'Wrote ' +
      outputPath +
      ' · ' +
      ledger.players.length +
      ' players · ' +
      ledger.events.length +
      ' simulated events'
  )
}

export async function mediaData(path) {
  const bytes = await readFile(path)
  const mime =
    bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      ? 'image/png'
      : bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'image/jpeg'
        : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
          ? 'image/webp'
          : bytes.subarray(0, 4).toString('hex') === '1a45dfa3'
            ? 'video/webm'
            : bytes.subarray(4, 8).toString() === 'ftyp'
              ? 'video/mp4'
              : null
  if (!mime) throw new Error('Use PNG, JPEG, WebP, WebM or MP4 captures.')
  return 'data:' + mime + ';base64,' + bytes.toString('base64')
}
