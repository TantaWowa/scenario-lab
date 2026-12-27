'use strict'
let definitions, capabilities, revision, driver, saved, options
let persona, scenario, campaign, plan, receipt
let tab = 'calendar', day = 1, sequence = 0
const post = (operation, params = options) =>
  request('/api/journey/' + operation, { revision, definitions, options: params })
const rows = (items, show) => items.map(show).join('')
const button = (label, cmd, arg = '', style = 'outline') =>
  `<button class="${style}" data-command="${cmd}" data-arg="${esc(arg)}">${label}</button>`
const item = (cmd, id, art, title, detail, badge = '') =>
  `<button class="item" data-command="${cmd}" data-arg="${esc(id)}">${art}
  <span class="item-text"><strong>${esc(title)}</strong><span class="sub">${esc(detail)}</span></span>${badge}${icon('arrow')}</button>`
const stamp = (text) => '<span class="stamp">' + esc(text) + '</span>'
const routeLabel = (key) => routes.find(([id]) => id === key)?.[1] ?? 'Default'
const count = (n, unit) => number(n) + ' ' + unit + (n === 1 ? '' : 's')
const dirty = () => saved !== JSON.stringify(definitions)
const captureLabel = e => e.capture ? [e.capture.point + ' · ' + e.capture.timing] : []

function choose(kind, id) {
  if (kind === 'scenario') scenario = id
  else campaign = id
  if (options?.[kind] !== id) {
    options = { [kind]: id }
    day = 1
  }
}

function header() {
  const kind = options.campaign ? 'campaign' : 'scenario'
  $('kind').textContent = definitions.project + '  /  ' + kind
  $('selection').innerHTML = rows(['campaign', 'scenario'], type => {
    const table = definitions[type + 's']
    if (!keys(table).length) return ''
    return '<optgroup label="' + (type === 'campaign' ? 'Campaigns' : 'Scenarios') + '">' +
      rows(choices(table), ([id, label]) =>
        `<option value="${type}/${esc(id)}">${esc(label)}</option>`) + '</optgroup>'
  })
  $('selection').value = kind + '/' + options[kind]
  $('run').innerHTML = icon('play') + (driver === 'fixture' ? 'Run fixture' : 'Run project')
  $('run').hidden = !driver
  $('driver').textContent = driver === 'fixture' ? 'Test fixture · No app or network calls' :
    driver ? 'Local project driver' : 'Preview only · Connect a local driver to run'
  for (const el of document.querySelectorAll('[data-tab]')) el.setAttribute('aria-pressed', el.dataset.tab === tab)
}

function availability(busy) {
  $('status').textContent = busy || (dirty() ? 'Unsaved changes' : 'Saved')
  $('save').disabled = !!busy || !plan || !dirty()
  $('run').disabled = !!busy || !plan || dirty()
  $('run').title = dirty() ? 'Save changes before running' : ''
  $('reopen').disabled = !!busy
  $('workspace').inert = $('screen').inert = !!busy
}

async function preview() {
  const ticket = ++sequence
  plan = null
  availability()
  $('stats').replaceChildren()
  message()
  if ($('calendar')) $('calendar').innerHTML = '<p>Preparing calendar…</p>'
  try {
    const result = await post('preview')
    if (ticket !== sequence) return
    plan = result
    day = Math.min(day, plan.days)
    const participants = keys(plan.actors).length
    $('stats').innerHTML = rows([[participants, participants === 1 ? 'User' : 'Users'],
      [plan.days, plan.days === 1 ? 'Day' : 'Days'], [plan.events.length, 'Visits']],
      ([n, label]) => '<div><b>' + number(n) + '</b> ' + label + '</div>')
    if ($('calendar')) calendar()
    try {
      if (!dirty()) sessionStorage.setItem('preview', JSON.stringify({ revision, options }))
    } catch {}
  } catch (error) {
    if (ticket !== sequence) return
    message(error.message, true)
    if ($('calendar')) $('calendar').innerHTML = '<h2>Preview unavailable</h2><p>Fix the highlighted issue to preview, save or run.</p>'
  }
  availability()
}

