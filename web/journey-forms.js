'use strict'

const routes = [['server-only', 'Server only'], ['client+server', 'Client + server'], ['hybrid', 'Hybrid']]
const idHint = 'Use a new ID starting with a letter, then letters, numbers, underscores or dashes.'
const keys = Object.keys
const choices = (entries) => Object.entries(entries).map(([id, row]) => [id, row.title ?? id])

function checkId(id, existing) {
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id) || id in Object.prototype || Object.hasOwn(existing, id))
    throw Error(idHint)
}

function editDialog(title, fields, apply, remove) {
  const dialog = $('editor')
  const trigger = document.activeElement.dataset
  const updates = new Map()
  function bind(fn) {
    const key = 'input-' + updates.size
    updates.set(key, fn)
    return key
  }
  function input(label, row, key, type = 'text', attrs = 'required', wide = false) {
    const name = bind((el) => {
      if (!el.value) delete row[key]
      else row[key] = type === 'number' ? el.valueAsNumber : el.value
    })
    return field(esc(label), name, row[key], type, attrs, wide)
  }
  function pick(label, row, key, options, change) {
    const name = bind((el) => {
      const value = options[el.selectedIndex][0]
      if (value === '') delete row[key]
      else row[key] = value
      if (change) {
        change()
        draw(name)
      }
    })
    return select(esc(label), name, row[key], options)
  }
  function checks(label, row, key, options) {
    if (!options.length) return ''
    const items = options.map(value => {
      const name = bind((el) => {
        const values = new Set(row[key])
        if (el.checked) values.add(value)
        else values.delete(value)
        row[key] = [...values]
      })
      return '<label><input type="checkbox" name="' + name + '"' +
        (row[key]?.includes(value) ? ' checked' : '') + '>' + esc(value) + '</label>'
    })
    return '<fieldset class="span choices"><legend>' + esc(label) + '</legend>' + items.join('') + '</fieldset>'
  }
  function draw(focus) {
    updates.clear()
    $('fields').innerHTML = fields({ input, pick, checks })
    if (focus) $('edit').elements.namedItem(focus)?.focus()
  }
  dialog.onclose = () => {
    if (!dialog.open) $('fields').replaceChildren()
  }
  $('editor-title').textContent = title
  $('issue').textContent = ''
  $('remove').hidden = !remove
  $('cancel').onclick = $('dismiss').onclick = () => dialog.close()
  $('fields').oninput = ({ target }) => updates.get(target.name)?.(target)
  $('edit').onsubmit = event => {
    event.preventDefault()
    finish(apply)
  }
  $('remove').onclick = () => finish(remove)
  async function finish(commit) {
    $('edit').inert = true
    try {
      await commit()
    } catch (error) {
      $('issue').textContent = error.message
      return
    } finally {
      $('edit').inert = false
    }
    dialog.close()
    render()
    await preview()
    if (document.activeElement === document.body) {
      const target = [...document.querySelectorAll('[data-command]')].find(el =>
        el.dataset.command === trigger.command && el.dataset.arg === trigger.arg)
      const fallback = document.querySelector('nav [aria-pressed=true]')
      ;(target ?? fallback).focus()
    }
  }
  draw()
  dialog.showModal()
}

