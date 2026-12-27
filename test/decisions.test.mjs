import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { compare, replay } from '../examples/decisions.mjs'

test('ten planning requests share the fixture and replay both misses and invalid choices offline', async (t) => {
  const answers = ['attend', 'book', 'attend', 'invite', 'attend', 'lesson', 'journal', 'quiz', 'journal', 'lesson']
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const content = answers[requests.length]
    requests.push({ url, redirect: options.redirect, body: JSON.parse(options.body) })
    return Response.json({
      model: 'small',
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 60, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 15 } }
    })
  })
  const record = await compare('8091')
  const [weighted, intent, model] = record.planning
  assert.equal(requests.length, 10)
  for (const { url, redirect, body } of requests) {
    assert.equal(url, 'http://127.0.0.1:8091/v1/chat/completions')
    assert.equal(redirect, 'error')
    assert.equal(body.max_tokens, 8)
  }
  assert.doesNotMatch(requests[0].body.messages[1].content, /attend/)
  assert.match(requests[2].body.messages[1].content, /attend/)
  for (const baseline of [weighted, intent]) {
    assert.equal(baseline.validActions, 10)
    assert.equal(baseline.calls, 0)
  }
  assert.equal(record.driving.calls, 0)
  assert.equal(model.inputTokens, 600)
  assert.equal(model.cachedTokens, 150)
  assert.equal(model.outputTokens, 20)
  assert.equal(model.validActions, 9)
  assert.equal(model.completedObjectives, 8)
  assert.deepEqual(model.failures, [
    { visit: 1, reason: 'invalid action' },
    { visit: 2, reason: 'missed objective' }
  ])
  const copy = JSON.parse(JSON.stringify(record))
  copy.planning[2].completedObjectives = 0
  assert.deepEqual(
    replay(copy).planning,
    record.planning.map(({ model, validActions, completedObjectives, failures }) => ({
      model,
      validActions,
      completedObjectives,
      failures
    }))
  )
  assert.equal(requests.length, 10)
  copy.planning[0].decisions[0].action = 'attend'
  assert.throws(() => replay(copy), /Invalid action/)
})

test('failed requests, missing accounting and zero successes are never hidden by retries or defaults', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) throw Error('private')
    return Response.json({
      model: '/private/file',
      choices: [{ message: { content: ['private'] } }],
      timings: { prompt_n: 8, cache_n: 2, predicted_n: calls === 3 ? 'private' : 3 }
    })
  })
  const record = await compare('8091')
  const model = record.planning[2]
  assert.equal(calls, 10)
  assert.equal(model.retries, 0)
  assert.equal(model.failures[0].reason, 'request failed')
  assert.equal(model.inputTokens, null)
  assert.equal(model.decisions[1].inputTokens, 10)
  assert.equal(model.decisions[1].cachedTokens, 2)
  assert.equal(model.decisions[1].outputTokens, 3)
  assert.equal(model.providerUsdPerSuccess, null)
  assert.doesNotMatch(JSON.stringify(record), /private/)
})

test('comparison rejects remote URLs, invalid ports and application inputs', async () => {
  for (const port of ['0', '65536', '8080@remote.example', 'https://remote.example']) {
    await assert.rejects(compare(port), /local port/)
  }
  const cli = spawnSync(process.execPath, ['lab.mjs', '--plan', 'private.json', '--compare-decisions', '8091'])
  assert.notEqual(cli.status, 0)
  assert.match(cli.stderr.toString(), /standalone fictional sample/)
})