async function openProject() {
  if (definitions && dirty() && !confirm('Discard unsaved edits and reopen from disk?')) return
  ++sequence
  availability('Opening…')
  try {
    const project = await request('/api/journey')
    ;({ definitions, capabilities, driver, revision } = project)
    saved = JSON.stringify(definitions)
    persona = keys(definitions.personas)[0]
    scenario = keys(definitions.scenarios)[0]
    campaign = keys(definitions.campaigns)[0]
    options = campaign ? { campaign } : { scenario }
    try {
      const cached = JSON.parse(sessionStorage.getItem('preview'))
      if (cached?.revision === revision) {
        options = cached.options
        scenario = options.scenario ?? scenario
        campaign = options.campaign ?? campaign
      }
    } catch {}
    tab = 'calendar'
    day = 1
    $('workspace').hidden = false
    render()
    await preview()
  } catch (error) {
    availability()
    message(error.message, true)
  }
}

async function submit(operation) {
  const save = operation === 'save'
  availability(save ? 'Saving…' : 'Running…')
  try {
    const result = await post(operation)
    if (save) {
      revision = result.revision
      saved = JSON.stringify(definitions)
      await preview()
    } else {
      receipt = { ...result, plan }
      tab = 'receipts'
      render()
      $('result').focus()
    }
  } catch (error) {
    message(error.message, true)
    $('message').focus()
  } finally {
    availability()
  }
}

function setup() {
  const selected = options.campaign && definitions.campaigns[options.campaign]
  const timing = selected ?? options
  const last = definitions.scenarios[scenario].events.reduce((n, e) => Math.max(n, e.day), 1)
  const cast = new Set()
  for (const entry of selected?.scenarios ?? [{ scenario }]) {
    for (const id of keys(definitions.scenarios[entry.scenario].actors)) cast.add(entry.bind?.[id] ?? id)
  }
  if (options.user && !cast.has(options.user)) delete options.user
  $('screen').innerHTML = `<div class="layout">
    <section class="panel" id="calendar" aria-label="Calendar preview"></section>
    <aside class="stack"><section class="panel">
      <div class="row"><h2>Plan settings</h2>${icon('admin')}</div>
      <form id="settings" class="form compact">
        ${field('Start date', 'startDate', timing.startDate ?? '2027-01-01', 'date', 'required', true)}
        ${num('Days', 'days', timing.days ?? last, 1, 3660)}
        ${num('Seed', 'seed', timing.seed ?? 316, 1, 4294967295)}
        ${select('Participant', 'user', options.user, [['', 'Everyone'], ...opts([...cast])])}
        ${select('Route', 'route', options.route, [['', 'As defined'], ...routes])}
        ${select('Routine choices', 'model', options.model, [['weighted', 'Weighted'], ['intent', 'Local intent']], true)}
      </form>
      <p>${selected ? 'Save to keep this campaign’s date, duration and seed. Other choices apply to this run.' :
        'These choices apply to this run. Save a campaign to keep calendar settings.'}</p>
      <div id="compare"></div>
    </section></aside></div>`
  $('settings').onsubmit = e => e.preventDefault()
  $('settings').oninput = ({ target }) => {
    const { name, value, type } = target
    const row = ['days', 'seed', 'startDate'].includes(name) ? timing : options
    if (value === '' && type !== 'number' && type !== 'date') delete row[name]
    else row[name] = type === 'number' ? target.valueAsNumber : value
    $('compare').replaceChildren()
    preview()
  }
}