function editPersona(mode) {
  const people = definitions.personas
  const existing = mode === 'edit'
  const person = mode === 'new'
    ? { devices: [], habits: [], interests: [], route: 'hybrid' }
    : structuredClone(people[persona])
  const draft = { id: existing ? persona : '', topics: person.interests.join(', ') }
  const title = existing ? 'Edit ' + persona : mode === 'new' ? 'New persona' : 'Duplicate ' + persona
  const goals = [...new Set(Object.values(people).map(p => p.goal))]
  const inUse = Object.values(definitions.scenarios).some(s => Object.values(s.actors).some(a => a.persona === persona))
  editDialog(title, ({ input, pick, checks }) =>
    (existing ? '' : input('Persona ID', draft, 'id', 'text', 'required', true)) +
    input('Goal', person, 'goal', 'text', 'required list="goals"', true) +
    '<datalist id="goals">' + goals.map(g => '<option value="' + esc(g) + '"></option>').join('') + '</datalist>' +
    input('Interests, comma separated', draft, 'topics', 'text', '') +
    pick('Default route', person, 'route', routes) +
    checks('Devices', person, 'devices', capabilities.devices), () => {
    if (!existing) checkId(draft.id, people)
    if (!person.devices.length) throw Error('Choose at least one device.')
    if (draft.topics !== person.interests.join(', ')) person.interests = csvList(draft.topics ?? '')
    people[draft.id] = person
    persona = draft.id
  }, existing && !inUse && (() => {
    delete people[persona]
    persona = keys(people)[0]
  }))
}

function generatePersonas() {
  const options = { source: persona, count: 3, seed: plan?.seed ?? 316 }
  editDialog('Generate personas', ({ input, pick }) =>
    pick('Based on', options, 'source', opts(keys(definitions.personas))) +
    input('Variations', options, 'count', 'number', 'required min="1" max="100"') +
    input('Seed', options, 'seed', 'number', 'required min="1" max="4294967295"') +
    '<p class="span">Keep the goal and devices. Sample an interest and vary the timing and frequency of each routine.</p>',
    async () => {
      const generated = await post('generate', options)
      Object.assign(definitions.personas, generated)
      persona = keys(generated)[0]
    })
}

function editActor(alias) {
  const cast = definitions.scenarios[scenario].actors
  const actor = structuredClone(cast[alias] ?? { persona, role: capabilities.roles[0] })
  const draft = { id: alias }
  const used = definitions.scenarios[scenario].events.some(e => e.actor === alias) ||
    Object.values(definitions.campaigns).some(c => c.scenarios.some(entry =>
      entry.scenario === scenario && entry.bind?.[alias]))
  editDialog(alias ? 'Edit participant · ' + alias : 'Add participant', ({ input, pick }) =>
    (alias ? '' : input('Participant ID', draft, 'id')) +
    input('Display name', actor, 'name', 'text', '') +
    pick('Persona', actor, 'persona', opts(keys(definitions.personas))) +
    pick('Role', actor, 'role', opts(capabilities.roles)), () => {
    if (!alias) checkId(draft.id, cast)
    cast[draft.id] = actor
  }, alias && !used && keys(cast).length > 1 && (() => {
    delete cast[alias]
  }))
}

function editDefinition(kind, mode) {
  const isCampaign = kind === 'campaign'
  const table = definitions[kind + 's']
  const key = isCampaign ? campaign : scenario
  const draft = { id: mode === 'edit' ? key : '' }
  const length = definitions.scenarios[scenario].events.reduce((last, e) => Math.max(last, e.day), 1)
  const row = mode !== 'new' ? structuredClone(table[key]) : isCampaign
    ? { startDate: '2027-01-01', days: length, seed: 316, scenarios: [{ scenario, day: 1 }] }
    : { actors: { participant: { persona, role: capabilities.roles[0] } }, events: [] }
  const title = { edit: 'Edit', new: 'New', copy: 'Duplicate' }[mode] + ' ' + kind
  editDialog(title, ({ input, pick }) =>
    (mode === 'edit' ? '' : input('ID', draft, 'id', 'text', 'required', true)) +
    input('Title', row, 'title', 'text', 'required', true) +
    (isCampaign
      ? input('Start date', row, 'startDate', 'date') + input('Days', row, 'days', 'number', 'required min="1" max="3660"') +
        input('Seed', row, 'seed', 'number', 'required min="1" max="4294967295"')
      : mode === 'new' ? pick('First persona', row.actors.participant, 'persona', opts(keys(definitions.personas))) +
        pick('Role', row.actors.participant, 'role', opts(capabilities.roles)) : ''), () => {
    if (mode !== 'edit') checkId(draft.id, table)
    table[draft.id] = row
    choose(kind, draft.id)
  })
}

