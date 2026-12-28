import './register.mjs'
import { study, template } from '../index.mjs'
import { definition } from '../lib/projects.mjs'

const sample = 'workshop-atlas-v1'
const visits = [
  ['workshop', 1, 'Reserve a place for Saturday', 'book'],
  ['workshop', 1, 'Ask a friend to join me', 'invite'],
  ['workshop', 2, 'Check in at the pottery studio', 'attend'],
  ['workshop', 2, 'Bring a guest to the class', 'invite'],
  ['workshop', 2, 'Attend the class I booked', 'attend'],
  ['atlas', 1, 'Learn the next set of map symbols', 'lesson'],
  ['atlas', 1, 'Make a field note on this walk', 'journal'],
  ['atlas', 7, 'Test what I learned this week', 'quiz'],
  ['atlas', 7, 'Write down what I spotted on the trail', 'journal'],
  ['atlas', 7, 'Try the next lesson before the test', 'lesson']
]
const noCalls = { calls: 0, retries: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, providerUsd: 0 }

function fixture(index) {
  const [project, days, goal, kind] = visits[index]
  const plan = template(project)
  const person = plan.scenario.players[0]
  person.goal = goal
  const player = person.id
  const choices = days === 1 ? [] : plan.choices.slice(0, 1)
  for (let day = 2; day < days; day++) choices.push({ day, player, attendance: 'rest' })
  choices.push({ day: days, player })
  const goals = [{ title: goal, kind, from: days, player }]
  return { ...plan, seed: 316 + index, days, choices, goals, model: 'weighted' }
}

function score(decisions) {
  if (!Array.isArray(decisions) || decisions.length !== visits.length) throw Error('Incomplete decision log')
  let validActions = 0
  let completedObjectives = 0
  const failures = []
  for (const [index, { action, error }] of decisions.entries()) {
    if (action === null && ['invalid action', 'request failed'].includes(error)) {
      failures.push({ visit: index + 1, reason: error })
      continue
    }
    if (typeof action !== 'string') throw Error('Missing recorded action')
    const plan = fixture(index)
    plan.choices.at(-1).action = action
    const result = study(plan)
    validActions++
    if (result.events.some(e => e.kind === plan.goals[0].kind && e.day === plan.days)) completedObjectives++
    else failures.push({ visit: index + 1, reason: 'missed objective' })
  }
  return { validActions, completedObjectives, failures }
}

async function request(port, { project, goals, seed }, options) {
  const training = definition(project).training
  const menu = options.map((key) => key + ' = ' + training[key]).join('\n')
  const headers = { 'Content-Type': 'application/json' }
  if (process.env.SCENARIO_LAB_LOCAL_KEY) headers.Authorization = 'Bearer ' + process.env.SCENARIO_LAB_LOCAL_KEY
  const response = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      messages: [
        {
          role: 'system',
          content: 'Pick the best available action for the goal. Reply with its lowercase key only.'
        },
        { role: 'user', content: menu + '\nGoal: ' + goals[0].title }
      ],
      seed,
      temperature: 0,
      max_tokens: 8,
      cache_prompt: true,
      chat_template_kwargs: { enable_thinking: false }
    })
  })
  if (!response.ok) throw Error('Local model unavailable')
  return response.json()
}

function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

function total(rows, key) {
  if (rows.some((row) => row[key] === null)) return null
  return rows.reduce((n, row) => n + row[key], 0)
}

export async function compare(port) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('Provide a local port')
  const baselines = { weighted: [], intent: [] }
  const local = []
  let model = 'llama.cpp'
  for (const index of visits.keys()) {
    const plan = fixture(index)
    let options
    for (const [name, decisions] of Object.entries(baselines)) {
      const started = performance.now()
      const run = study({ ...plan, model: name })
      const visit = run.events.find((event) => event.kind === 'visit' && event.day === plan.days)
      decisions.push({ action: visit.choice, latencyMs: performance.now() - started })
      options = visit.options
    }
    const started = performance.now()
    const result = await request(port, plan, options).catch(() => null)
    const { usage, timings } = result ?? {}
    const content = result?.choices?.[0]?.message?.content
    const action = typeof content === 'string' ? content.trim() : null
    if (typeof result?.model === 'string' && /^[\w.-]{1,80}$/.test(result.model)) model = result.model
    const cachedTokens = tokenCount(usage?.prompt_tokens_details?.cached_tokens ?? timings?.cache_n)
    const fresh = tokenCount(timings?.prompt_n)
    const input = fresh !== null && cachedTokens !== null ? fresh + cachedTokens : null
    const choice = options.includes(action)
      ? { action }
      : { action: null, error: result ? 'invalid action' : 'request failed' }
    local.push({
      ...choice,
      latencyMs: performance.now() - started,
      inputTokens: tokenCount(usage?.prompt_tokens ?? input),
      cachedTokens,
      outputTokens: tokenCount(usage?.completion_tokens ?? timings?.predicted_n)
    })
  }
  const usage = {
    ...noCalls,
    calls: local.length,
    inputTokens: total(local, 'inputTokens'),
    cachedTokens: total(local, 'cachedTokens'),
    outputTokens: total(local, 'outputTokens')
  }
  const planning = [...Object.entries(baselines), [model, local]].map(([name, decisions]) => {
    const results = score(decisions)
    return {
      model: name,
      visits: visits.length,
      ...(decisions === local ? usage : noCalls),
      latencyMs: decisions.reduce((n, row) => n + row.latencyMs, 0),
      ...results,
      providerUsdPerSuccess: results.completedObjectives ? 0 : null,
      electricityUsd: null,
      decisions
    }
  })
  return { sample, planning, driving: { mode: 'simulation', ...noCalls }, development: null }
}

export function replay(recording) {
  if (recording.sample !== sample || recording.planning.length !== 3) throw Error('Unknown decision sample')
  return {
    sample,
    calls: 0,
    planning: recording.planning.map(({ model, decisions }) => ({ model, ...score(decisions) }))
  }
}
