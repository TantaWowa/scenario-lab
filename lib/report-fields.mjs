import { check, choice, id, list, names, record, scalar, text } from './definitions.mjs'
import { tick } from './time.mjs'

function pathKeys(value, path) {
  text(value, path)
  const keys = value.split('.')
  for (const key of keys) {
    if (!/^\d+$/.test(key)) id(key, path + ' field ' + key)
  }
  return keys
}

function readField(source, keys) {
  for (const key of keys) {
    if (source === null || typeof source !== 'object' || !Object.hasOwn(source, key)) return
    source = Object.getOwnPropertyDescriptor(source, key).value
  }
  return source
}

export function projection(definitions, path, fields = {}, roots) {
  const columns = []
  for (const [key, config] of Object.entries(record(definitions, path))) {
    const label = path + '.' + key
    const reserved = ['history', 'readings', 'checks', 'issues', 'evidence', 'planEvidence', 'index']
    check(!Object.hasOwn(fields, key) && !reserved.includes(key), label, 'is already a built-in field')
    record(config, label, ['path', 'type', 'unit', 'required'])
    const { type, unit, required } = config
    const keys = pathKeys(config.path, label + '.path')
    if (roots) choice(keys[0], label + '.path', roots)
    choice(type, label + '.type', ['number', 'integer', 'boolean', 'string', 'tags'])
    if ('required' in config) scalar(required, { type: 'boolean' }, label + '.required')
    if (unit !== undefined) {
      text(unit, label + '.unit')
      check(['number', 'integer'].includes(type), label + '.unit', 'requires a numeric field')
    }
    fields[key] = { type, unit, origin: roots && keys[0] }
    columns.push({ key, keys, label, required })
  }
  return (source) => {
    const data = {}
    for (const { key, keys, label, required } of columns) {
      const value = readField(source, keys)
      if (value == null) {
        check(!required, label, 'missing required ' + keys.join('.'))
        continue
      }
      if (fields[key].type === 'tags') names(value, label, undefined, true)
      else scalar(value, fields[key], label)
      data[key] = value
    }
    return data
  }
}

export function inputPaths(input) {
  const defaults = {
    plan: 'events',
    run: 'steps',
    id: 'visitId',
    actor: 'actor',
    item: 'item',
    device: 'device',
    session: 'session',
    at: 'at',
    action: 'action',
    source: 'source',
    status: 'passed',
    attempt: 'attempt',
    retry: 'retry',
    attempted: 'attempted',
    error: 'error',
    evidence: 'evidence'
  }
  const { server = ['server'], ...paths } = record(input, 'input', [...Object.keys(defaults), 'server'])
  names(server, 'input.server')
  const keys = Object.fromEntries(
    Object.entries({ ...defaults, ...paths }).map(([key, value]) => [key, pathKeys(value, 'input.' + key)])
  )
  return { server, keys, get: (row, key) => readField(row, keys[key]) }
}

export function typed(keys, type = 'string') {
  return Object.fromEntries(keys.split(' ').map((key) => [key, { type }]))
}

function eventTime(event, keys, visit) {
  const get = (key) => keys[key] && readField(event, keys[key])
  const at = get('at') ?? visit.at
  const time = tick(at)
  let receivedAt = get('receivedAt')
  const delay = get('delayMs')
  if (delay != null) {
    check(Number.isFinite(delay), 'delayMs', 'requires a finite number')
    receivedAt = new Date(time + delay).toISOString()
  }
  const received = receivedAt == null ? time : tick(receivedAt)
  const late = get('late') ?? (time < tick(visit.at) || received > time)
  scalar(late, { type: 'boolean' }, 'late')
  return { at, receivedAt, late }
}

function rootRecords(source, definition, path) {
  record(definition, path, ['path', 'fields', 'entries'])
  if ('entries' in definition) scalar(definition.entries, { type: 'boolean' }, path + '.entries')
  const fields = {}
  const project = projection(definition.fields, path + '.fields', fields)
  if (source == null) return { fields, rows: [] }
  if (definition.entries) {
    check(typeof source === 'object' && !Array.isArray(source), path, 'requires a keyed object')
    const rows = Object.entries(source).map(([key, value]) => project({ key, value }))
    return { fields, rows }
  }
  return { fields, rows: list(source, definition.path, true).map(project) }
}