function editEntry(index) {
  const items = definitions.campaigns[campaign].scenarios
  const entry = structuredClone(items[index] ?? { scenario, day: 1 })
  entry.bind ??= {}
  editDialog('Schedule a scenario', ({ input, pick }) =>
    pick('Scenario', entry, 'scenario', choices(definitions.scenarios), () => { entry.bind = {} }) +
    input('First day', entry, 'day', 'number', 'required min="1"') +
    '<p class="span">Share a participant across scenarios with the same ID, persona and role. Leave blank to use the original ID.</p>' +
    keys(definitions.scenarios[entry.scenario].actors).map(id => input('Campaign ID for ' + id, entry.bind, id, 'text', '')).join(''),
    () => {
      if (!keys(entry.bind).length) delete entry.bind
      items[index] = entry
    }, items[index] && items.length > 1 && (() => items.splice(index, 1)))
}

function scalarField({ pick, input }, key, rule, target, required) {
  const options = rule.choices ?? (rule.type === 'boolean' ? [true, false] : null)
  if (options) {
    if (required && !(key in target)) target[key] = options[0]
    const items = opts(options)
    if (!required) items.unshift(['', 'Unused'])
    return pick(key, target, key, items)
  }
  const attrs = [
    required ? 'required' : '',
    rule.min != null ? 'min="' + rule.min + '"' : '',
    rule.max != null ? 'max="' + rule.max + '"' : '',
    rule.type === 'number' ? 'step="any"' : ''
  ]
  return input(key, target, key, rule.type === 'string' ? 'text' : 'number', attrs.join(' '))
}

function expectations(form, rules, draft) {
  return Object.entries(rules ?? {}).map(([name, rule]) => {
    const compare = [['', 'Do not check'], ['equal', 'Equals'], ['not', 'Does not equal']]
    if (['integer', 'number'].includes(rule.type)) compare.push(['within', 'Within tolerance'])
    const html = form.pick('Check ' + name, draft.operators, name, compare, () => {})
    const mode = draft.operators[name]
    if (!mode) return html
    return html + scalarField(form, name, rule, draft.values, true) + (mode === 'within'
      ? form.input('Tolerance for ' + name, draft.tolerance, name, 'number', 'required step="any" min="0"')
      : '')
  }).join('')
}

function captureFields(pick, row, action, draft) {
  const points = Object.entries(action.points ?? {}).filter(([, screen]) =>
    (capabilities.destinations[screen].devices ?? capabilities.devices).includes(row.device))
  if (!points.some(([point]) => point === draft.point)) {
    delete draft.point
    delete row.capture
  }
  if (!points.length) return ''
  return '<div class="span overline">Screenshot</div>' +
    pick('Capture point', draft, 'point', [['', 'None'], ...points.map(([point, screen]) =>
      [point, point + ' · ' + screen])], () => {
      if (draft.point) row.capture = { point: draft.point, timing: row.capture?.timing ?? 'deferred' }
      else delete row.capture
    }) +
    (row.capture ? pick('Capture timing', row.capture, 'timing', [
      ['deferred', 'Deferred · record location'], ['immediate', 'Immediate · take screenshot'], ['disabled', 'Disabled']
    ]) : '') +
    (row.route === 'server-only' && row.capture ? '<p class="span">Server-only visits have no screen to capture.</p>' : '')
}

