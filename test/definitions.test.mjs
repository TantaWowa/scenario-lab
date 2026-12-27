import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parseDefinitions, validateDefinitions } from '../index.mjs'

const example = (name) => readFileSync(new URL('../examples/' + name + '.json', import.meta.url), 'utf8')
const source = example('definitions')
const capabilities = JSON.parse(example('capabilities'))

test('the fictional cast, two routes and shared identity survive a JSON edit and round trip', () => {
  const definitions = parseDefinitions(source, capabilities)
  assert.deepEqual(definitions, JSON.parse(source))
  const [open, watch] = definitions.scenarios.premiere.events
  assert.deepEqual(watch.dependsOn, [open.id])
  assert.equal(definitions.personas.programmer.route, 'server-only')
  assert.equal(watch.route, 'client+server')
  const [first, next] = definitions.campaigns.festival.scenarios
  assert.equal(first.bind.guest, next.bind.reader)
  watch.params.seconds = 600
  watch.expect.position.equals = 600
  assert.deepEqual(parseDefinitions(JSON.stringify(definitions), capabilities), definitions)
})

function rejects(change, problem) {
  const data = JSON.parse(source)
  const caps = structuredClone(capabilities)
  const {
    actors,
    events: [open, watch]
  } = data.scenarios.premiere
  const { commuter } = data.personas
  change({ data, caps, actors, open, watch, commuter, festival: data.campaigns.festival })
  assert.throws(() => validateDefinitions(data, caps), problem)
}

test('invalid references identify the affected field and supported choices', () => {
  rejects(({ data }) => (data.project = 'unknown'), /project.*lantern/)
  rejects(({ actors }) => (actors.guest.persona = 'nobody'), /actors.guest.persona.*commuter/)
  rejects(({ actors }) => (actors.guest.role = 'editor'), /guest.*role.*viewer/)
  rejects(({ watch }) => (watch.actor = 'stranger'), /events\[1\].actor.*guest/)
  rejects(({ watch }) => (watch.action = 'pause'), /events\[1\].action.*play/)
  rejects(({ watch }) => (watch.device = 'desk'), /device.*phone/)
  rejects(({ open }) => (open.route = 'client+server'), /route.*server-only/)
  rejects(({ commuter }) => (commuter.habits[0].action = 'lost'), /habits\[0\].action.*browse/)
  rejects(({ commuter }) => (commuter.habits[0].chance = 1.2), /chance.*1/)
  rejects(({ festival }) => (festival.scenarios[1].scenario = 'unknown'), /scenario.*return/)
  rejects(({ festival }) => (festival.scenarios[1].bind = { other: 'jo' }), /bind.*reader/)
  rejects(({ festival }) => (festival.scenarios[1].bind.reader = 'host'), /host.*persona|host.*role/)
})

test('invalid dates, misplaced dependencies and campaign spill fail before planning', () => {
  rejects(({ watch }) => (watch.id = 'open'), /id.*duplicate|duplicate.*open/i)
  rejects(({ watch }) => (watch.time = '24:00'), /time.*HH:mm/)
  rejects(({ watch }) => (watch.day = 0), /day.*1/)
  rejects(({ watch }) => (watch.dependsOn = ['absent']), /dependsOn.*open/)
  rejects(({ watch }) => (watch.time = '08:00'), /dependsOn.*earlier/)
  rejects(({ festival }) => (festival.startDate = '2027-02-29'), /startDate/)
  rejects(({ festival }) => (festival.scenarios[1].day = 3), /scenarios\[1\].*day.*3/)
})

test('typed parameters, observations and capture names cannot exceed the action contract', () => {
  rejects(({ watch }) => delete watch.params.seconds, /params.seconds.*required/)
  rejects(({ watch }) => (watch.params.seconds = 0), /params.seconds.*1/)
  rejects(({ watch }) => (watch.params.extra = 1), /params.extra/)
  rejects(({ commuter }) => (commuter.habits[0].params.topic = 'food'), /topic.*sky/)
  rejects(({ watch }) => (watch.expect.enabled = false), /expect.enabled/)
  rejects(({ watch }) => (watch.expect.position = { not: 'zero' }), /position.*number/)
  rejects(({ watch }) => (watch.expect.position.tolerance = -1), /tolerance/)
  rejects(({ open }) => (open.expect.published = { equals: true, tolerance: 0 }), /tolerance|number/)
  rejects(({ watch }) => (watch.captures = ['desk']), /captures.*player/)
  rejects(({ caps }) => (caps.actions.play.parameters.seconds.type = 'eval'), /seconds.type.*integer/)
  rejects(({ caps }) => (caps.actions.play.roles = ['other']), /play.roles.*viewer/)
})

test('only data is accepted, including when an object came from an editor', () => {
  assert.throws(() => parseDefinitions('export default {}', capabilities), /JSON/)
  rejects(({ watch }) => (watch.script = 'run()'), /script/)
  rejects(({ watch }) => (watch.params.film = () => {}), /film.*string/)
  rejects(({ watch }) => (watch.facts = { position: 300 }), /facts/)
  rejects(({ actors }) => (actors.constructor = actors.host), /constructor/)
  rejects(({ data }) => (data.campaigns = null), /campaigns/)
  rejects(({ watch }) => (watch.params.seconds = Infinity), /seconds/)
  rejects(({ watch }) => {
    Object.defineProperty(watch, 'action', { get: () => assert.fail('getter executed') })
  }, /action.*data/)
})

test('a declared zero-duration readback can check false without adding a campaign', () => {
  const data = JSON.parse(source)
  const caps = structuredClone(capabilities)
  caps.actions.inspect = {
    parameters: { seconds: { type: 'integer', min: 0, max: 0, required: true } },
    observations: { playing: { type: 'boolean' } }
  }
  data.campaigns = {}
  data.scenarios.premiere.events.push({
    id: 'paused',
    day: 2,
    time: '08:00',
    actor: 'guest',
    device: 'tv',
    action: 'inspect',
    dependsOn: ['watch'],
    params: { seconds: 0 },
    expect: { playing: false }
  })
  assert.deepEqual(parseDefinitions(JSON.stringify(data), caps), data)
})

test('an explicit null binding must not silently fall back to a different identity', () => {
  rejects(({ festival }) => (festival.scenarios[1].bind.reader = null), /bind.reader/)
})

test('an editor cannot smuggle application code into an array property', () => {
  rejects(({ watch }) => (watch.dependsOn.toJSON = () => ['fake']), /dependsOn.*data/)
})
