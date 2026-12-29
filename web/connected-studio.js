const pages = { personas: 'Personas', routines: 'Routines', scenarios: 'Scenarios', preview: 'Preview', live: 'Live', reports: 'Reports' }
const controls = $('controls')
const project = structuredClone(initial)
let page, draft, scenario, previewId, busy = false, dirty = false, revision = 0
let live, job, currentReport
let manual, recording
const active = job => ['running', 'stopping'].includes(job?.state)
const handle = fn => async event => {
  try { await fn(event) } catch (error) { message(error.message, true) }
}
const status = text => { $('state').textContent = text }

controls.innerHTML = `<nav aria-label="Studio">${Object.entries(pages).map(([key,name]) =>
  `<button data-page="${key}">${name}</button>`).join('')}<span class="spacer"></span>
  <button id="reset">Reset</button><button id="save">Save changes</button></nav>
  <div class="tools">
    <select id="scenario" aria-label="Scenario"></select>
    <select id="previewSeed" aria-label="Preview run" hidden></select>
    <span id="state" role="status"></span><span class="spacer"></span>
    <button id="leaveReplay" hidden>Back to current scenario</button>
    <button id="cancelManual" hidden>Remove breakpoint</button>
    <button id="preview">Preview plan</button><button id="start" disabled>Run</button><button id="stop" disabled>Stop</button>
  </div>
  <div id="message" role="alert" hidden></div>`
