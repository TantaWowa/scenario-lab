import { check, choice, id, list, names, record, scalar, text } from './definitions.mjs'
import { tick } from './time.mjs'

const numeric = ({ type }) => ['number', 'integer'].includes(type)
const usable = (value) => value !== null && value !== undefined

function field(fields, key, path) {
  text(key, path)
  if (!Object.hasOwn(fields, key))
    throw Error(path + ' unknown field ' + key + '. Choose from ' + Object.keys(fields).join(', '))
  return fields[key]
}

function condition(filter, fields, path) {
  record(filter, path, ['field', 'op', 'value', 'unit'])
  const { field: key, op, value, unit } = filter
  const rule = field(fields, key, path)
  const options = ['present', 'missing', 'eq', 'ne', 'in', 'notIn']
  if (numeric(rule)) options.push('gt', 'gte', 'lt', 'lte')
  if (rule.type === 'tags') options.splice(2, 4, 'contains')
  choice(op, path + '.op', options)
  if (unit !== undefined) check(unit === rule.unit, path, key + ' requires ' + (rule.unit ?? 'no unit'))
  if (op === 'present' || op === 'missing') {
    check(!('value' in filter), path, 'does not need a value')
    return (row) => usable(row[key]) === (op === 'present')
  }
  const values = ['in', 'notIn'].includes(op) ? list(value, path + '.value') : [value]
  for (const entry of values) {
    if (op === 'contains') text(entry, path + '.value')
    else scalar(entry, rule, path + '.value')
  }
  const test = {
    eq: (v) => v === value,
    ne: (v) => v !== value,
    in: (v) => values.includes(v),
    notIn: (v) => !values.includes(v),
    gt: (v) => v > value,
    gte: (v) => v >= value,
    lt: (v) => v < value,
    lte: (v) => v <= value,
    contains: (v) => v.includes(value)
  }[op]
  return (row) => usable(row[key]) && test(row[key])
}

function where(filters = [], fields, path) {
  const tests = list(filters, path, true).map((filter, i) => condition(filter, fields, path + '[' + i + ']'))
  return (row) => tests.every((test) => test(row))
}

function comparison(config, fields, path) {
  const { expected, actual, tolerance = 0 } = config
  const left = field(fields, expected, path + '.expected')
  const right = field(fields, actual, path + '.actual')
  const numbers = numeric(left) && numeric(right)
  check(
    numbers || (left.type === right.type && left.type !== 'tags'),
    path,
    'requires compatible scalar fields'
  )
  check(
    left.unit === right.unit,
    path,
    expected +
      ' (' +
      (left.unit ?? 'unitless') +
      ') and ' +
      actual +
      ' (' +
      (right.unit ?? 'unitless') +
      ') have incompatible units'
  )
  check(
    !('tolerance' in config) || (numbers && Number.isFinite(tolerance) && tolerance >= 0),
    path + '.tolerance',
    'requires numeric fields and a nonnegative tolerance'
  )
  return (row, prior = row) => {
    const a = prior[expected]
    const b = row[actual]
    const missing = !usable(a) || !usable(b)
    const passed = !missing && (numbers ? Math.abs(a - b) <= tolerance : a === b)
    return {
      expected: a,
      actual: b,
      unit: left.unit,
      tolerance: numbers ? tolerance : undefined,
      missing,
      passed
    }
  }
}

export function visitChecks(checks, { fields, rows }, imported) {
  for (const [name, config] of Object.entries(record(checks, 'checks'))) {
    const path = 'checks.' + name
    record(config, path, ['filters', 'expected', 'actual', 'tolerance'])
    const selected = where(config.filters, fields, path + '.filters')
    const compare = comparison(config, fields, path)
    check(
      config.actual.startsWith('observed.') || (imported && fields[config.actual].origin === 'step'),
      path + '.actual',
      'needs an observed field from the recorded step'
    )
    for (const row of rows) {
      if (!selected(row)) continue
      const check = compare(row)
      row.checks.push({ kind: 'comparison', name, ...check, evidence: row.history[0]?.evidence })
      if (!check.passed && row.attempted && row.status !== 'failed')
        row.status = check.missing ? 'missing' : 'failed'
    }
  }
}

