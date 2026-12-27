import { check, choice, expectation, id, list, record, scalar, text } from './definitions.mjs'
import { matches } from './journey-run.mjs'
import { tick } from './time.mjs'

function pointer(file, run, raw, table, index) {
  const link = raw.evidence
  const match =
    typeof link === 'string' &&
    /^run\.json#\/steps\/(\d+)(?:\/location|\/(?:facts|snapshots)\/[A-Za-z0-9_~%-]+)?$/.exec(link)
  if (match && run.steps[Number(match[1])]?.visitId === raw.visitId)
    return file + link.slice('run.json'.length)
  return file + '#/' + table + '/' + index
}

function reading(raw, rule, row, step, field, evidence) {
  const { name, value, source, at, type, unit, item, occurredAt, receivedAt, attempt = 1 } = raw
  const session = step.session ?? row.session
  check(raw.session === session, name, 'wrong session at ' + row.visitId)
  for (const key of ['actor', 'device', 'action'])
    check(raw[key] === row[key], name, 'wrong ' + key + ' at ' + row.visitId)
  check(type === rule.type, name, 'expected ' + rule.type)
  scalar(value, rule, name)
  choice(source, name + '.source', ['server', 'device', 'fixture'])
  if (item !== undefined) text(item, name + '.item')
  if (unit !== undefined) text(unit, name + '.unit')
  check(Number.isSafeInteger(attempt) && attempt > 0, name, 'requires a positive attempt')
  if (!Object.hasOwn(field, 'unit')) field.unit = unit
  check(
    field.unit === unit,
    name,
    'requires ' + (field.unit ?? 'no unit') + ', received ' + (unit ?? 'no unit')
  )
  const sample = tick(at)
  const received = receivedAt === undefined ? sample : tick(receivedAt)
  const occurred = occurredAt === undefined ? received : tick(occurredAt)
  check(occurred <= received && received <= sample, name, 'invalid occurrence or receipt time')
  const stale = sample < tick(step.at ?? row.at) || (step.completedAt && sample > tick(step.completedAt))
  return {
    name,
    value,
    type,
    unit,
    item,
    session,
    source,
    at,
    attempt,
    occurredAt,
    receivedAt,
    late: occurred < received,
    stale: !!stale,
    evidence
  }
}

function expected(row, plan, rules, fields) {
  for (const [name, wanted] of Object.entries(record(plan.expect ?? {}, row.visitId + '.expect'))) {
    check(Object.hasOwn(rules, name), row.visitId, 'unknown expectation ' + name)
    const actual = row.readings.find((r) => r.name === name && r.attempt === 1)
    const rule = rules[name]
    expectation(wanted, rule, name)
    if (typeof wanted !== 'object' || 'equals' in wanted) row['expected.' + name] = wanted.equals ?? wanted
    const passed = !!actual && !actual.stale && matches(actual.value, wanted)
    const previous = row.checks.find((c) => c.kind === 'expectation' && c.name === name)
    const result = previous ?? { kind: 'expectation', name }
    Object.assign(result, {
      expected: wanted,
      actual: actual?.value,
      unit: fields['observed.' + name].unit,
      evidence: actual?.evidence ?? previous?.evidence,
      passed: passed && previous?.passed !== false
    })
    if (!previous) row.checks.push(result)
    if (!actual) row.issues.push('Missing observation ' + name)
    if (!result.passed && row.attempted && row.status !== 'failed') row.status = actual ? 'failed' : 'missing'
  }
}

