'use strict'
let adapter, timer
let plan,
  runs = [],
  screen = 'setup',
  selected,
  editing = false
const countLabel = (n, unit, plural = unit + 's') => n + ' ' + (n === 1 ? unit : plural)
const peopleCount = (n) => countLabel(n, 'user')
const screens = { setup, people, schedule, goals, runs: reports, json }
const path = (id, file) => '/reports/' + encodeURIComponent(id) + '/' + file
const tag = (k, v) => `<div><b>${esc(v)}</b><span>${esc(k)}</span></div>`
const action = (label, section, index = '', style = 'outline') =>
  `<button class="${style}" data-edit="${section}" data-id="${index}">${label}</button>`
const go = (label, tab, style = 'link') =>
  `<button class="${style}" data-go="${tab}">${label} ${icon('arrow')}</button>`
const link = (r, file, label, style = 'link') =>
  `<a class="${style}" target="_blank" rel="noopener" href="${path(r.id, file)}">${label}</a>`
function remember() {
  try {
    localStorage.setItem('plan-' + plan.project, JSON.stringify(plan))
    localStorage.setItem('current', plan.project)
  } catch {
    message('Browser storage is unavailable. Export your plan before closing.', true)
  }
  context()
}
function context() {
  $('project').value = plan.project
  $('people-count').textContent = plan.scenario.players.length
  $('runs-count').textContent = runs.length
  const who = plan.scope === 'all' ? peopleCount(plan.scenario.players.length) : actor(plan.scope)?.name
  const turns = Math.ceil(plan.days / plan.turnDays)
  $('context').innerHTML =
    `<span><b>${esc(who)}</b></span><span><b>${plan.days}</b> day${plan.days === 1 ? '' : 's'}</span><span><b>${turns}</b> turn${turns === 1 ? '' : 's'}</span>`
}
async function load(project, reset = false) {
  const key = 'plan-' + project
  const draft = reset ? null : localStorage.getItem(key)
  const value = draft ? JSON.parse(draft) : await request('/api/template/' + project)
  use(value)
}
function use(value) {
  plan = value
  selected = plan.scope === 'all' ? plan.scenario.players[0].id : plan.scope
  remember()
  navigate('setup')
  $('run').disabled = false
}
function navigate(view) {
  if (editing && screen === 'json' && !confirm('Discard the unapplied JSON changes?')) return
  screen = view
  editing = false
  message()
  render()
}
function render() {
  context()
  for (const el of document.querySelectorAll('[data-screen]'))
    el.setAttribute('aria-pressed', el.dataset.screen === screen)
  screens[screen]()
}
function setup(chosen) {
  const available = runs.filter((item) => item.project === plan.project)
  const r =
    available.find((item) => item.id === chosen) ??
    available.find(
      (item) =>
        item.title === plan.title &&
        item.days === plan.days &&
        item.startDate === plan.startDate &&
        item.seed === plan.seed &&
        item.model === plan.model
    ) ??
    available[0]
  const all = plan.scenario.players
  const active = plan.scope === 'all' ? all : [actor(plan.scope)]
  const admins = active.filter((user) => user.role === 'admin').length
  const multiple = active.filter((p) => p.devices.length > 1).length
  const coverage = plan.scope === 'all'
    ? [
        peopleCount(active.length - admins),
        admins ? countLabel(admins, 'admin') : '',
        multiple + ' on multiple devices'
      ].filter(Boolean).join(' · ')
    : 'Only ' + active[0].name + ' will run. Admin changes are excluded.'
  const devices = [...new Set(active.flatMap((user) => user.devices))]
  $('screen').innerHTML = `<div class="layout"><section class="panel">
    <div class="row"><h2>Run settings</h2><button class="link" id="reset">Reset template</button></div>
    <form id="setup" class="form">
      ${textField('Scenario name', 'title', plan.title, true)}
      ${select('Participants', 'scope', plan.scope, [['all', 'Everyone · ' + peopleCount(all.length)], ...userOptions('viewer')])}
      ${select('Action selection', 'model', plan.model, [
        ['intent', 'Local intent model'],
        ['weighted', 'Weighted rules']
      ])}
      ${field('Start date · UTC', 'startDate', plan.startDate, 'date', 'required')}
      ${num('Days to simulate', 'days', plan.days, 1, 3660)}
      ${num('Days per turn', 'turnDays', plan.turnDays, 1, 31)}
      ${num('Random seed', 'seed', plan.seed, 1, 4294967295)}
      <div class="row span links"><span class="sub">Duration presets</span>
        ${[
          [7, 'Week'],
          [31, 'Month'],
          [120, '4 months'],
          [365, 'Year']
        ]
          .map(([n, v]) => `<button type="button" data-length="${n}" class="soft">${v}</button>`)
          .join('')}</div>
      <fieldset class="span"><h3>Simulated session policy</h3><p>Each device has its own session. App checks use the service’s actual expiry times.</p>
        <div class="form compact">${num('Access lifetime · days', 'accessDays', plan.accessDays, 1, 36500)}${num('Session limit · days', 'sessionDays', plan.sessionDays, 1, 36500)}</div>
      </fieldset>
    </form>
  </section><aside class="stack">
  ${r ? latest(r) : ''}
  <section class="panel plan-summary">
    <div class="overline">Simulation plan · UTC</div>
    <h2 id="scheduled"></h2>
    <div class="stats" id="plan-stats"></div>
  </section>
  <section class="panel coverage">
    <div class="row"><h2>People and devices</h2>${go('Edit people', 'people')}</div>
    <p>${esc(coverage)}</p>
    <p>${esc(devices.join(' · '))}</p>
    <fieldset><div class="row"><h3>Schedule</h3>${go('Edit calendar', 'schedule')}</div>
      <p>${plan.model === 'intent' ? 'User goals influence which actions the model selects.' : 'The model selects actions using routine weights.'} Required actions override routines.</p>
    </fieldset>
    <fieldset><div class="row"><h3>Verification</h3>${go('Edit checks', 'goals')}</div>
      <p id="captures-planned"></p>
      <p>Each simulation starts with the selected seed and produces a replay, a printable report and CSV files.</p>
    </fieldset>
  </section>
  </aside></div>`
  if ($('select-report')) $('select-report').onchange = (e) => setup(e.target.value)
  $('setup').oninput = (e) => {
    const el = e.target
    if (!el.name || !el.validity.valid) return
    plan[el.name] = el.type === 'number' ? el.valueAsNumber : el.value
    remember()
    if (el.tagName === 'SELECT') setup()
    else calendarCount()
  }
  $('setup').onsubmit = (e) => e.preventDefault()
  $('reset').onclick = () => {
    if (confirm('Restore the template? Saved reports will stay available.'))
      load(plan.project, true).catch(fail)
  }
  calendarCount()
}
const dayOf = (e) => e.day ?? dayAt(e.date)
function calendarCount() {
  const included = (row) =>
    (plan.scope === 'all' || !row.player || row.player === plan.scope) &&
    (row.day == null || row.day <= plan.days)
  const required = plan.choices.filter(included).length
  const changes = plan.scope === 'all'
    ? plan.scenario.editorial.map(dayOf).filter((day) => day >= 1 && day <= plan.days).length
    : 0
  const checks = plan.goals.filter(included).length
  const captures = plan.checkpoints.filter(included).length
  const date = (day) => new Date(dateAt(day)).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
  })
  $('scheduled').textContent = date(1) + (plan.days > 1 ? ' – ' + date(plan.days) : '')
  $('plan-stats').innerHTML =
    tag('Required actions', required) + tag('Admin changes', changes) + tag('Expectations', checks)
  $('captures-planned').textContent =
    countLabel(captures, 'capture or note', 'captures or notes') +
    ' planned. App screenshots and video require a test driver.'
}
function latest(r) {
  const available = runs.filter((item) => item.project === r.project)
  const picker =
    available.length > 1
      ? `<select id="select-report" aria-label="Select a saved report">${available.map((item) => `<option value="${esc(item.id)}" ${item === r ? 'selected' : ''}>${esc(item.title)} · ${countLabel(item.days, 'day')} · ${peopleCount(item.players)} · ${esc(new Date(item.created).toLocaleTimeString())}</option>`).join('')}</select>`
      : ''
  return `<section class="panel latest"><div class="row"><span class="overline">Saved report</span>${badge(r)}</div>${picker}
    <h2>${esc(r.title)}</h2><p>${countLabel(r.days, 'day')} · ${peopleCount(r.players)} · ${number(r.events)} event${r.events === 1 ? '' : 's'}</p>
    <div class="stats">${stats(r)}</div><div class="row">${link(r, 'replay.html', icon('play') + ' Replay', 'mint')}${link(r, 'summary.html', 'Summary ' + icon('arrow'), 'plain')}</div>${r.observed ? `<a class="proof" target="_blank" rel="noopener" href="${path(r.id, 'observed.html')}">${icon('flask')} Local app results ${icon('arrow')}</a>` : ''}</section>`
}
function stats(r) {
  const t = r.totals
  const [key, label] = projectInfo(r.project)?.primary ?? ['visits', 'Visits']
  return (
    tag('Visits', number(t.visits)) + tag(label, number(t[key])) + tag('Model refreshes', number(t.refreshes))
  )
}
function badge(r) {
  const state = { passed: 'App passed', review: 'Review app', recorded: 'App evidence' }[r.observedState]
  const observed = state
    ? `<span class="pill ${r.observedState === 'review' ? 'bad' : ''}">${state}</span>`
    : ''
  return `<span class="badges"><span class="pill ${r.checks === r.passed ? '' : 'bad'}">Model ${r.passed}/${r.checks}</span>${observed}</span>`
}
function people() {
  $('screen').innerHTML =
    `<div class="layout people-layout"><section class="panel"><div class="row"><h2>People</h2>${action('+ Generate', 'generate')}</div>
  <input type="search" id="filter" placeholder="Find a name, routine or device" aria-label="Filter people">
  <div class="items" id="list"></div></section><section class="panel" id="profile"></section></div>`
  $('filter').oninput = roster
  roster()
  showProfile()
}
function roster() {
  const q = $('filter').value.toLowerCase()
  $('list').innerHTML =
    plan.scenario.players
      .map((p) =>
        ![p.name, p.id, p.persona, ...p.devices].join(' ').toLowerCase().includes(q)
          ? ''
          : `<button class="item row" aria-pressed="${selected === p.id}" data-person="${esc(p.id)}">
  <span class="item-text"><strong>${esc(p.name)}</strong><span class="sub">${esc([p.persona, ...p.devices].join(' · '))}</span></span><span class="identifier">${esc(p.id)}</span></button>`
      )
      .join('') || '<p>No matches</p>'
}
function showProfile() {
  const p = actor(selected)
  $('profile').innerHTML = profile(p)
  $('profile').oninput = (e) => editProfile(e.target)
  $('remove-person').onclick = () => {
    if (
      [plan.choices, plan.goals, plan.checkpoints, plan.scenario.editorial].some((list) =>
        list.some((c) => c.player === selected)
      )
    )
      return message('Remove this user’s calendar entries and checks first.', true)
    if (p.role === 'viewer' && userOptions('viewer').length === 1)
      return message('Keep at least one user.', true)
    if (!confirm('Remove ' + p.name + '?')) return
    plan.scenario.players.splice(plan.scenario.players.indexOf(p), 1)
    if (plan.scope === selected) plan.scope = 'all'
    selected = plan.scenario.players[0].id
    remember()
    people()
  }
}
function item(section, i, label, title, detail, cls = '') {
  return `<button class="item row ${cls}" data-edit="${section}" data-id="${i}">
    <span class="stamp">${esc(label)}</span><span class="item-text"><strong>${esc(title)}</strong><span class="sub">${esc(detail)}</span></span>${icon('arrow')}</button>`
}
function schedule() {
  const { editorial, catalog } = plan.scenario
  const combined = [
    ...editorial.map((e, i) => ({ e: { ...e, day: dayOf(e) }, i, admin: true })),
    ...plan.choices.map((e, i) => ({ e, i }))
  ].sort((a, b) => a.e.day - b.e.day)
  const rows = combined.map(({ e, i, admin }) => {
    const title = [
      actor(e.player)?.name,
      admin ? e.kind : e.attendance === 'rest' ? 'Skip visit' : e.action || 'Visit',
      e.device
    ]
      .filter(Boolean)
      .join(' · ')
    const details = [
      mediaName(e.title || e.content),
      e.key && e.key + ' → ' + e.value,
      e.reason,
      e.seconds && e.seconds + ' seconds',
      (e.day > plan.days || (plan.scope !== 'all' && plan.scope !== e.player)) && 'Outside this run'
    ]
      .filter(Boolean)
      .join(' · ')
    return item(
      admin ? 'editorial' : 'choices',
      i,
      pretty(e.day),
      title,
      details || 'Day ' + e.day,
      admin ? 'admin' : ''
    )
  })
  const admin = userOptions('admin').length
  $('screen').innerHTML =
    `<section class="panel"><div class="row"><h2>Scheduled actions</h2><div class="links">${admin ? action('+ Admin change', 'editorial') : ''}${action('+ Required action', 'choices', '', 'primary')}</div></div>
    <p>Dates move with the start date. Each action overrides a routine. Orange dates mark admin changes.</p>
    <div class="items">${rows.join('') || '<p>No required actions yet.</p>'}</div></section>
    ${
      catalog.length
        ? `<section class="panel"><h2>Catalogue · ${catalog.length} titles</h2><p>Set initial availability and duration here.</p><div class="items">
    ${catalog.map((c, i) => item('content', i, c.id, c.title, c.duration + ' seconds · ' + (c.available ? 'Available' : 'Unpublished'))).join('')}</div></section>`
        : ''
    }`
}
function goals() {
  $('screen').innerHTML = [
    [
      'goals',
      'Expectations',
      'Compare event counts with a required range. A missed target is kept in the report.'
    ],
    [
      'checkpoints',
      'Captures & notes',
      'Select the first matching event. Screenshots and video require a connected app.'
    ]
  ]
    .map(
      ([
        key,
        title,
        note
      ]) => `<section class="panel"><div class="row"><h2>${title}</h2>${action('+ Add', key)}</div><p>${note}</p>
    <div class="items">${plan[key].map((g, i) => item(key, i, g.kind || pretty(g.day), g.title, [actor(g.player)?.name || 'Anyone', key === 'goals' ? 'Days ' + (g.from || 1) + '–' + (g.to || plan.days) + ' · ' + (g.min ?? 1) + (g.max != null ? '–' + g.max : ' or more') : pretty(g.day) + ' · ' + g.format].join(' · '))).join('') || '<p>No entries.</p>'}</div></section>`
    )
    .join('')
}
function driverButton(r) {
  if (adapter?.project !== r.project || r.observed) return ''
  const job = adapter.job
  const running = job?.state === 'running'
  const active = running && job.id === r.id
  const label = active
    ? job.day
      ? 'Day ' + job.day + ' of ' + job.days
      : 'Preparing sandbox…'
    : 'Check on ' + adapter.name
  return `<button class="outline" data-verify="${esc(r.id)}" ${running ? 'disabled' : ''}>${esc(label)}</button>`
}

