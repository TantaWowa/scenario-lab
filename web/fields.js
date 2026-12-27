'use strict'
const $ = (id) => document.getElementById(id)
const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const number = (v) => (v ?? 0).toLocaleString('en-US')
const opts = (items) => items.map((k) => [k, k])
const select = (
  label,
  name,
  value,
  options,
  wide = false
) => `<label class="${wide ? 'span' : ''}">${label}<select name="${name}">
  ${options.map(([k, v]) => `<option value="${esc(k)}"${String(value ?? '') === String(k) ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`
const field = (label, name, value, type = 'text', attrs = '', wide = false) =>
  `<label class="${wide ? 'span' : ''}">${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`
const textField = (label, name, value, required = false) =>
  field(label, name, value, 'text', required ? 'required' : '', true)
const num = (label, name, value, min, max, required = true) =>
  field(label, name, value, 'number', `min="${min}" max="${max}" ${required ? 'required' : ''}`)
const csvList = (v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
const dateAt = (day) => new Date(Date.parse(plan.startDate) + (day - 1) * 864e5).toISOString().slice(0, 10)
const dayAt = (date) => 1 + (Date.parse(date) - Date.parse(plan.startDate)) / 864e5
const pretty = (day) =>
  day
    ? new Date(dateAt(day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    : 'Any day'
const actor = (id) => plan.scenario.players.find((p) => p.id === id)
const mediaName = (id) => plan.scenario.catalog.find((c) => c.id === id)?.title
const userOptions = (role) =>
  plan.scenario.players.filter((p) => !role || p.role === role).map((p) => [p.id, p.name + ' · ' + p.id])
let projects = []
const projectInfo = (id = plan.project) => projects.find((d) => d.id === id)
const actions = () => projectInfo().actions
const outcomes = () => [
  ...actions(),
  'visit',
  'signin',
  'signout',
  'refresh',
  'expire',
  ...(projectInfo().kind === 'media'
    ? ['complete', 'sync', 'stale', 'viewing', 'handoff', 'publish', 'withdraw', 'theme', 'feature']
    : [])
]
const when = (obj, optional = false) =>
  field(
    optional ? 'Date · optional' : 'Date',
    'date',
    obj.day ? dateAt(obj.day) : obj.date || '',
    'date',
    `min="${dateAt(1)}" max="${dateAt(Math.max(plan.days, obj.day || 0))}" ${optional ? '' : 'required'}`
  )
const names = {
  editorial: 'Admin change',
  choices: 'Required action',
  checkpoints: 'Capture or note',
  goals: 'Expectation',
  generate: 'Generate people',
  content: 'Catalogue title'
}

function profile(p) {
  const admin = p.role === 'admin'
  return `<div class="row">${avatar(plan.scenario.players.indexOf(p))}<div><h2>${esc(p.name)}</h2><p>${esc(p.id)} · ${admin ? 'Administrator' : 'User'}</p></div></div>
    <div class="form">${field('Name', 'name', p.name, 'text', 'required maxlength="80"')}
      ${admin ? field('Role', 'persona', p.persona) : select('Routine', 'persona', p.persona, opts(Object.keys(plan.scenario.routines)))}
      ${textField('Goal · used by the intent model', 'goal', p.goal)}
      ${textField('Devices · comma separated, primary first', 'devices', p.devices.join(', '), true)}
      ${textField('Interests · comma separated', 'interests', p.interests.join(', '))}
      ${projectInfo().profile ? textField(projectInfo().profile[1], projectInfo().profile[0], p[projectInfo().profile[0]] ?? '') : ''}
    </div>
    <fieldset>${admin ? '<p>Schedule changes on the Calendar tab. Administrators use Web.</p>' : routineFields(p)}</fieldset>
    <div class="actions row"><button id="remove-person" class="danger">Remove person</button><button data-person-run="${esc(p.id)}" class="outline" ${admin ? 'hidden' : ''}>Run alone →</button></div>`
}
function routineFields(p) {
  const r = plan.scenario.routines[p.persona]
  const shared = plan.scenario.players.filter((a) => a.persona === p.persona).length
  return `<h3>Routine settings</h3><p>These settings apply to ${peopleCount(shared)}.</p>
    <div class="form compact">
    ${num('Weekday visits (%)', 'chance', Math.round(r.chance * 100), 0, 100)}
    ${num('Weekend visits (%)', 'weekendChance', Math.round((r.weekendChance ?? r.chance) * 100), 0, 100)}
    ${num('Usual hour · UTC', 'hour', r.hour, 0, 21)}
    ${select('Preferred action', 'focus', r.focus, opts(actions()))}
    ${projectInfo().kind === 'media' ? num('Typical viewing (seconds)', 'budget', r.budget, 3, 3900) : ''}
    </div>`
}
function editProfile(input) {
  const p = actor(selected)
  const { name, value } = input
  if (!name || !input.validity.valid) return
  const r = plan.scenario.routines[p.persona]
  if (['devices', 'interests'].includes(name)) p[name] = csvList(value)
  else if (['chance', 'weekendChance'].includes(name)) r[name] = Number(value) / 100
  else if (['hour', 'budget'].includes(name)) r[name] = Number(value)
  else if (name === 'focus') r.focus = value
  else p[name] = value
  remember()
  if (name === 'persona') showProfile()
  if (name === 'name' || name === 'persona') {
    $('profile').querySelector('h2').textContent = p.name
    roster()
  }
}

function actionFields(row) {
  const player = row.player || userOptions('viewer')[0][0]
  const rest = row.attendance === 'rest'
  const play = row.action && ['play', 'resume', 'offline'].includes(row.action)
  return (
    when(row) +
    select('Person', 'player', player, userOptions('viewer')) +
    select('Action', 'action', rest ? 'rest' : row.action, [
      ['', 'Visit · let the model decide'],
      ...opts(actions()),
      ['rest', 'Stay away']
    ]) +
    (rest
      ? ''
      : select('Device', 'device', row.device, [['', 'Any assigned device'], ...opts(actor(player).devices)]) +
        (projectInfo().kind === 'media' && row.action
          ? select(
              'Title',
              'title',
              row.title,
              [
                ['', 'Any available title'],
                ...plan.scenario.catalog.map((c) => [c.id, c.title + ' · ' + c.duration + 's'])
              ],
              true
            )
          : '') +
        (play ? num('Watch seconds · optional', 'seconds', row.seconds, 1, 7200, false) : '') +
        (row.action === 'offline'
          ? ''
          : select('End of visit', 'sessionEnd', row.sessionEnd ?? 'keep', [
              ['keep', 'Stay signed in'],
              ['signout', 'Sign out'],
              ['', 'Let the model decide']
            ]))) +
    '<p class="span">One required action per person per date. The run stops if the action is unavailable.</p>'
  )
}

function adminFields(row) {
  const kind = row.kind || 'publish'
  const inputs = {
    publish: () =>
      select(
        'Title',
        'content',
        row.content,
        plan.scenario.catalog.map((c) => [c.id, c.title]),
        true
      ),
    feature: () =>
      select('Setting', 'key', row.key, opts(['chat', 'sharing', 'downloads'])) +
      select('Value', 'value', row.value, [
        [true, 'Enabled'],
        [false, 'Disabled']
      ]),
    theme: () =>
      select('Setting', 'key', row.key, opts(['accent', 'font'])) +
      field('New value', 'value', row.value, 'text', 'required')
  }
  return (
    when(row) +
    select('Admin', 'player', row.player, userOptions('admin')) +
    select('Change', 'kind', kind, opts(['publish', 'withdraw', 'feature', 'theme']), true) +
    (kind === 'withdraw' ? inputs.publish() : inputs[kind]()) +
    textField('Reason', 'reason', row.reason, true)
  )
}

function editFields(section, row) {
  if (section === 'choices') return actionFields(row)
  if (section === 'editorial') return adminFields(row)
  if (section === 'generate')
    return (
      num('How many new people?', 'count', 1, 1, 200 - plan.scenario.players.length) +
      '<p class="span">Sample devices, interests and routines from this roster using the current seed. Edit any person afterwards.</p>'
    )
  if (section === 'content')
    return (
      textField('Episode', 'title', row.title, true) +
      field('Series', 'series', row.series, 'text', 'required') +
      field('Topic', 'topic', row.topic, 'text', 'required') +
      num('Duration in seconds', 'duration', row.duration, 1, 86400) +
      select('Available on day one', 'available', row.available, [
        [true, 'Yes'],
        [false, 'No']
      ])
    )
  const goal = section === 'goals'
  return (
    textField(goal ? 'Expectation' : 'Label', 'title', row.title, true) +
    select('Person', 'player', row.player, [['', 'Anyone'], ...userOptions()]) +
    select('Event', 'kind', row.kind, [...(goal ? [] : [['', 'First event on date']]), ...opts(outcomes())]) +
    (goal
      ? num('Minimum', 'min', row.min ?? 1, 0, 1000000) +
        num('Maximum · optional', 'max', row.max, 0, 1000000, false) +
        num('From day', 'from', row.from ?? 1, 1, plan.days) +
        num('To day · optional', 'to', row.to, 1, plan.days, false)
      : when(row, true) + select('Format', 'format', row.format, opts(['screenshot', 'video', 'note']))) +
    (goal
      ? ''
      : '<p class="span">A date or event is required. The first match creates an instruction for a connected test driver.</p>')
  )
}

function readFields() {
  const row = Object.fromEntries(new FormData($('edit')))
  for (const [key, value] of Object.entries(row)) {
    if (value === '') delete row[key]
    else if (['duration', 'seconds', 'min', 'max', 'from', 'to', 'count'].includes(key))
      row[key] = Number(value)
  }
  if (row.date) {
    row.day = dayAt(row.date)
    delete row.date
  }
  if (row.action === 'rest') {
    row.attendance = 'rest'
    delete row.action
  }
  if (row.kind === 'feature') row.value = row.value === 'true'
  if ('available' in row) row.available = row.available === 'true'
  return row
}

function dialog(section, index = -1) {
  const rows =
    section === 'editorial'
      ? plan.scenario.editorial
      : section === 'content'
        ? plan.scenario.catalog
        : plan[section]
  const existing = rows?.[index]
  const start = existing ?? (['choices', 'editorial'].includes(section) ? { day: 1 } : {})
  $('editor-title').textContent = names[section]
  $('issue').textContent = ''
  $('fields').innerHTML = editFields(section, start)
  $('fields').onchange = (e) => {
    const key = e.target.name
    if (!(
      (section === 'choices' && ['action', 'player'].includes(key)) ||
      (section === 'editorial' && key === 'kind')
    ))
      return
    const row = readFields()
    if (key === 'player') delete row.device
    if (key === 'kind') {
      delete row.key
      delete row.value
    }
    $('fields').innerHTML = editFields(section, row)
  }
  $('remove').hidden = !existing || section === 'content'
  $('remove').onclick = () => {
    rows.splice(index, 1)
    finish()
  }
  $('edit').onsubmit = async (e) => {
    e.preventDefault()
    try {
      const row = readFields()
      if (section === 'generate') {
        const people = await request('/api/generate', { plan, count: row.count })
        plan.scenario.players.push(...people)
        selected = people[0].id
      } else {
        if (section === 'checkpoints' && !row.day && !row.kind) throw Error('Choose a date or an event')
        if (
          section === 'choices' &&
          rows.some((a, i) => i !== index && a.day === row.day && a.player === row.player)
        )
          throw Error('That person already has an action on this date.')
        if (section === 'content') row.id = existing.id
        if (existing) rows[index] = row
        else rows.push(row)
      }
      finish()
    } catch (error) {
      $('issue').textContent = error.message
    }
  }
  function finish() {
    $('editor').close()
    remember()
    render()
  }
  $('editor').showModal()
}