export function journeyReadings(plan, run, visits, ordered, fields, file) {
  const definitions = record(plan.observations, 'plan.observations')
  for (const [action, rules] of Object.entries(definitions)) {
    for (const [name, rule] of Object.entries(record(rules, action))) {
      choice(rule.type, name, ['string', 'number', 'integer', 'boolean'])
      const key = 'observed.' + name
      const field = (fields[key] ??= { type: rule.type })
      check(field.type === rule.type, name, 'conflicting observation types')
      if (rule.unit !== undefined) {
        text(rule.unit, name + '.unit')
        check(!field.unit || field.unit === rule.unit, name, 'conflicting observation units')
        field.unit = rule.unit
      }
      fields['expected.' + name] = field
    }
  }
  function visit(raw) {
    const entry = visits.get(String(raw.visitId))
    check(entry, 'run', 'unknown visit ' + raw.visitId)
    return entry
  }
  for (const [i, raw] of list(run.checks ?? [], 'run.checks', true).entries()) {
    const { row } = visit(raw)
    const { name, kind, passed, detail } = raw
    text(name, 'check.name')
    choice(kind, 'check.kind', ['action', 'expectation', 'capture'])
    scalar(passed, { type: 'boolean' }, name)
    if (detail !== undefined) text(detail, name + '.detail')
    row.checks.push({ name, kind, passed, detail, evidence: pointer(file, run, raw, 'checks', i) })
    if (!passed && row.status === 'passed') row.status = 'failed'
  }
  for (const [i, raw] of list(run.observations ?? [], 'run.observations', true).entries()) {
    const { row, attempts } = visit(raw)
    const step = attempts.get(raw.attempt ?? 1)?.step
    check(step, row.visitId, 'unknown attempt ' + (raw.attempt ?? 1))
    const { name } = raw
    id(name, 'observation')
    const rules = definitions[row.action]
    check(rules && Object.hasOwn(rules, name), row.visitId, 'unknown observation ' + name)
    const actual = reading(
      raw,
      rules[name],
      row,
      step,
      fields['observed.' + name],
      pointer(file, run, raw, 'observations', i)
    )
    const prior = row.readings.find((r) => r.name === name && r.attempt === actual.attempt)
    if (prior) {
      row.duplicates++
      if (prior.value !== actual.value || prior.item !== actual.item || prior.source !== actual.source) {
        row.status = 'failed'
        row.issues.push('Conflicting duplicate ' + name)
      }
      continue
    }
    if (actual.late) row.late = true
    if (actual.stale) {
      row.status = 'failed'
      row.issues.push('Stale sample ' + name)
    }
    if (actual.attempt === 1 && !actual.stale) row['observed.' + name] = actual.value
    row.readings.push(actual)
  }
  const histories = new Map()
  for (const { row, plan: event, step } of ordered) {
    if (event.capture) {
      id(event.capture.point, 'capture.point')
      choice(event.capture.timing, 'capture.timing', ['immediate', 'deferred', 'disabled'])
      for (const key of ['point', 'timing']) {
        row['capture.' + key] = event.capture[key]
        fields['capture.' + key] = { type: 'string' }
      }
      for (const key of ['status', 'screen', 'at', 'observedAt']) {
        const value = step?.location?.[key]
        if (value === undefined) continue
        if (key === 'status') choice(value, 'location.status',
          ['disabled', 'server-only', 'unavailable', 'mismatch', 'captured', 'deferred'])
        if (key === 'screen') {
          id(value, 'location.screen')
          check(event.screen === value, row.visitId, 'wrong screen')
        }
        row['location.' + key] = ['observedAt', 'at'].includes(key) ? new Date(tick(value)).toISOString() : value
        fields['location.' + key] = { type: 'string' }
      }
    }
    const rules = definitions[row.action]
    check(rules, row.visitId, 'undeclared action ' + row.action)
    row.readings.sort((a, b) => a.attempt - b.attempt || tick(a.at) - tick(b.at))
    const items = new Set(row.readings.map((r) => r.item).filter(Boolean))
    if (row.item && [...items].some((item) => item !== row.item)) throw Error('Wrong item at ' + row.visitId)
    if (items.size === 1) row.item ??= [...items][0]
    if (items.size > 1) row.issues.push('Multiple items, no visit-level item match')
    if (
      step &&
      Object.keys(rules).length &&
      !row.readings.some((r) => r.source === row.source && r.attempt === 1)
    ) {
      row.issues.push('Missing ' + row.source + ' observation')
      if (row.status === 'passed') row.status = 'missing'
    }
    if (row.item) {
      const key = JSON.stringify([row.actor, row.item, row.device])
      if (!histories.has(key)) histories.set(key, [])
      const history = histories.get(key)
      if (row.attempted) history.push(row)
      for (const sample of row.readings) {
        if (sample.late)
          sample.originVisitId = history.findLast((r) => tick(r.at) <= tick(sample.occurredAt))?.visitId
      }
    }
    expected(row, event, rules, fields)
  }
}