function calendar() {
  const date = (n) => new Date(Date.parse(plan.startDate) + (n - 1) * 864e5)
  const short = (n, format) => date(n).toLocaleDateString('en-GB', { timeZone: 'UTC', ...format })
  const first = Math.floor((day - 1) / 5) * 5 + 1
  const days = Array.from({ length: Math.min(5, plan.days - first + 1) }, (_, index) => first + index)
  const byDay = Object.groupBy(plan.events, event => event.day)
  const visits = byDay[day] ?? []
  const selected = (n) => n === day
  const flags = Object.entries(options).map(([key, value]) =>
    '--' + (key === 'startDate' ? 'start' : key) + ' ' + value).join(' ')
  $('calendar').innerHTML = `<div class="row"><h2>Calendar preview</h2>
    <span class="sub">${count(plan.events.filter(e => e.required).length, 'required step')}</span></div>
    <div class="strip">
      ${first > 1 ? '<button class="prev" aria-label="Previous days" data-command="day" data-arg="' + (first - 1) + '">‹</button>' : ''}
      ${rows(days, n => `<button data-command="day" data-arg="${n}" aria-pressed="${selected(n)}">
        <span>${short(n, { weekday: 'short' })}</span><strong>${short(n, { day: 'numeric', month: 'short' })}</strong>
        <small>${count(byDay[n]?.length ?? 0, 'visit')}</small></button>`)}
      ${first + 4 < plan.days ? '<button class="next" aria-label="Next days" data-command="day" data-arg="' + (first + 5) + '">›</button>' : ''}
    </div>
    ${plan.days > 5 ? `<form class="jump" id="jump"><label>Jump to day
      <input type="number" value="${day}" required min="1" max="${plan.days}"></label>
      <span>of ${plan.days}</span><button class="soft">Go</button></form>` : ''}
    <div class="row day-title"><h3>${short(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
      <span class="sub">Day ${day} · UTC</span></div>
    <div class="timeline">${rows(visits, (e, i) => {
      const actor = plan.actors[e.actor]
      const person = actor.name ?? e.actor
      const checks = [...keys(e.expect), ...e.captures, ...captureLabel(e)]
      return item('visit', i, '<time>' + e.at.slice(11, 16) + '</time>',
        person + ' · ' + e.action, [e.device, routeLabel(e.mode), ...checks].join(' · '),
        '<span class="pill ' + (e.required ? 'fixed">Required' : 'routine">Routine') + '</span>')
    }) || '<p>No visits planned for this day.</p>'}</div>
    ${plan.notices.length ? '<details><summary>Planner notes (' + plan.notices.length + ')</summary>' +
      rows(plan.notices, note => '<p>' + esc(note) + '</p>') + '</details>' : ''}
    <div class="row calendar-actions">${button('Edit ' + (options.campaign ? 'campaign' : 'scenario'), 'target', '', 'link')}
      ${button('Download plan ' + icon('sync'), 'download')}</div>`
  if ($('jump')) $('jump').onsubmit = event => {
    event.preventDefault()
    focusDay(event.target.elements[0].valueAsNumber)
  }
  $('compare').innerHTML = '<details><summary>Compare with CLI</summary><p>Use both project files with these options.</p><code>' +
    esc(flags) + ' --print</code></details>'
}

function personas() {
  const people = definitions.personas
  const profile = people[persona]
  const index = keys(people).indexOf(persona)
  $('screen').innerHTML = `<div class="layout people-layout">
    <section class="panel"><div class="row"><h2>Personas</h2>
      <div>${button('Generate', 'generate', '', 'link')} ${button('+ New', 'person', 'new')}</div></div>
      <div id="list" class="items">${rows(keys(people), (key) =>
        item('pick', key, '', key, people[key].devices.join(' · ')))}</div></section>
    <section id="profile" class="panel">
      <div class="row"><div><h2>${esc(persona)}</h2><p>${esc(profile.goal)}</p></div></div>
      <div class="links">${button('Edit persona', 'person', 'edit')}${button('Duplicate', 'person', 'copy')}</div>
      <p>${esc([...profile.devices, ...profile.interests, routeLabel(profile.route)].join(' · '))}</p>
      <fieldset><div class="row"><h3>Routines</h3>${button('+ Add routine', 'routine', profile.habits.length)}</div>
      <div class="items">${rows(profile.habits, (habit, n) =>
        item('routine', n, stamp(habit.time), habit.action + ' · ' + habit.device,
          Math.round(habit.chance * 100) + '% daily · ' + Math.round((habit.weekendChance ?? habit.chance) * 100) + '% weekends')) ||
          '<p>This persona follows required steps only.</p>'}</div></fieldset>
      <p>Assign this persona to a participant in Scenarios.</p></section></div>`
  const chosen = $('list').children[index]
  chosen.setAttribute('aria-pressed', true)
  $('list').scrollTop = chosen.offsetTop
}