export function collections(config, visits, tables, documents) {
  for (const [name, definition] of Object.entries(record(config, 'collections'))) {
    const path = 'collections.' + name
    check(!Object.hasOwn(tables, name), path, 'is a built-in table')
    record(definition, path)
    const location = pathKeys(definition.path, path + '.path')
    if (['plan', 'run'].includes(location[0])) {
      tables[name] = rootRecords(readField(documents, location), definition, path)
      continue
    }
    record(definition, path, [
      'path',
      'fields',
      'key',
      'at',
      'receivedAt',
      'delayMs',
      'late',
      'actor',
      'item'
    ])
    const { fields: columns, ...paths } = definition
    const keys = Object.fromEntries(
      Object.entries(paths).map(([key, value]) => [key, pathKeys(value, path + '.' + key)])
    )
    check(keys.path, path, 'needs a path')
    choice(keys.path[0], path + '.path', ['event', 'step', 'plan', 'run'])
    check(!(keys.receivedAt && keys.delayMs), path, 'choose receivedAt or delayMs')
    const fields = {
      ...typed('visitId actor device session item action source at receivedAt originVisitId'),
      ...typed('late', 'boolean')
    }
    const project = projection(columns, path + '.fields', fields)
    const rows = []
    tables[name] = { fields, rows }
    const seen = new Map()
    const histories = new Map()
    for (const { row, plan, step } of visits) {
      const { visitId, actor, device, session, item, action, source } = row
      const channel = JSON.stringify([actor, item, device])
      if (!histories.has(channel)) histories.set(channel, [])
      const history = histories.get(channel)
      if (row.attempted) history.push(row)
      const data = readField({ event: plan, step }, keys.path)
      if (data == null) continue
      for (const [index, event] of (Array.isArray(data) ? data : [data]).entries()) {
        check(event && typeof event === 'object' && !Array.isArray(event), path, 'must select records')
        for (const field of ['actor', 'item']) {
          if (keys[field] || Object.hasOwn(event, field))
            check(
              readField(event, keys[field] ?? [field]) === row[field],
              path,
              'wrong ' + field + ' at ' + visitId
            )
        }
        const { at, receivedAt, late } = eventTime(event, keys, row)
        let origin = row
        if (late) origin = item && history.findLast((v) => tick(v.at) <= tick(at))
        const projected = project(event)
        const observation = {
          visitId,
          actor,
          device,
          session,
          item,
          action,
          source,
          at,
          receivedAt,
          late,
          originVisitId: origin?.visitId,
          index,
          ...projected
        }
        if (keys.key) {
          const key = readField(event, keys.key)
          check(
            Number.isSafeInteger(key) || (typeof key === 'string' && !!key.trim()),
            path,
            'missing record key'
          )
          const identity = JSON.stringify([actor, item, key])
          if (seen.has(identity)) {
            row.duplicates++
            const first = seen.get(identity)
            if (first !== JSON.stringify([at, projected])) {
              row.status = 'failed'
              row.issues.push('Conflicting duplicate in ' + name)
            }
            continue
          }
          seen.set(identity, JSON.stringify([at, projected]))
        }
        if (late) row.late = true
        rows.push(observation)
      }
    }
    rows.sort((a, b) => tick(a.at) - tick(b.at))
  }
}

export function mediaFile(file) {
  return typeof file === 'string' &&
    /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(png|jpe?g|webp|mp4|webm)$/i.test(file)
}

export function media(files, path) {
  if (files == null) return []
  return list(files, path, true)
    .filter((file) => file?.redacted === true)
    .map(({ file, start, end }) => {
      check(mediaFile(file), path, 'requires a relative media file')
      if (start !== undefined || end !== undefined)
        check(
          /\.(mp4|webm)$/i.test(file) && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start,
          path,
          'requires a valid clip range in seconds'
        )
      return { file, redacted: true, start, end }
    })
}