function editVisit({ scenarioId, personaId, index }) {
  const scenario = definitions.scenarios[scenarioId]
  const required = scenarioId !== undefined
  const visits = required ? scenario.events : definitions.personas[personaId].habits
  const row = structuredClone(visits[index] ?? (required
    ? { day: 1, actor: keys(scenario.actors)[0], time: '12:00' }
    : { time: '12:00', chance: 0.5 }))
  const draft = { operators: {}, values: {}, tolerance: {}, point: row.capture?.point }
  for (const [key, value] of Object.entries(row.expect ?? {})) {
    draft.operators[key] = typeof value !== 'object' ? 'equal' : 'not' in value ? 'not' : 'within'
    draft.values[key] = value.equals ?? value.not ?? value
    draft.tolerance[key] = value.tolerance
  }
  function reset() {
    row.params = {}
    delete row.captures
    delete row.capture
    delete draft.point
    draft.operators = {}
    draft.values = {}
    draft.tolerance = {}
  }
  function fields(form) {
    const { input, pick, checks } = form
    const actor = required && scenario.actors[row.actor]
    const person = definitions.personas[personaId ?? actor.persona]
    const roles = required ? [actor.role] : Object.values(definitions.scenarios)
      .flatMap(s => Object.values(s.actors).filter(a => a.persona === personaId).map(a => a.role))
    const allowed = Object.entries(capabilities.actions).filter(([, action]) =>
      (!action.roles || roles.every(role => action.roles.includes(role))) &&
      person.devices.some(device => !action.devices || action.devices.includes(device))
    ).map(([key]) => key)
    const main = required
      ? input('Step ID', row, 'id') +
        pick('Participant', row, 'actor', opts(keys(scenario.actors)), () => {}) +
        input('Day', row, 'day', 'number', 'required min="1" max="3660"')
      : input('Daily chance · 0 to 1', row, 'chance', 'number', 'required min="0" max="1" step="any"') +
        input('Weekend override', row, 'weekendChance', 'number', 'min="0" max="1" step="any"')
    if (!allowed.length) {
      delete row.action
      return main + '<p class="span">Choose a participant with a supported device and role.</p>'
    }
    if (!allowed.includes(row.action)) {
      row.action = allowed[0]
      reset()
    }
    const action = capabilities.actions[row.action]
    const devices = person.devices.filter(key => !action.devices || action.devices.includes(key))
    if (!devices.includes(row.device)) row.device = devices[0]
    const paths = action.routes?.length === 1 ? routes.filter(([key]) => key === action.routes[0]) :
      [['', 'Use default'], ...routes]
    if (paths.length === 1) row.route = paths[0][0]
    row.params ??= {}
    return main + input('Time · UTC', row, 'time', 'time') +
      pick('Action', row, 'action', opts(allowed), reset) +
      pick('Device', row, 'device', opts(devices), () => {}) +
      pick('Route', row, 'route', paths, () => {}) +
      Object.entries(action.parameters ?? {}).map(([key, rule]) =>
        scalarField(form, key, rule, row.params, rule.required)).join('') +
      (required ? checks('Requires earlier steps', row, 'dependsOn', visits.slice(0, index).map(v => v.id)) +
        '<div class="span overline">Checks and evidence</div>' +
        expectations(form, action.observations, draft) + checks('State snapshots', row, 'captures', action.captures ?? []) +
        captureFields(pick, row, action, draft) : '')
  }
  const title = (visits[index] ? 'Edit ' : 'Add ') + (required ? 'required step' : 'routine')
  editDialog(title, fields, () => {
    if (!row.action) throw Error('This participant has no available action.')
    if (required) {
      const original = visits[index]?.id
      if (row.id !== original) {
        checkId(row.id, Object.fromEntries(visits.map(v => [v.id, v])))
        for (const step of visits)
          if (step.dependsOn) step.dependsOn = step.dependsOn.map(id => id === original ? row.id : id)
      }
      delete row.expect
      for (const [key, mode] of Object.entries(draft.operators)) {
        const value = draft.values[key]
        row.expect ??= {}
        row.expect[key] = mode === 'equal' ? value : mode === 'not' ? { not: value } :
          { equals: value, tolerance: draft.tolerance[key] }
      }
    }
    if (!keys(row.params).length) delete row.params
    visits[index] = row
  }, visits[index] && (() => {
    if (required && visits.some(event => event.dependsOn?.includes(visits[index].id)))
      throw Error('Remove this prerequisite from later steps first.')
    visits.splice(index, 1)
  }))
}