function authoring() {
  const group = tab === 'campaigns'
  const kind = group ? 'campaign' : 'scenario'
  const target = definitions[tab][group ? campaign : scenario]
  const tools = `<div class="row author"><h2>${target ? esc(target.title) : 'No campaigns yet'}</h2><div class="links">
    ${target ? button('Edit', 'definition', 'edit') + button('Duplicate', 'definition', 'copy') : ''}
    ${button('+ New ' + kind, 'definition', 'new')}</div></div>`
  if (group) {
    $('screen').innerHTML = `<section class="panel">${tools}
      ${target ? `<p>${esc(target.startDate)} · ${count(target.days, 'day')} · Seed ${esc(target.seed)}</p>
        <fieldset><div class="row"><h3>Schedule</h3>${button('+ Schedule scenario', 'entry', target.scenarios.length)}</div>
        <div class="items">${rows(target.scenarios, (entry, n) =>
          item('entry', n, stamp('Day ' + entry.day), definitions.scenarios[entry.scenario].title,
            Object.entries(entry.bind ?? {}).map(([from, to]) => from + ' → ' + to).join(' · ') || 'Original participants'))}
        </div></fieldset>` : '<p>Start a campaign to schedule one or more scenarios.</p>'}</section>`
    return
  }
  const { actors, events } = target
  $('screen').innerHTML = `<section class="panel">${tools}
    <fieldset><div class="row"><h3>Participants</h3>${button('+ Add participant', 'actor')}</div>
      <div class="items">${rows(keys(actors), (id) => item('actor', id, '',
        actors[id].name ?? id, [id, actors[id].persona, actors[id].role].join(' · ')))}</div></fieldset>
    <fieldset><div class="row"><h3>Required steps</h3>${button('+ Add step', 'step', events.length)}</div>
      <div class="items">${rows(events, (event, n) =>
        item('step', n, stamp('Day ' + event.day + ' · ' + event.time), [event.id, event.actor, event.action].join(' · '),
          [event.device, ...keys(event.expect ?? {}), ...(event.captures ?? []), ...captureLabel(event)].join(' · '))) ||
          '<p>Add the first required step to preview this scenario.</p>'}</div></fieldset></section>`
}

function expected(value) {
  if (typeof value !== 'object') return String(value)
  if ('not' in value) return 'anything except ' + value.not
  return value.equals + ' ± ' + value.tolerance
}