const panel = document.createElement('section')
panel.id = 'workspace'
controls.after(panel)
const choice = $('scenario')
const seeds = $('previewSeed')
const views = controls.querySelectorAll('[data-page]')
const selectedScenario = () => new URLSearchParams(location.search).get('scenario')
function readPreviewLink() {
  const params = new URLSearchParams(location.search)
  recording = location.pathname === '/preview' ? params.get('run') || undefined : undefined
  manual = recording && params.has('takeover') ? {
    id: params.get('takeover'), phase: params.get('phase') || 'after', operator: params.get('operator') || 'human'
  } : undefined
  if (manual?.id === 'off') manual = false
}
const selectPage = name => {
  page = name
  if (initial && (location.pathname !== '/' + page || page === 'preview')) {
    const query = recording ? new URLSearchParams({ run: recording, ...(manual === false && { takeover: 'off' }), ...(manual && {
      takeover: manual.id, ...(manual.phase === 'before' && { phase: 'before' }),
      ...(manual.operator === 'agent' && { operator: 'agent' })
    }) }) :
      ['live', 'reports'].includes(page) ? '' : new URLSearchParams({ scenario: choice.value })
    const url = '/' + page + (query ? '?' + query : '')
    if (url !== location.pathname + location.search) history.pushState(null, '', url)
  }
  for (const button of views) button.setAttribute('aria-current', button.dataset.page === page ? 'page' : 'false')
  seeds.hidden = page !== 'preview' || seeds.length < 2
  panel.hidden = ['preview', 'live'].includes(page)
  $('replay').hidden = !panel.hidden
  document.querySelector('header .right').hidden = !panel.hidden
  if (initial) $('project').textContent = initial.name
  if (page !== 'live') inspecting = false
  if (!panel.hidden) {
    unmount()
    document.title = pages[page] + ' · Scenario Lab'
  }
  if (page !== 'reports') currentReport = null
  message()
}
function availability() {
  $('start').disabled = busy || !previewId || page !== 'preview'
  $('stop').disabled = job?.state !== 'running' || !job?.runs
  $('cancelManual').hidden = !previewId || !controls.dataset.pause || page !== 'preview'
  $('leaveReplay').hidden = !recording || page !== 'preview'
  $('save').disabled = page === 'reports' || (page === 'live' && busy) || (page === 'preview' && !!recording)
  choice.hidden = page === 'reports' || (page === 'preview' && !!recording) || (page === 'live' && busy)
  controls.querySelector('[data-page=live]').classList.toggle('activeJob', busy)
}
function changed() {
  manual = undefined
  revision++
  dirty = true
  previewId = null
  seeds.length = 0
  $('start').disabled = true
  status('Unsaved changes · preview to run')
}
function choose(key) {
  manual = undefined
  recording = undefined
  scenario = project.scenarios[key]
  draft = scenario.defaults
  if (!draft.users.includes(selectedPerson?.id)) selectedPerson = selectedRoutine = undefined
  choice.value = key
  previewId = null
  seeds.length = 0
  revision++
  status((dirty ? 'Draft · ' : '') + draft.users.length + (draft.users.length === 1 ? ' person · ' : ' people · ') + draft.days + (draft.days === 1 ? ' day · seed ' : ' days · seed ') + draft.seed)
  availability()
}
const settings = () => ({ ...draft, personas: project.personas, routines: project.routines })
function takeoverButton(v) {
  const saved = page === 'reports' && currentReport && project?.replay
  if ((!saved && page !== 'preview') || busy || !project?.manualDevices?.includes(v.device) || !project.manualActions?.includes(v.action) ||
      (!saved && !recording && draft.runs !== 1)) return ''
  const label = project.devices[v.device]
  if (v.manual) return ''
  const before = project.manualBefore?.includes(v.action)
  return `<section class="breakpoint"><strong>Take over ${esc(label)} · #${esc(v.visitId)}</strong>
    <label>Pause<select name="phase"><option value="after">After this visit</option>
    ${before?'<option value="before">Before '+esc(project.actions[v.action]?.label || v.action)+'</option>':''}</select></label>
    <label>Control<select name="operator"><option value="human">Human</option><option value="agent">Agent</option></select></label>
    <button class="primary" data-manual="${esc(JSON.stringify(v.visitId))}" data-actor="${esc(v.actor)}"
    data-device="${esc(v.device)}" data-at="${esc(v.at)}">${saved?'Preview rerun with breakpoint':'Set breakpoint'}</button></section>`
}
document.addEventListener('click', handle(async event => {
  const button = event.target.closest('[data-manual]')
  if (!button || busy) return
  if (page === 'reports') recording = currentReport
  const { manual: id, actor, device, at } = button.dataset
  const form = button.closest('.breakpoint')
  manual = { id: JSON.parse(id), actor, device, at, phase: form.querySelector('[name=phase]').value,
    operator: form.querySelector('[name=operator]').value }
  try { await preview() }
  catch (error) {
    manual = undefined
    if (page === 'reports') recording = undefined
    throw error
  }
}))
$('cancelManual').onclick = handle(async () => { manual = recording ? false : undefined; await preview() })
$('leaveReplay').onclick = handle(async () => { recording = manual = undefined; await preview() })
async function preview(index) {
  const ticket = ++revision
  previewId = null
  availability()
  const options = recording ? { recording, manual } :
    index == null ? { ...settings(), manual } : { previewId: seeds.dataset.id, index }
  const data = await request('/api/live/preview', options)
  if (ticket !== revision) return
  selectPage('preview')
  previewId = data.previewId
  data.run.id = 'preview'
  if (index == null) {
    seeds.replaceChildren()
    seeds.dataset.id = previewId
    if (!recording) for (let i = 0; i < draft.runs; i++) seeds.add(new Option('Run ' + (i + 1) + ' · seed ' + (draft.seed + i), i))
  }
  seeds.hidden = seeds.length < 2
  const pause = data.visits.find(v => v.manual)
  controls.dataset.pause = pause?.visitId ?? ''
  if (pause) data.labels.first = pause.visitId
  await display(data)
  if (pause) {
    const person = data.people.find(p => p.id === pause.actor)
    const before = pause.manual.phase === 'before'
    const owner = pause.manual.operator === 'agent' ? 'Agent' : 'Human'
    message(`${recording ? 'Saved plan · ' : ''}${owner} breakpoint · #${pause.visitId} · ${person.name} on ${project.devices[pause.device]} · ${pause.at.slice(0,16).replace('T',' ')} UTC. ${before ? 'Pauses after entry. Resume performs the pending action.' : 'Pauses after this visit. Resume continues to the next visit.'}`)
  } else if (recording) {
    message('Saved plan · ' + recording + '. Run repeats this schedule in a fresh sandbox. Session decisions happen again during the run.')
  } else if (project.manualDevices && data.visits.some(v => project.manualDevices.includes(v.device)) && draft.runs === 1) {
    message('To take control, select a visit in Activity and set a breakpoint in the details panel.')
  }
  status(`${dirty && !recording ? 'Draft · ' : ''}${number(data.summary.planned)} ${data.summary.planned === 1 ? 'visit' : 'visits'} · ${data.run.days} ${data.run.days === 1 ? 'day' : 'days'} · seed ${data.run.seed}`)
  availability()
}
async function navigate(name) {
  if (name === 'preview') return preview()
  if (recording) {
    recording = manual = previewId = undefined
  }
  revision++
  selectPage(name)
  availability()
  progress()
  if (name === 'personas' || name === 'routines') return editLibrary(name)
  if (name === 'scenarios') return scenarioForm()
  if (name === 'reports') return reports()
  return followLive()
}
async function start() {
  if (busy || !previewId || page !== 'preview') return
  $('start').disabled = true
  const result = await request('/api/live/start', { previewId })
  previewId = null
  job = result.job
  busy = active(job)
  live = null
  await navigate('live')
  progress()
}
async function setup() {
  controls.hidden = !initial
  if (initial) {
    for (const [id, item] of Object.entries(initial.scenarios)) choice.add(new Option(item.name, id))
    choose(Object.hasOwn(project.scenarios, selectedScenario()) ? selectedScenario() : choice.value)
    for (const button of views) button.onclick = handle(() => navigate(button.dataset.page))
    window.onpopstate = handle(() => {
      const key = selectedScenario()
      if (key && key !== choice.value && Object.hasOwn(project.scenarios, key)) choose(key)
      readPreviewLink()
      return navigate(location.pathname.slice(1) || 'preview')
    })
    choice.onchange = handle(async () => {
      choose(choice.value)
      if (!['live','reports'].includes(page)) history.replaceState(null, '', '/' + page + '?scenario=' + encodeURIComponent(choice.value))
      await navigate(['live','reports'].includes(page) ? 'preview' : page)
    })
    $('reset').onclick = handle(async () => {
      Object.assign(project, structuredClone(initial))
      bulk.clear()
      dirty = false
      choose(choice.value)
      await navigate('preview')
    })
    $('save').onclick = handle(async () => {
      const others = Object.entries(project.scenarios).filter(([key, item]) =>
        item !== scenario && JSON.stringify(item.defaults) !== JSON.stringify(initial.scenarios[key].defaults))
      const saved = await request('/api/live/save', settings())
      Object.assign(initial, saved)
      Object.assign(project, structuredClone(saved))
      for (const [key, item] of others) project.scenarios[key].defaults = item.defaults
      dirty = others.length > 0
      choose(choice.value)
      await navigate(page === 'live' || page === 'reports' ? 'preview' : page)
      message('Saved the library and ' + scenario.name + '.' + (dirty ? ' Other drafts include ' + others.map(([, item])=>item.name).join(', ') : ''))
    })
    $('preview').onclick = handle(() => preview())
    seeds.onchange = handle(() => preview(+seeds.value))
    $('start').onclick = handle(start)
    $('stop').onclick = handle(async () => {
      job = (await request('/api/live/stop', { id: job.id })).job
      progress()
      availability()
    })
  }
  job = (await request('/api/adapter'))?.job
  busy = active(job)
  if (initial && busy && !selectedScenario() && project.scenarios[job.scenario]) choose(job.scenario)
  const target = location.pathname.slice(1)
  if (initial) readPreviewLink()
  await navigate(initial && Object.hasOwn(pages, target) ? target : !initial || busy ? 'live' : 'preview')
  if (busy) progress()
}
