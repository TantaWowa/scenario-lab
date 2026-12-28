const bar = document.createElement('section')
bar.id = 'liveBar'
bar.hidden = true
bar.innerHTML = `<div class="tag"><i></i><span id="phase"></span></div>
  <div class="now"><strong id="now"></strong><small id="where"></small></div>
  <button id="transferManual" hidden></button>
  <button id="resumeManual" hidden>Resume scenario</button>
  <button id="followLive">Follow live</button><div id="position"></div><progress id="progress"></progress>`
controls.after(bar)
for (const action of ['transfer', 'resume']) $(action + 'Manual').onclick = handle(async () => {
  if (!job?.manual) return
  const { id, manual } = job
  const settings = { id, visitId: manual.visitId }
  if (action === 'transfer') settings.operator = manual.operator === 'agent' ? 'human' : 'agent'
  $('transferManual').disabled = $('resumeManual').disabled = true
  try {
    job = (await request('/api/live/' + action, settings)).job
    progress()
  } finally { $('transferManual').disabled = $('resumeManual').disabled = false }
})
let view, dispose, previous, media = {}, assets, inspecting = false
function unmount() {
  $('movies').replaceChildren()
  if ($('sheet').open) $('close')?.click()
  dispose?.()
  view?.abort()
  previous = null
  dispose = null
  $('filters').replaceChildren()
}
async function display(data, follow = false) {
  if (!data?.visits?.length) return
  const ticket = revision
  const files = data.visits.flatMap(v => v.evidence?.map(e => e.file) ?? [])
  const key = data.run.id + ':' + files.join(',')
  if (assets !== key) {
    const next = files.length ? await request('/api/live/' + data.run.id + '/media') : {}
    if (ticket !== revision) return
    media = next
    assets = key
  }
  if (data.run.id !== previous?.id || !follow) unmount()
  else {
    dispose?.()
    view?.abort()
  }
  $('replay').hidden = false
  document.querySelector('header .right').hidden = false
  view = new AbortController()
  dispose = mount({ ...data, media }, view.signal, follow)
  previous = data.run
}
async function reports() {
  currentReport = null
  const list = await request('/api/live/runs')
  if (page !== 'reports') return
  status('Select a report to explore or rerun')
  panel.innerHTML = `<div class="sectionHeading"><h2>Reports</h2><span>${list.length} saved runs</span></div>
    <div id="saved">${list.map((item, i) => `<button data-report="${i}"><span><b>${esc(item.caption || item.id)}</b>
    <small>${esc(new Date(item.mtimeMs).toLocaleString())} · seed ${esc(item.seed)} · ${item.days || '—'} days${item.checksum?' · plan '+esc(item.checksum.slice(0,12)):''}</small>
    <small>${[item.manual && 'Manual control at #' + esc(item.manual), item.losses && 'Session lost · ' + number(item.losses),
      item.recoveries && 'Session restored · '+ number(item.recoveries)].filter(Boolean).join(' · ')}</small></span>
    <span>${number(item.attempted)} / ${number(item.planned)} attempts</span>
    <strong>${item.interrupted ? 'Interrupted' : item.stopped ? 'Stopped' : 'Replay'} ›</strong></button>`).join('') || '<p>No saved runs yet.</p>'}</div>`
  async function show(report) {
    currentReport = report.id
    const data = await request('/api/live/' + report.id)
    if (page !== 'reports' || report.id !== currentReport) return
    panel.innerHTML = `<div class="sectionHeading"><button id="backReports">‹ All reports</button>
      ${project?.replay ? '<button id="replayPlan" class="primary">Preview saved plan</button>' : ''}
      <a href="/api/live/${esc(report.id)}/export" class="download" download="${esc(report.id)}.zip">Export interactive HTML + assets (.zip)</a>
      <a href="/api/live/${esc(report.id)}" download="${esc(report.id)}.json">Download activity JSON</a></div>`
    $('backReports').onclick = handle(() => {
      history.pushState(null, '', '/reports')
      return navigate('reports')
    })
    if ($('replayPlan')) $('replayPlan').onclick = handle(async () => {
      manual = undefined
      recording = report.id
      try { await preview() }
      catch (error) { recording = undefined; throw error }
    })
    await display(data)
    status(data.labels.label + ' · ' + report.id)
  }
  panel.onclick = handle(async event => {
    const button = event.target.closest('[data-report]')
    if (!button) return
    const report = list[button.dataset.report]
    history.pushState(null, '', '/reports?run=' + encodeURIComponent(report.id))
    await show(report)
  })
  const id = new URLSearchParams(location.search).get('run')
  if (id) {
    const report = list.find(item => item.id === id)
    if (report) await show(report)
    else message('This saved run is unavailable here.', true)
  }
}
function progress() {
  const current = live?.run && (!busy || job.id === live.run.id) ? live : null
  bar.hidden = !busy && !inspecting && (job?.state === 'failed' || !current?.run.running)
  if (bar.hidden) return
  const input = current?.run.active?.at(-1)
  const v = input ? current.visits.find(v => v.visitId === input.visitId) : current?.visits.findLast(v => v.attempted)
  const person = current?.people.find(p => p.id === v?.actor)
  $('phase').textContent = job?.state === 'stopping' ? 'Stopping' : !current ? 'Starting'
    : current.run.finishing ? 'Saving video' : !current.run.running ? busy ? 'Saving' : current.labels.label : 'Live'
  const device = (v?.source === 'server' ? 'API · ' : '') + (current?.labels.devices?.[v?.device]?.label || v?.device)
  const date = v && new Date(input?.at ?? v.at).toLocaleString('en-US', { timeZone:'UTC', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false })
  const action = v?.types?.at(-1) ?? v?.action
  $('now').textContent = v ? [date + ' UTC', person?.name, device, current.labels.actions[action] || action].join('   /   ') : 'Preparing the app and sessions…'
  const prefix = job?.runs ? (project?.scenarios[job.scenario]?.name || 'Saved plan') + ' · Run ' + job.index + ' of ' + job.runs + ' · ' : ''
  const seconds = Math.floor((current?.run.elapsed ?? 0) / 1000)
  const elapsed = Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's'
  $('where').textContent = prefix + 'Seed ' + (busy ? job.seed : current.run.seed) + (current ? ' · ' + elapsed + ' elapsed' : '')
  $('transferManual').hidden = $('resumeManual').hidden = !job?.manual
  if (job?.manual) {
    const { actor, visitId, name, until, at, phase, operator } = job.manual
    $('transferManual').textContent = operator === 'agent' ? 'Hand to human' : 'Hand to agent'
    $('phase').textContent = operator === 'agent' ? 'Agent control' : 'Human control'
    $('now').textContent = [current?.people.find(p => p.id === actor)?.name || actor, name, at.slice(0,16).replace('T',' ')+' UTC'].join(' · ')
    $('where').textContent = (phase === 'before' ? 'Paused before the action on #' : 'Paused after visit #') +
      visitId + '. Use the open simulator. Resume or stop by ' + new Date(until).toLocaleTimeString() + ' local time.'
  }
  const track = $('progress')
  if (current) {
    track.max = current.summary.planned
    track.value = current.summary.attempted
    $('position').textContent = 'Visit ' + number(track.value) + ' of ' + number(track.max)
  } else {
    track.removeAttribute('value')
    $('position').textContent = ''
  }
  $('followLive').hidden = page === 'live' && !inspecting
  $('followLive').textContent = !busy ? 'See final report' : 'Follow live'
}
async function latest() {
  const response = await fetch('/api/live')
  if (response.status === 404) return null
  if (!response.ok) throw Error('Could not read the live activity')
  const data = await response.json()
  if (job?.runs && job.id !== data.run.id) return null
  if (job?.manual?.transfers) {
    const visit = data.visits.find(v => v.visitId === job.manual.visitId)
    if (visit?.manual) visit.manual.transfers = job.manual.transfers
  }
  return data
}
async function followLive() {
  inspecting = false
  unmount()
  $('replay').hidden = true
  document.querySelector('header .right').hidden = true
  status(busy ? 'Run in progress' : 'No active run · preview a plan to start')
  live = await latest()
  await renderLive()
}
async function renderLive() {
  progress()
  if (page !== 'live') return
  if (job?.state === 'failed') message(job.error || 'Run interrupted', true)
  if (!busy && inspecting) status('Inspecting earlier activity')
  if (!live || inspecting || $('filters').querySelector('select:open, details[open]') || $('dateRange').matches(':active')) return
  const r = live.run
  if (previous?.id === r.id && previous.elapsed === r.elapsed && previous.running === r.running) return
  status(job?.manual ? 'Paused for manual control' : r.running ? 'Run in progress' : live.labels.label + ' · ' + number(live.summary.attempted) + ' visits')
  await display(live, true)
}
$('followLive').onclick = handle(() => navigate('live'))
function inspectReplay(e) {
  if (page !== 'live' || !busy || inspecting || e.target.closest('#sheet,#filters')) return
  if (e.type === 'keydown' && !/^(Arrow|Page|Home|End)/.test(e.key)) return
  if (!e.target.closest('#replay button,#dateRange,#replay [data-day],header .right button')) return
  inspecting = true
  progress()
}
document.addEventListener('click', inspectReplay)
for (const event of ['pointerdown','wheel','keydown']) $('dateRange').addEventListener(event, inspectReplay, { capture:true })
async function poll() {
  try {
    const next = (await request('/api/adapter'))?.job
    const started = !busy && active(next)
    const ended = busy && !active(next)
    job = next
    busy = active(job)
    if (started && page === 'live') await followLive()
    if (started || ended) availability()
    if (busy || ended || (page === 'live' && !initial)) {
      live = await latest()
      await renderLive()
      if (ended && page === 'reports' && !currentReport) await reports()
    }
  } catch (error) { message(error.message, true) }
  setTimeout(poll, busy ? Math.max(550, (live?.summary.planned || 0) / 5) : 1800)
}
setup().catch(error => message(error.message, true)).finally(poll)
