import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { check, record } from './definitions.mjs'
import { local, prepare } from './journey-studio.mjs'
import { recordedLocation, reopenCapture } from './locations.mjs'

const problems = ['device-unavailable', 'content-unavailable', 'session-expired']
const failures = [...problems, 'checkpoint-unavailable', 'mismatch', 'unavailable']
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

function sourceDigest(plan, run) {
  return createHash('sha256').update(JSON.stringify(plan)).update('\0').update(JSON.stringify(run)).digest('hex')
}

async function targets(driver, identity, location) {
  let list
  try {
    list = await driver.targets(identity)
  } catch {
    list = []
  }
  return location.devices.map(device => {
    const matches = Array.isArray(list) ? list.filter(item => item?.device === device) : []
    const item = matches.length === 1 ? matches[0] : null
    if (problems.includes(item?.issue)) return { device, issue: item.issue }
    if (item?.issue || typeof item?.session !== 'string' || !item.session.trim() ||
      ![driver.openLocation, driver.readLocation, driver.readTime].every(hook => typeof hook === 'function'))
      return { device, issue: 'device-unavailable' }
    const checkpoint = location.hasCheckpoint && item.hasCheckpoint === true &&
      !!driver.restoreCheckpoint && !!driver.verifyCheckpoint
    return { device, session: item.session, checkpoint }
  })
}

async function collect(driver, request, folder, reviewedMedia) {
  const stage = mkdtempSync(join(folder, '.staging-'))
  let image, capturedAt
  try {
    const result = await reopenCapture(request, {
      readTime: () => driver.readTime(),
      openLocation: (route, context) => driver.openLocation(route, context),
      restoreCheckpoint: driver.restoreCheckpoint?.bind(driver),
      verifyCheckpoint: driver.verifyCheckpoint?.bind(driver),
      async readLocation(identity, context) {
        const sampleId = randomUUID()
        const sample = await driver.readLocation(identity, { ...context, sampleId })
        if (sample?.sampleId !== sampleId || typeof sample.instance !== 'string' || !sample.instance.trim() ||
          typeof sample.screen !== 'string' || !sample.screen.trim())
          throw Error('A fresh observation of the active app is required.')
        return sample
      },
      async captureScreen(identity, context) {
        const proof = await driver.captureScreen(identity, { ...context, folder: stage })
        capturedAt = new Date().toISOString()
        return proof
      }
    })
    if (result.evidence) {
      const [{ file }] = result.evidence
      image = reviewedMedia(stage, { rows: result.evidence })[file]
      if (!image) return { status: 'unavailable' }
    }
    return { status: result.location.status, image, capturedAt: image && capturedAt }
  } catch {
    return { status: 'unavailable' }
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

function publicAttempt(attempt, rows) {
  const { visitId, device, status, restore, at, image } = attempt
  const source = rows.find(row => row.visitId === visitId)
  check(source?.['location.screen'] && typeof device === 'string' && typeof restore === 'boolean',
    'Later attempt', 'does not match this run.')
  const verified = ['reopened', 'captured'].includes(status)
  check(verified || failures.includes(status), 'Later attempt', 'has an invalid result.')
  check(status === 'captured' ? typeof image === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)
    : image === undefined, 'Later attempt', 'has invalid media.')
  return {
    visitId, device, status, at: new Date(at).toISOString(), image,
    sourceDevice: source.device, screen: source['location.screen'],
    provenance: verified ? (restore ? 'restored' : 'recreated') : 'unverified'
  }
}

export function replayStudio({ folder, capabilities, replayDriver: driver }, plan, run, rows, reviewedMedia) {
  const { runId } = run
  if (!folder || typeof runId !== 'string' || !uuid.test(runId) || run.fixture) return
  const digest = sourceDigest(plan, run)
  const directory = resolve(folder, '.replays', runId, digest)
  const attempts = []
  try {
    local(directory, true)
    for (const name of readdirSync(directory)) {
      if (!name.endsWith('.json') || !uuid.test(name.slice(0, -5))) continue
      const path = join(directory, name)
      local(path)
      attempts.push(publicAttempt(JSON.parse(readFileSync(path, 'utf8')), rows))
    }
    attempts.sort((a, b) => a.at.localeCompare(b.at))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  async function post(action, data, currentPlan, currentRun) {
    const fields = ['dataset', 'runId', 'visitId']
    if (action === 'reopen') fields.push('device', 'capture', 'restore')
    record(data, 'request', fields)
    const { visitId, device, capture, restore } = data
    check(sourceDigest(currentPlan, currentRun) === digest, 'The original run changed.', 'Reopen Studio.')
    const source = rows.find(row => row.visitId === visitId)
    check(driver && data.runId === runId && source?.source === 'device' && source.history.length === 1 &&
      !source.duplicates, 'Recorded visit', 'is unavailable.')
    const file = resolve(capabilities)
    local(file)
    const input = { capabilities: JSON.parse(readFileSync(file, 'utf8')), plan, run, visitId }
    let location
    try {
      location = recordedLocation(input)
    } catch {
      throw Error('This recorded location is unavailable for the current project.')
    }
    const identity = { runId, visitId, actor: source.actor, sourceDevice: source.device }
    const available = await targets(driver, identity, location)
    if (action === 'targets') return {
      params: location.params, state: location.state,
      devices: available.map(({ session, ...target }) => target),
      screenshot: typeof driver.captureScreen === 'function'
    }
    const target = available.find(entry => entry.device === device)
    check(target && typeof capture === 'boolean' && typeof restore === 'boolean',
      'Reopening', 'requires a supported target, timing and mode.')
    check(!capture || typeof driver.captureScreen === 'function', 'Screenshots', 'are unavailable.')
    prepare(directory)
    const issue = target.issue ?? (restore && !target.checkpoint ? 'checkpoint-unavailable' : null)
    const result = issue ? { status: issue } : await collect(driver,
      { ...input, device, session: target.session, capture, restore }, directory, reviewedMedia)
    const attempt = { visitId, device, restore, status: result.status, image: result.image,
      at: result.capturedAt ?? new Date().toISOString() }
    const safe = publicAttempt(attempt, rows)
    writeFileSync(join(directory, randomUUID() + '.json'), JSON.stringify(attempt), { mode: 0o600, flag: 'wx' })
    attempts.push(safe)
    return safe
  }

  return { attempts, post, runId: driver && runId }
}