function periodKey(at, period) {
  const date = new Date(tick(at))
  if (period === 'week') date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, { hour: 13, day: 10, week: 10, month: 7 }[period])
}

function aggregateRows(group, rows, aggregate, measure) {
  if (aggregate === 'count') return group.rows.length
  const values = group.rows.map((i) => rows[i][measure]).filter(usable)
  group.missing = group.rows.length - values.length
  if (!values.length) return null
  if (aggregate === 'distinct') return new Set(values).size
  if (aggregate === 'min') return values.reduce((a, b) => Math.min(a, b))
  if (aggregate === 'max') return values.reduce((a, b) => Math.max(a, b))
  const sum = values.reduce((a, b) => a + b, 0)
  return aggregate === 'average' ? sum / values.length : sum
}

function groupRows(config, { fields, rows }, path) {
  const { kind, filters, groupBy = [], period = 'day', change, matchBy = [], measure } = config
  const paired = kind === 'transition'
  const trend = kind === 'trend'
  const aggregate = config.aggregate ?? (measure === undefined ? 'count' : 'sum')
  choice(aggregate, path + '.aggregate', ['count', 'distinct', 'sum', 'average', 'min', 'max'])
  check(
    aggregate === 'count' ? !('measure' in config) : !!measure,
    path,
    'count takes no measure and other aggregates require a measure'
  )
  const rule = measure && field(fields, measure, path + '.measure')
  if (rule)
    check(
      aggregate === 'distinct' ? rule.type !== 'tags' : numeric(rule),
      path,
      measure + ' needs a numeric field'
    )
  const compare =
    kind === 'comparison' || (paired && ['actual', 'expected', 'tolerance'].some((k) => k in config))
      ? comparison(config, fields, path)
      : null
  if (trend) {
    field(fields, 'at', path)
    choice(period, path + '.period', ['hour', 'day', 'week', 'month'])
  }

  const available = { ...fields }
  const keys = ['actor', 'item']
  if (paired) {
    for (const [key, entry] of Object.entries(fields)) available['previous.' + key] = entry
    names(matchBy, path + '.matchBy', undefined, true)
    keys.push(...matchBy)
    for (const key of keys) field(fields, key, path + '.matchBy')
    if (change !== undefined) field(fields, change, path + '.change')
  }
  names(groupBy, path + '.groupBy', undefined, kind !== 'breakdown')
  for (const key of groupBy) field(available, key, path + '.groupBy')
  const sequence = where(config.sequence, fields, path + '.sequence')
  const selected = where(filters, available, path + '.filters')
  const groups = new Map()
  const last = new Map()
  function group(by) {
    const key = JSON.stringify(by)
    if (!groups.has(key)) {
      const value = { by, rows: [], missing: 0 }
      if (paired) value.previous = []
      if (compare) Object.assign(value, { passed: 0, failed: 0, comparisons: [] })
      groups.set(key, value)
    }
    return groups.get(key)
  }

  if (!groupBy.length && !trend) group({})
  for (const [i, row] of rows.entries()) {
    let prior
    let values = row
    if (paired) {
      if (row.attempted === false || !sequence(row) || keys.some((k) => !usable(row[k]))) continue
      const key = JSON.stringify(keys.map((k) => row[k]))
      prior = last.get(key)
      last.set(key, i)
      if (prior === undefined) continue
      const previous = rows[prior]
      if (change && (!usable(row[change]) || !usable(previous[change]) || previous[change] === row[change]))
        continue
      values = { ...row }
      for (const key of Object.keys(fields)) values['previous.' + key] = previous[key]
    }
    if (!selected(values)) continue
    const by = Object.fromEntries(groupBy.map((key) => [key, values[key] ?? null]))
    if (trend) by.period = periodKey(row.at, period)
    const result = group(by)
    result.rows.push(i)
    if (paired) result.previous.push(prior)
    if (compare) {
      const reading = compare(row, rows[prior])
      result.comparisons.push(reading)
      result[reading.missing ? 'missing' : reading.passed ? 'passed' : 'failed']++
    }
  }
  for (const group of groups.values()) {
    if (kind === 'timeline') {
      for (const index of group.rows) tick(rows[index].at)
      group.rows.sort((a, b) => tick(rows[a].at) - tick(rows[b].at))
    }
    group.value = aggregateRows(group, rows, aggregate, measure)
    if (rule?.unit && aggregate !== 'distinct') group.unit = rule.unit
  }
  return [...groups.values()]
}

