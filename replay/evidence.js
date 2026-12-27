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
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
const date = (at) =>
  new Date(at).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const movie = $('recording')
let track,
  step,
  filter = 0,
  actor = '',
  limit,
  all = false,
  selected
const server = () => track.mode === 'server-only'
const name = (v) => v.displayName || v.actor
const tag = (v) => 'Day ' + v.day + ' · ' + name(v)
const pressed = (x, flag) => x.setAttribute('aria-pressed', String(flag))
const active = () => track.steps.filter((s) => (!filter || s.day === filter) && (!actor || s.actor === actor))

document.title = title + ' · Scenario Lab'
label('title', title)
label('description', description)
function select(i) {
  movie.pause()
  movie.removeAttribute('src')
  movie.load()
  all = false
  track = tracks[i]
  filter = 0
  actor = ''
  const tabs = $('tracks')
  tabs.replaceChildren(...tracks.map((v, j) => btn(v.label || v.platform, () => select(j), i === j)))
  tabs.hidden = tracks.length === 1
  label('mode', server() ? 'Server only' : 'Client + server')
  $('mode').classList.toggle('server', server())
  label('label', track.label || track.platform)
  const steps = track.steps
  const passed = steps.filter((v) => v.status === 'passed').length
  const count = new Set(steps.map((v) => v.actor)).size
  const days = new Set(steps.map((v) => v.day))
  const total = track.metrics ?? [
    [passed + ' / ' + steps.length, 'Checks passed'],
    [count, 'Profiles'],
    [days.size, 'Active days'],
    [(track.wallMs / 1000).toFixed(1) + ' s', 'Run time']
  ]
  $('totals').replaceChildren(...total.map((row) => fact(row, 'strong', 'small')))
  label('dateRange', steps.length ? date(steps[0].at) + ' – ' + date(steps.at(-1).at) + ' · UTC' : '')
  $('playAll').hidden = !track.movie
  label('context', track.context)
  label(
    'scope',
    track.scope ??
      (server()
        ? 'This run used server APIs only.'
        : 'Screens come from the connected app. Times in the timeline use the virtual clock.')
  )
  const actors = new Map(steps.map((v) => [v.actor, name(v)]))
  $('actor').replaceChildren(
    new Option('Everyone', ''),
    ...Array.from(actors, ([id, text]) => new Option(text, id))
  )
  list()
}
function list() {
  movie.pause()
  all = false
  const rows = active()
  const days = $('days')
  const reset = btn(
    'All',
    () => {
      filter = 0
      list()
    },
    !filter
  )
  reset.className = 'all'
  days.replaceChildren(reset)
  const counts = new Map()
  for (const row of track.steps) {
    if (actor && row.actor !== actor) continue
    const c = counts.get(row.day) ?? { n: 0, failed: false }
    c.n++
    c.failed ||= row.status === 'failed'
    counts.set(row.day, c)
  }
  const peak = Math.max(...Array.from(counts.values(), (c) => c.n))
  for (const [day, c] of counts) {
    const b = btn(
      day,
      () => {
        filter = day
        list()
      },
      day === filter
    )
    b.title = 'Day ' + day + ' · ' + c.n + (c.n === 1 ? ' activity' : ' activities')
    b.setAttribute('aria-label', b.title)
    if (c.failed) b.className = 'bad'
    const bar = el('i', '')
    bar.style.opacity = 0.22 + (0.78 * c.n) / peak
    b.append(bar)
    days.append(b)
  }
  label('events', rows.length + (rows.length === 1 ? ' event' : ' events'))
  const buttons = rows.map((row) => {
    const b = btn('', () => {
      choose(row, b)
      if (innerWidth < 701) $('detail').scrollIntoView({ block: 'start' })
    })
    b.className = 'item ' + row.status
    const top = el('span', tag(row))
    top.append(el('i', row.status === 'passed' ? '✓' : row.status))
    b.append(top, el('strong', row.name), el('small', row.summary || row.at.slice(11, 16) + ' UTC'))
    return b
  })
  $('list').replaceChildren(...buttons)
  $('list').scrollTop = 0
  $('detail').hidden = !rows.length
  if (rows.length)
    choose(
      rows.find((r) => r.status === 'failed') ?? rows[0],
      buttons[rows.findIndex((r) => r.status === 'failed')] ?? buttons[0]
    )
}
$('actor').onchange = (e) => {
  actor = e.target.value
  filter = 0
  list()
}
function showFrame(i) {
  all = false
  movie.pause()
  movie.hidden = true
  const shot = $('screen')
  const f = step.frames?.[i]
  shot.hidden = !f
  if (!f) return
  shot.onload = () => shot.parentElement.classList.toggle('portrait', shot.naturalHeight > shot.naturalWidth)
  shot.alt = tag(step) + ' · ' + f.label
  shot.src = f.image
  ;[...$('frames').children].forEach((b, j) => pressed(b, i === j))
  label('caption', f.caption ?? f.label)
}
function choose(row, b, keep = false) {
  if (selected) pressed(selected, false)
  step = row
  selected = b
  if (b) pressed(b, true)
  label('when', tag(row) + '  ·  ' + date(row.at) + '   ' + row.at.slice(11, 16) + ' UTC')
  label('action', row.name)
  label('status', row.status)
  $('status').classList.toggle('fail', row.status === 'failed')
  label('outcome', row.detail ?? '')
  $('capture').hidden = server() || (!row.frames?.length && !row.clip)
  const frames = row.frames ?? []
  $('frames').replaceChildren(...frames.map((f, i) => btn(f.label, () => showFrame(i))))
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
  $('screen').hidden = true
  $('capture').hidden = false
  limit = all ? Infinity : step.clip.endMs / 1000
  movie.currentTime = all ? 0 : step.clip.startMs / 1000
  for (const b of $('frames').children) pressed(b, false)
  label('caption', all ? 'Whole recording · ' + track.label : 'Selected visit · ' + tag(step))
  movie.play().catch(() => label('caption', 'Use the player controls to start the recording.'))
  movie.scrollIntoView({ block: 'nearest' })
}
movie.onloadedmetadata = () =>
  movie.parentElement.classList.toggle('portrait', movie.videoHeight > movie.videoWidth)
function update() {
  if (movie.hidden) return
  if (all) {
    const ms = movie.currentTime * 1000
    const i = track.steps.findIndex((r) => r.clip && r.clip.startMs <= ms && r.clip.endMs > ms)
    if (i >= 0 && step !== track.steps[i]) {
      const b = $('list').children[i]
      choose(track.steps[i], b, true)
      if (b) $('list').scrollTop = Math.max(0, b.offsetTop - $('list').firstElementChild.offsetTop - 90)
    }
  } else if (movie.currentTime >= limit && !movie.paused) {
    movie.pause()
    movie.currentTime = limit
  }
}
function advance() {
  update()
  if (!movie.paused) requestAnimationFrame(advance)
}
movie.onplay = advance
movie.ontimeupdate = update
$('play').onclick = () => play()
$('playAll').onclick = () => {
  actor = ''
  filter = 0
  $('actor').value = ''
  list()
  play(true)
}
select(0)