async function observe(next, announce = false) {
  clearTimeout(timer)
  adapter = next
  const job = adapter?.job
  if (job?.state === 'running') {
    if (screen === 'runs') reports()
    timer = setTimeout(async () => {
      try {
        await observe(await request('/api/adapter'), true)
      } catch (error) {
        fail(error)
      }
    }, 1500)
    return
  }
  if (job && announce) {
    runs = await request('/api/runs')
    if (screen === 'runs') reports()
    if (screen === 'setup') setup()
    message(
      {
        passed: 'Local app checks passed. Open Local app results for evidence.',
        review: 'The app returned different results. Open Local app results to review.',
        failed: 'Local check stopped. Check the local adapter, dates and fixtures before retrying.'
      }[job.state],
      job.state !== 'passed'
    )
  }
}
function reports() {
  $('screen').innerHTML =
    runs
      .map(
        (r) => `<article class="panel record">
    <div class="row"><div><div class="overline">${esc(r.app)} · ${esc(r.startDate)} · ${countLabel(r.days, 'day')} · ${peopleCount(r.players)}</div><h2>${esc(r.title)}</h2></div>
      ${badge(r)}</div>
    <p>${esc(new Date(r.created).toLocaleString())} · Seed ${r.seed} · ${r.model === 'intent' ? 'Local intent model' : 'Weighted rules'} · ${r.elapsedMs} ms in simulation</p>
    <div class="stats">${stats(r)}${tag('Session ends', number(r.totals.expired))}${tag('Events', number(r.events))}</div>
    <div class="links">${link(r, 'replay.html', icon('play') + ' Replay', 'primary')}${link(r, 'summary.html', 'Summary', 'outline')}${r.observed ? link(r, 'observed.html', 'Local app results', 'outline') : ''}
      ${driverButton(r)}<button class="outline" data-copy="${esc(r.id)}">Use plan</button>
      ${[
        ['events.csv', 'Events CSV'],
        ['daily.csv', 'Daily CSV'],
        ['people.csv', 'People CSV'],
        ['run.json', 'Run JSON'],
        ['driver.json', 'Driver JSON'],
        ['checkpoints.json', 'Captures']
      ]
        .map(([k, name]) => link(r, k, name))
        .join('')}</div>
      ${r.omitted?.length ? `<p>Excluded · ${esc(r.omitted.join(' · '))}</p>` : ''}
    </article>`
      )
      .join('') || '<div class="panel">Run a simulation to save your first report.</div>'
}
function json() {
  $('screen').innerHTML =
    `<section class="panel"><div class="row"><h2>Scenario JSON</h2><button class="primary" id="apply">Apply JSON</button></div><p>Edit the entire plan here. Use synthetic data only.</p>
    <textarea id="raw" spellcheck="false" aria-label="Scenario JSON">${esc(JSON.stringify(plan, null, 2))}</textarea></section>`
  $('raw').oninput = () => (editing = true)
  $('apply').onclick = () => apply($('raw').value).catch(fail)
}
async function apply(raw) {
  const value = JSON.parse(raw)
  await request('/api/validate', value)
  editing = false
  use(value)
}
function fail(error) {
  message(error.message, true)
}
async function run(scope) {
  if (editing) throw Error('Apply the JSON before running.')
  if ($('setup') && !$('setup').reportValidity()) return
  const button = $('run')
  const label = button.innerHTML
  button.disabled = true
  button.textContent = 'Running…'
  try {
    const r = await request('/api/runs', { ...plan, scope: scope || plan.scope })
    runs = [r, ...runs]
    navigate('runs')
    message(
      'Saved ' +
        number(r.events) +
        ' events for ' +
        r.players +
        ' ' +
        (r.players === 1 ? 'user' : 'users') +
        '. ' +
        (r.checks === r.passed
          ? 'All checks passed.'
          : r.checks - r.passed + ' checks failed. Review the summary.'),
      r.checks !== r.passed
    )
    window.scrollTo(0, 0)
  } finally {
    button.innerHTML = label
    button.disabled = false
  }
}
document.addEventListener('click', async (e) => {
  const button = e.target.closest('button')
  if (!button || !plan) return
  const { screen: view, go, person, edit, id, length, copy, personRun } = button.dataset
  try {
    if (view || go) navigate(view || go)
    if (person) {
      selected = person
      roster()
      showProfile()
    }
    if (edit) dialog(edit, id === '' ? -1 : Number(id))
    if (length) {
      plan.days = Number(length)
      remember()
      setup()
    }
    if (button.dataset.verify) {
      button.disabled = true
      try {
        const next = await request('/api/verify', { id: button.dataset.verify })
        message('Checking the saved plan on ' + next.name + '. You can keep using the editor.')
        await observe(next, true)
      } finally {
        if (button.isConnected) button.disabled = false
      }
    }
    if (copy) use(await request(path(copy, 'plan.json')))
    if (personRun) await run(personRun)
  } catch (error) {
    fail(error)
  }
})
$('dismiss').onclick = () => $('editor').close()
$('run').onclick = () => run().catch(fail)
$('project').onchange = () => {
  if (editing && !confirm('Discard the unapplied JSON changes?')) {
    $('project').value = plan.project
    return
  }
  editing = false
  load($('project').value).catch(fail)
}
$('save').onclick = () => {
  if (!plan || editing) return message('Apply your JSON changes before exporting.', true)
  const file = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = file
  anchor.download = plan.project + '-plan.json'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(file), 5000)
}
$('load').onclick = () => $('file').click()
$('file').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  try {
    if (file.size > 1000000) throw Error('Plans must be under 1 MB')
    await apply(await file.text())
  } catch (error) {
    fail(error)
  }
}
async function start() {
  runs = await request('/api/runs')
  projects = await request('/api/projects')
  if (!projects.length) throw Error('Register a project before opening the editor.')
  $('project').replaceChildren(...projects.map((p) => new Option(p.name, p.id)))
  const project = projectInfo(localStorage.getItem('current'))?.id ?? projects[0].id
  await load(project)
  await observe(await request('/api/adapter'))
}
start().catch(fail)
