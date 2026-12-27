const $ = (id) => document.getElementById(id)
const { title, description, tracks } = JSON.parse($('data').textContent)
const label = (id, value) => ($(id).textContent = value)
const el = (k, words) => {
  const n = document.createElement(k)
  n.textContent = words
  return n
}
const btn = (title, fn, pressed = false) => {
  const b = el('button', title)
  b.setAttribute('aria-pressed', String(pressed))
  b.onclick = fn
  return b
}
const fact = (item, k, v) => {
  const box = el('div', '')
  box.append(el(k, item[0]), el(v, item[1]))
  return box
}
const t = (ms) => {
  const s = Math.floor(ms / 1000)
  const fraction = String(Math.floor(ms) % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '')
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + (fraction ? '.' + fraction : '')
}
const date = (at) =>
  new Date(at).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const time = (ms) => (ms == null ? '—' : ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s')
const name = (v) => v.displayName || v.actor
const tag = (v) => 'Day ' + v.day + ' · ' + name(v)
const pressed = (x, flag) => x.setAttribute('aria-pressed', String(flag))
const modes = { 'server-only': 'Server only', 'client+server': 'Client + server', hybrid: 'Hybrid' }
const captures = { captured: 'With media', skipped: 'Capture skipped', missing: 'Capture missing' }
const movie = $('recording')
const filters = [...document.querySelectorAll('select')]
let track, step, limit, selected, timer
let all = false

document.title = title + ' · Scenario Lab'
label('title', title)
label('description', description)

function totals() {
  const steps = track.steps
  const count = (fn) => steps.filter(fn).length
  const observed = count((s) => !s.parent && s.observed)
  const gaps = steps.map((s) => s.clockGapMs).filter(Number.isFinite)
  const tracked = count((s) => s.renewed != null)
  const measured = (title, n) => (n && n < steps.length ? title + ' (' + n + ' measured)' : title)
  const rows = [
    [observed + ' / ' + track.planned, 'Observed / planned'],
    [count((s) => s.status === 'failed'), 'Failures'],
    [gaps.length ? Math.max(...gaps) + ' ms' : '—', measured('Peak clock gap', gaps.length)],
    [tracked ? count((s) => s.renewed) : '—', measured('Renewals', tracked)],
    [time(track.wallMs), 'Run time']
  ]
  $('totals').replaceChildren(...rows.map((row) => fact(row, 'strong', 'small')))
  const coverage = [
    ['Server only', count((s) => s.attempted && s.mode === 'server-only')],
    ['Client + server', count((s) => s.attempted && s.mode === 'client+server')],
    ['With media', count((s) => s.capture === 'captured')],
    ['Capture skipped', count((s) => s.capture === 'skipped')],
    ['Capture missing', count((s) => s.capture === 'missing')]
  ]
  const pending = count((s) => !s.attempted)
  if (pending) coverage.push(['No attempt', pending])
  $('coverage').replaceChildren(...coverage.map((v) => fact(v, 'span', 'b')))
  const metrics = track.metrics ?? [
    [new Set(steps.map((s) => s.actor)).size, 'Profiles'],
    [new Set(steps.map((s) => s.day)).size, 'Active days'],
    [count((s) => s.status === 'passed'), 'Checks passed']
  ]
  $('metrics').replaceChildren(...metrics.map(([value, key]) => fact([key, value], 'span', 'b')))
}

function options(id, title, values) {
  $(id).replaceChildren(
    new Option(title, ''),
    ...Array.from(new Map(values), ([id, text]) => new Option(text, id))
  )
}
function select(i) {
  movie.pause()
  movie.removeAttribute('src')
  movie.load()
  track = tracks[i]
  const tabs = $('tracks')
  tabs.replaceChildren(...tracks.map((v, j) => btn(v.label || v.platform, () => select(j), i === j)))
  tabs.hidden = tracks.length === 1
  label('mode', modes[track.mode])
  $('mode').classList.toggle('server', track.mode === 'server-only')
  label('label', track.label || track.platform)
  const steps = track.steps
  totals()
  label('dateRange', steps.length ? date(steps[0].at) + ' – ' + date(steps.at(-1).at) + ' · UTC' : '')
  $('playAll').hidden = !track.movie
  label('context', track.context)
  label(
    'scope',
    track.scope ??
      (track.mode === 'server-only'
        ? 'This run used server APIs only.'
        : 'Screens come from connected clients. Times in the timeline use the virtual clock.')
  )
  options(
    'day',
    'All days',
    steps.map((s) => [s.day, 'Day ' + s.day])
  )
  options(
    'actor',
    'Everyone',
    steps.map((s) => [s.actor, name(s)])
  )
  options(
    'device',
    'All devices',
    steps.filter((s) => s.device).map((s) => [s.device, s.device])
  )
  options(
    'event',
    'All actions',
    steps.map((s) => [s.action || s.name, s.action || s.name])
  )
  options(
    'route',
    'Both modes',
    steps.map((s) => [s.mode, modes[s.mode]])
  )
  options(
    'result',
    'All results',
    steps.filter((s) => s.status).map((s) => [s.status, s.status])
  )
  const media = steps.map((s) => [s.capture, captures[s.capture]])
  if (steps.some((s) => s.clip)) media.push(['clips', 'Video clips'])
  options('evidence', 'All captures', media)
  $('route').hidden = track.mode !== 'hybrid'
  $('device').hidden = $('device').options.length === 1
  list()
}

function days(rows) {
  const counts = new Map()
  for (const row of rows) {
    const c = counts.get(row.day) ?? { n: 0, failed: false }
    c.n++
    c.failed ||= row.status === 'failed'
    counts.set(row.day, c)
  }
  const peak = Math.max(...Array.from(counts.values(), (c) => c.n))
  const strip = $('days')
  const selectDay = (day) => {
    $('day').value = day
    list()
  }
  const reset = btn('All', () => selectDay(''), !$('day').value)
  reset.className = 'all'
  strip.replaceChildren(reset)
  for (const [day, c] of counts) {
    const b = btn(day, () => selectDay(day), day === Number($('day').value))
    b.dataset.day = day
    b.title = 'Day ' + day + ' · ' + c.n + (c.n === 1 ? ' activity' : ' activities')
    b.setAttribute('aria-label', b.title)
    if (c.failed) b.className = 'bad'
    const bar = el('i', '')
    bar.style.opacity = 0.22 + (0.78 * c.n) / peak
    b.append(bar)
    strip.append(b)
  }
}

function list() {
  movie.pause()
  all = false
  const { day, actor, device, event, route, evidence, result } = Object.fromEntries(
    filters.map((f) => [f.id, f.value])
  )
  const matches = track.steps.filter(
    (s) =>
      (!actor || String(s.actor) === actor) &&
      (!device || s.device === device) &&
      (!event || (s.action || s.name) === event) &&
      (!route || s.mode === route) &&
      (!result || s.status === result) &&
      (!evidence || (evidence === 'clips' ? s.clip : s.capture === evidence))
  )
  days(matches)
  const rows = day ? matches.filter((row) => row.day === Number(day)) : matches
  label('events', rows.length + (rows.length === 1 ? ' event' : ' events'))
  $('clear').disabled = !filters.some((f) => f.value)
  $('empty').hidden = !!rows.length
  label('empty', track.steps.length ? 'No events match these filters.' : 'No events recorded.')
  const buttons = rows.map((row) => {
    const b = btn('', () => {
      choose(row, b)
      if (innerWidth < 701) $('detail').scrollIntoView({ block: 'start' })
    })
    b.className = 'item ' + row.status
    const top = el('span', tag(row))
    top.append(el('i', row.status === 'passed' ? '✓' : row.status))
    const info = [modes[row.mode], row.device, row.clip ? 'Video' : captures[row.capture]]
    b.append(top, el('strong', row.name), el('small', info.filter(Boolean).join(' · ')))
    if (row.summary) b.append(el('small', row.summary))
    return b
  })
  $('list').replaceChildren(...buttons)
  $('detail').hidden = !rows.length
  const index = Math.max(
    0,
    rows.findIndex((row) => row.status === 'failed')
  )
  if (rows.length) choose(rows[index], buttons[index])
}
for (const control of filters) control.onchange = list
$('clear').onclick = () => {
  for (const control of filters) control.value = ''
  list()
}

function showFrame(i) {
  all = false
  movie.pause()
  movie.hidden = true
  const shot = $('screen')
  const f = step.frames?.[i]
  shot.hidden = !f
  label('caption', f?.caption ?? f?.label ?? '')
  if (!f) return
  shot.onload = () => shot.parentElement.classList.toggle('portrait', shot.naturalHeight > shot.naturalWidth)
  shot.alt = tag(step) + ' · ' + (f.label ?? step.name)
  shot.src = f.image
  ;[...$('frames').children].forEach((b, j) => pressed(b, i === j))
}
function choose(row, b, keep = false) {
  $('detail').classList.remove('between')
  if (selected) pressed(selected, false)
  step = row
  selected = b
  pressed(b, true)
  const strip = $('days')
  strip.querySelector('[aria-current]')?.removeAttribute('aria-current')
  const day = strip.querySelector('[data-day="' + row.day + '"]')
  day.setAttribute('aria-current', 'date')
  if (
    day.offsetLeft < strip.scrollLeft ||
    day.offsetLeft + day.offsetWidth > strip.scrollLeft + strip.clientWidth
  )
    strip.scrollLeft = day.offsetLeft - strip.clientWidth / 2
  const list = $('list')
  if (b.offsetTop < list.scrollTop || b.offsetTop + b.offsetHeight > list.scrollTop + list.clientHeight)
    list.scrollTop = b.offsetTop - 3
  label('when', tag(row) + '  ·  ' + date(row.at) + '   ' + row.at.slice(11, 16) + ' UTC')
  label('action', row.name)
  label('status', row.status ?? 'Unknown')
  $('status').classList.toggle('fail', row.status === 'failed')
  label(
    'path',
    [modes[row.mode], row.platform, row.device, captures[row.capture]].filter(Boolean).join(' · ')
  )
  label('reason', row.reason ?? '')
  label('outcome', row.detail ?? '')
  const readings = [
    ['Receipt', row.observed ? 'Observed' : row.attempted ? 'Missing' : 'No attempt'],
    ['Clock gap', row.clockGapMs == null ? '—' : row.clockGapMs + ' ms'],
    ['Renewal', row.renewed == null ? '—' : row.renewed ? 'Yes' : 'No'],
    ['Run time', time(row.wallMs)]
  ]
  $('readings').replaceChildren(...readings.map((v) => fact(v, 'small', 'b')))
  $('capture').hidden = !keep && row.capture !== 'captured'
  const frames = row.frames ?? []
  $('frames').replaceChildren(
    ...frames.map((f, i) => btn(f.label ?? 'Screen ' + (i + 1), () => showFrame(i)))
  )
  $('play').hidden = !row.clip
  if (row.clip) label('play', '▶  ' + t(row.clip.startMs) + ' – ' + t(row.clip.endMs))
  $('facts').replaceChildren(...(row.facts ?? []).map((pair) => fact(pair, 'small', 'b')))
  const proof = row.proof ?? []
  $('receipts').hidden = !proof.length
  $('receipts').open = false
  label('proof', row.heading ?? 'View receipts')
  $('observed').replaceChildren(...proof.map((pair) => fact(pair, 'span', 'b')))
  if (!keep) showFrame(frames.length - 1)
}
function play(whole = false) {
  if (!track.movie) return
  all = whole
  if (!movie.getAttribute('src')) movie.src = track.movie
  movie.hidden = false
  if (movie.readyState) movie.onloadedmetadata()
  $('screen').hidden = true
  $('capture').hidden = false
  limit = all ? Infinity : step.clip.endMs / 1000
  movie.currentTime = all ? 0 : step.clip.startMs / 1000
  for (const b of $('frames').children) pressed(b, false)
  label(
    'caption',
    all ? 'Whole recording · ' + (track.label || track.platform) : 'Selected visit · ' + tag(step)
  )
  movie.play().catch((error) => {
    if (error.name !== 'AbortError') label('caption', 'Use the player controls to start the recording.')
  })
  movie.scrollIntoView({ block: 'nearest' })
}
movie.onloadedmetadata = () =>
  movie.parentElement.classList.toggle('portrait', movie.videoHeight > movie.videoWidth)
function update() {
  if (movie.hidden) return
  if (all) {
    const ms = movie.currentTime * 1000
    const i = track.steps.findIndex((r) => r.clip && r.clip.startMs <= ms && r.clip.endMs > ms)
    if (i < 0) {
      if (selected) {
        pressed(selected, false)
        selected = null
        $('detail').classList.add('between')
        $('days').querySelector('[aria-current]')?.removeAttribute('aria-current')
      }
    } else if (!selected || step !== track.steps[i]) choose(track.steps[i], $('list').children[i], true)
  } else if (movie.currentTime >= limit && !movie.paused) {
    movie.pause()
    movie.currentTime = limit
  }
}
function advance() {
  cancelAnimationFrame(timer)
  update()
  if (!movie.paused) timer = requestAnimationFrame(advance)
}
movie.onplay = advance
movie.ontimeupdate = update
$('play').onclick = () => play()
$('playAll').onclick = () => {
  $('clear').onclick()
  play(true)
}
select(0)