function receipts() {
  if (!receipt) {
    $('screen').innerHTML = '<section class="panel"><h2>No run yet</h2><p>Run a saved scenario or campaign to inspect actual observations here.</p></section>'
    return
  }
  const { run, id, plan: executed } = receipt
  const folder = '/reports/' + id + '/'
  const passed = run.checks.filter(check => check.passed).length
  const checks = Object.groupBy(run.checks, check => check.visitId)
  const observations = Object.groupBy(run.observations, reading => reading.visitId)
  $('screen').innerHTML = `<section class="panel">
    <div class="row"><h2 id="result" tabindex="-1">${esc(executed.name)}</h2>
      <span class="pill ${run.passed ? '' : 'bad'}">${run.passed ? 'Passed' : 'Failed'}</span></div>
    <p>${run.fixture ? 'Test fixture' : 'Project driver'} · ${run.coverage.observed} of ${run.coverage.planned} visits observed · ${passed} of ${run.checks.length} checks passed</p>
    <div class="links"><a class="outline" href="${folder}plan.json" download>Plan</a>
      <a class="outline" href="${folder}run.json" download>Run receipts</a>
      <a class="primary" href="/report#${id}" target="_blank" rel="noopener">Build report</a></div>
    ${rows(executed.events, event => {
      const list = checks[event.visitId]
      const failed = list.some(check => !check.passed)
      return `<details class="receipt" ${failed ? 'open' : ''}><summary>
        <span class="pill ${failed ? 'bad' : ''}">${failed ? 'Failed' : 'Passed'}</span>
        ${esc([event.at.slice(0, 16).replace('T', ' '), event.actor, event.device, event.action].join(' · '))}</summary>
        ${rows(observations[event.visitId] ?? [], fact =>
          '<p>' + esc(fact.source + ' · ' + fact.name + ' = ' + fact.value + (fact.unit ? ' ' + fact.unit : '') + ' · ' + fact.at) + '</p>')}
        ${rows(list, check => {
          const comparison = check.kind === 'expectation' ?
            ' · expected ' + expected(check.expected) + ' · observed ' + (check.actual ?? 'missing') : ''
          const label = [check.passed ? 'Pass' : 'Fail', check.kind, check.name, check.detail].filter(Boolean).join(' · ')
          return '<div class="check">' + esc(label + comparison) + (check.evidence ?
            '<a class="link" target="_blank" rel="noopener" href="' + folder + esc(check.evidence) + '">' +
            esc(check.evidence) + '</a>' : '') + '</div>'
        })}</details>`
    })}</section>`
}

function render() {
  header()
  if (tab === 'calendar') setup()
  else if (tab === 'personas') personas()
  else if (tab === 'receipts') receipts()
  else authoring()
}

function navigate(next) {
  tab = next
  if (tab === 'scenarios') choose('scenario', scenario)
  if (tab === 'campaigns' && campaign) choose('campaign', campaign)
  render()
  preview()
}

function editScheduled(index) {
  const event = plan.events.filter(e => e.day === day)[index]
  const [id, , visit] = event.visitId.split('/')
  if (event.required) editVisit({ scenarioId: id, index: definitions.scenarios[id].events.findIndex(e => e.id === visit) })
  else editVisit({ personaId: plan.actors[event.actor].persona, index: Number(visit) })
}

function download() {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2) + '\n'], { type: 'application/json' }))
  link.download = 'plan.json'
  link.click()
  URL.revokeObjectURL(link.href)
}

function focusDay(n) {
  day = n
  calendar()
  document.querySelector('.strip [aria-pressed=true]').focus()
}

$('screen').onclick = event => {
  const control = event.target.closest('[data-command]')
  if (!control) return
  const { command, arg } = control.dataset
  const index = Number(arg)
  if (command === 'day') focusDay(index)
  else if (command === 'pick') {
    persona = arg
    personas()
    document.querySelector('#list [aria-pressed=true]').focus()
  } else if (command === 'target') navigate(options.campaign ? 'campaigns' : 'scenarios')
  else if (command === 'visit') editScheduled(index)
  else if (command === 'download') download()
  else if (command === 'generate') generatePersonas()
  else if (command === 'person') editPersona(arg)
  else if (command === 'actor') editActor(arg || undefined)
  else if (command === 'step') editVisit({ scenarioId: scenario, index })
  else if (command === 'routine') editVisit({ personaId: persona, index })
  else if (command === 'entry') editEntry(index)
  else if (command === 'definition') editDefinition(tab === 'campaigns' ? 'campaign' : 'scenario', arg)
}
$('selection').onchange = event => {
  const [kind, id] = event.target.value.split('/')
  choose(kind, id)
  navigate(['campaigns', 'scenarios'].includes(tab) ? kind + 's' : 'calendar')
}
$('workspace').onclick = event => {
  if (event.target.dataset.tab) navigate(event.target.dataset.tab)
}
$('save').onclick = () => submit('save')
$('run').onclick = () => submit('run')
$('reopen').onclick = openProject
window.onbeforeunload = event => {
  if (dirty()) {
    event.preventDefault()
    event.returnValue = true
  }
}
openProject()