function countSources(sources, tables, path) {
  const seen = new Set()
  const parts = list(sources, path).map((source, i) => {
    const label = path + '[' + i + ']'
    record(source, label, ['table', 'filters'])
    choice(source.table, label + '.table', Object.keys(tables))
    const { rows, fields } = tables[source.table]
    const selected = where(source.filters, fields, label + '.filters')
    const indices = []
    for (const [index, row] of rows.entries()) {
      if (seen.has(row) || !selected(row)) continue
      seen.add(row)
      indices.push(index)
    }
    return { table: source.table, rows: indices, value: indices.length }
  })
  return { by: {}, sources: parts, value: parts.reduce((sum, part) => sum + part.value, 0), missing: 0 }
}

export function reportLayout({ views = [], sections }, tables) {
  const used = new Set()
  const results = list(views, 'views', true).map((config, i) => {
    const path = 'views[' + i + ']'
    record(config, path)
    const { kind, table = kind === 'evidence' ? 'evidence' : 'visits' } = config
    const options = {
      count: ['sources'],
      total: ['measure', 'aggregate'],
      breakdown: ['measure', 'aggregate'],
      trend: ['measure', 'aggregate', 'period'],
      comparison: ['expected', 'actual', 'tolerance'],
      transition: ['matchBy', 'change', 'sequence', 'expected', 'actual', 'tolerance'],
      timeline: [],
      evidence: []
    }
    choice(kind, path + '.kind', Object.keys(options))
    record(config, path, ['id', 'title', 'kind', 'table', 'groupBy', 'filters', ...options[kind]])
    id(config.id, path + '.id')
    check(!used.has(config.id), path, 'duplicate view ' + config.id)
    used.add(config.id)
    if ('title' in config) text(config.title, path + '.title')
    if ('sources' in config) {
      record(config, path, ['id', 'title', 'kind', 'sources'])
      return { ...config, groups: [countSources(config.sources, tables, path + '.sources')] }
    }
    if (kind === 'total') text(config.measure, path + '.measure')
    choice(table, path + '.table', Object.keys(tables))
    if (kind === 'timeline' || kind === 'evidence') {
      record(config, path, ['id', 'title', 'kind', 'table', 'filters'])
      if (kind === 'evidence') choice(table, path + '.table', ['evidence'])
      else field(tables[table].fields, 'at', path)
    }
    return { ...config, table, groups: groupRows(config, tables[table], path) }
  })
  if (sections === undefined) return { views: results }
  for (const [i, section] of list(sections, 'sections').entries()) {
    const path = 'sections[' + i + ']'
    record(section, path, ['title', 'views'])
    text(section.title, path + '.title')
    for (const key of list(section.views, path + '.views', true)) {
      id(key, path + '.views')
      check(used.delete(key), path, 'unknown or repeated view ' + key)
    }
  }
  check(!used.size, 'sections', 'assign every view to a section. Unassigned: ' + [...used].join(', '))
  return { views: results, sections }
}
