'use strict'
const $ = (id) => document.getElementById(id)
const {
  ledger: { meta, players, events, checks, catalog, checkpoints: marks = [] },
  frames,
  ui = { kind: 'media' }
} = JSON.parse($('recording').textContent)
const isMedia = ui.kind === 'media'
const { days, turnDays, initialConfig, auth } = meta
const byId = new Map(players.map((p) => [p.id, p]))
const titleOf = new Map(catalog.map((c) => [c.id, c.title]))
const isHandoff = (e) => e.previousDevice && e.previousDevice !== e.device
const isStale = (e) => e.kind === 'sync' && e.accepted === false
const byDay = Object.groupBy(events, (e) => e.day)
const viewers = players.filter((p) => p.role === 'viewer')
const admins = players.filter((p) => p.role === 'admin')
const viewerDays = Array.from(
  { length: days },
  (_, i) => new Set((byDay[i + 1] || []).filter((e) => e.kind === 'visit').map((e) => e.player)).size
)
const changes = events.filter((e) => byId.get(e.player).role === 'admin')
const changeDays = new Set(changes.map((e) => e.day))
const small = matchMedia('(max-width:900px)')
const dateAt = (day) => new Date(Date.parse(meta.startDate + 'T00:00:00Z') + (day - 1) * 864e5)
const format = (day, opts = { month: 'short', day: 'numeric' }) =>
  dateAt(day).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' })
const longDate = (day) => format(day, { weekday: 'short', month: 'short', day: 'numeric' })
const n = (value) => value.toLocaleString('en-US')
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const clock = (sec) =>
  [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .slice(sec >= 3600 ? 0 : 1)
    .map((x, i) => (i ? String(x).padStart(2, '0') : x))
    .join(':')
const duration = (secs) =>
  secs < 60
    ? secs + 's'
    : secs < 3600
      ? Math.floor(secs / 60) + 'm'
      : Math.floor(secs / 3600) + 'h ' + (Math.floor(secs / 60) % 60) + 'm'
const groups = {
  watch: ['play', 'resume', 'offline', 'complete'],
  session: ['signin', 'refresh', 'expire', 'signout'],
  library: ['follow', 'unfollow', 'save', 'unsave', 'like', 'unlike'],
  social: ['chat', 'share'],
  sync: ['download', 'sync', 'offline'],
  admin: ['publish', 'withdraw', 'theme', 'feature']
}
const groupFor = (kind) => Object.keys(groups).find((k) => groups[k].includes(kind)) || 'other'
const summary = (rows) => {
  let seconds = 0
  const counts = {}
  for (const e of rows) {
    counts[e.kind] = (counts[e.kind] || 0) + 1
    if (['play', 'resume', 'offline'].includes(e.kind)) seconds += e.seconds
  }
  return { count: (k) => counts[k] || 0, seconds }
}
const meterCards = (data, cls) =>
  `<div class="${cls}">${data.map(([label, value]) => `<div><strong>${value}</strong><span class="caption">${label}</span></div>`).join('')}</div>`
const framesFor = (id, d) => frames.findIndex((f) => f.actorId === id && (f.day == null || f.day === d))
const firstDay = Math.min(days, turnDays)
const turnStart = (d) => Math.floor((d - 1) / turnDays) * turnDays + 1
const previousTurn = () => jump(Math.max(1, turnStart(day) - 1))
const nextTurn = (auto = false) => jump(Math.floor(day / turnDays) * turnDays + turnDays, auto)
let selected = players[0],
  day = days,
  tab = 'players',
  timer = 0,
  visible = [],
  turn = [],
  limit = 80,
  changed = [],
  savedFocus
let maxViewers = Math.max(1, ...viewerDays)
const rowAt = (rows, id) => rows.filter((e) => e.player === id)

function trend() {
  const scale = days <= 180 ? 8 : 4
  const chartW = days * scale
  const position = ((day - 1) / Math.max(1, days - 1)) * 100
  const mark = viewerDays
    .map((value, i) => {
      const selected = i + 1 <= day
      const active = selected && i + 1 >= turnStart(day)
      const barHeight = Math.max(2, (value / maxViewers) * 60)
      const x = i * scale
      const color = active ? '#fff' : selected ? '#7fefd1' : '#4c6970'
      const size = scale / 2
      return (
        `<rect x="${x}" y="${72 - barHeight}" width="${scale * 0.7}" height="${barHeight}" rx="1.5" fill="${color}"/>` +
        (changeDays.has(i + 1)
          ? `<path d="M${x + size} 1l${size} 5-${size} 5-${size}-5Z" fill="${selected ? '#ffb674' : '#b68a5f'}"/>`
          : '')
      )
    })
    .join('')
  $('trend').setAttribute('viewBox', `0 0 ${chartW} 72`)
  $('trend').innerHTML = mark
  $('pin').style.left = position + '%'
  $('period').textContent = `Turn ${Math.ceil(day / turnDays)} · ${dateAt(day).getUTCFullYear()}`
  $('date').textContent = longDate(day)
  $('day').textContent = `Day ${day} / ${days}`
  $('seek').value = day
  $('seek').setAttribute('aria-valuetext', longDate(day))
  $('prev').disabled = day <= firstDay
  $('next').disabled = day === days
  $('play').disabled = firstDay === days && day === days
}
function metrics() {
  const { count, seconds } = summary(visible)
  const extra = highlights(count)
  const stats = isMedia
    ? [
        ['visits', 'Visits', n(count('visit')), 'events', 'visits'],
        ['watch', 'Watched', duration(seconds), 'report'],
        ['check', 'Completions', n(count('complete')), 'events', 'complete'],
        ['session', 'Token refreshes', n(count('refresh')), 'events', 'refresh'],
        admins.length
          ? ['admin', 'Admin changes', n(changed.length), 'changes']
          : ['visits', 'Device handoffs', n(visible.filter(isHandoff).length), 'events', 'handoffs']
      ]
    : [
        ['visits', 'Visits', n(count('visit')), 'events', 'visits'],
        ...extra.slice(0, 2).map(([label, value]) => ['check', label, value, 'report']),
        ['session', 'Token refreshes', n(count('refresh')), 'events', 'refresh'],
        ['other', 'Events', n(visible.length), 'events']
      ]
  $('metrics').innerHTML = stats
    .map(
      ([id, label, value, dest, g]) => `<button class="metric" data-tab="${dest}" data-group="${g || 'all'}">
    <span class="symbol">${icon(id)}</span><span><span class="number">${value}</span><span class="caption">${label}</span></span>
  </button>`
    )
    .join('')
}
const binCount = Math.min(48, days)
function activityPath(rows) {
  const bins = Array(binCount).fill(0)
  for (const event of rows) bins[Math.floor((event.day - 1) * bins.length / days)]++
  const peak = Math.max(...bins)
  return bins.map((value, i) => value ? `M${i * 3 + 1.5} 20v-${Math.ceil(value / peak * 20)}` : '').join('')
}

function roster() {
  const history = Object.groupBy(visible, (e) => e.player)
  let count = 0
  for (const p of players) {
    const rows = history[p.id] ?? []
    const latest = rows.at(-1)
    const active = latest && latest.day >= turnStart(day)
    if (active && p.role === 'viewer') count++
    const tile = $('tile-' + p.id)
    tile.classList.toggle('active', Boolean(active))
    tile.setAttribute('aria-pressed', String(p === selected))
    const device = latest?.device || '—'
    const event = latest?.summary || 'No events yet'
    const date = latest ? latest.at.slice(0, 16).replace('T', ' ') + ' UTC' : ''
    tile.querySelector('.last-device').textContent = device
    tile.querySelector('.last-event').textContent = event
    tile.querySelector('time').textContent = date
    tile.querySelector('.volume').textContent = n(rows.length)
    tile.querySelector('path').setAttribute('d', activityPath(rows))
    tile.title = [
      p.name, p.id, active ? 'Active this turn' : 'Inactive this turn', device, event, date,
      n(rows.length) + (rows.length === 1 ? ' event' : ' events')
    ].filter(Boolean).join(' · ')
    tile.setAttribute('aria-label', tile.title)
  }
  if (players.length === 1) $('solo-log').innerHTML = feed(visible, { personal: true })
  $('presence').textContent = `${count} active this turn`
  const last = changed.at(-1)
  $('recent-change').textContent = last ? `${format(last.day)} · ${last.summary} →` : 'No changes yet'
  $('recent-change').disabled = !last
}

function eventCard(e, personal = false) {
  const p = byId.get(e.player),
    group = groupFor(e.kind)
  const side = `<span class="symbol ${group}">${icon(group)}</span>`
  const who = personal ? '' : `<button data-actor="${esc(p.id)}">${esc(p.name)}</button>·`
  const choice = e.options?.length
    ? `<details><summary>${e.scripted ? 'Scripted' : 'Chose'} ${esc(e.choice)} · ${e.options.length} options</summary>${esc(e.options.map((o) => o + (e.probabilities ? ' ' + e.probabilities[o] + '%' : '')).join(', '))}</details>`
    : ''
  const transition = isHandoff(e) ? esc(e.previousDevice) + ' → ' : ''
  const sync =
    e.kind === 'sync'
      ? ' · ' + esc(titleOf.get(e.content)) + ' · ' + clock(e.to) + ' on ' + esc(e.occurredAt?.slice(0, 10))
      : ''
  const progress = e.from == null ? '' : ` · ${clock(e.from)} → ${clock(e.to)}`
  const version = e.version == null ? '' : ` · Token v${esc(e.version)}`
  const media = frames.findIndex((f) => f.day === e.day && f.actorId === p.id)
  const button = media === -1 ? '' : `<button data-frame="${media}">Capture</button>`
  const date = `<button class="jump" data-day="${e.day}" title="Go to day ${e.day}">${format(e.day)} · ${esc(e.at.slice(11, 16))}</button>`
  const details = `<div class="item-meta">${who}${date} · ${transition}${esc(e.device)}${button}</div>`
  return `<div class="item">${side}<div class="item-body">${personal ? '' : details}<b class="item-summary">${esc(e.summary)}${progress}${version}${sync}</b>
    <p>${esc(e.reason)}</p>${personal ? details : choice}</div></div>`
}
function feed(rows, opts = {}) {
  if (!rows.length) return '<p class="empty">No activity in this period.</p>'
  const count = opts.personal ? 20 : limit
  const moreBtn =
    rows.length > count && !opts.personal
      ? `<button class="pill more" id="more">Show more · ${n(rows.length - count)} remaining</button>`
      : ''
  return (
    rows
      .slice(-count)
      .reverse()
      .map((e) => eventCard(e, opts.personal))
      .join('') + moreBtn
  )
}

function profile() {
  const { id, name, persona, interests, devices } = selected
  const personal = rowAt(visible, id)
  const isAdmin = selected.role === 'admin'
  const { count, seconds } = summary(personal)
  const hardware = devices
    .map(
      (d) =>
        `<span class="device">${icon(d === 'Web' ? 'other' : d === 'iPhone' || d === 'Android' ? 'phone' : 'tv')}${esc(d)}</span>`
    )
    .join('')
  const media = framesFor(id, day)
  $('detail').querySelector('.profile-id').textContent = id
  $('profile').innerHTML = `<div class="identity"><h3>${esc(name)}</h3><p>Persona · ${esc(persona)}</p></div>
    <div class="facts">${ui.profile && selected[ui.profile[0]] ? esc(selected[ui.profile[0]]) + '<br>' : ''}${interests.length ? 'Interests · ' + esc(interests.join(' · ')) : ''}</div>
    ${selected.goal ? `<div class="facts">Goal · ${esc(selected.goal)}</div>` : ''}
    <div class="gear">${hardware}${media === -1 ? '' : `<button class="device" data-frame="${media}">${icon('photo')} Capture</button>`}</div>`
  const meters = isAdmin
    ? [
        ['Changes', personal.length],
        ['Published', count('publish')],
        ['Config edits', count('theme') + count('feature')]
      ]
    : [
        ['Visits', count('visit')],
        isMedia ? ['Watched', duration(seconds)] : ['Days', new Set(personal.map((e) => e.day)).size],
        ['Refreshes', count('refresh')]
      ]
  const daysActive = Object.groupBy(personal, (e) => e.day)
  const ticks = viewerDays.map((_, i) => {
    const h = daysActive[i + 1] ? Math.min(30, 7 + daysActive[i + 1].length * 4) : 3
    return `<rect x="${i * 4}" y="${30 - h}" width="3" height="${h}" fill="${i + 1 === day ? '#132f35' : h > 3 ? (isAdmin ? '#d7964e' : '#0f8376') : '#d7e1e3'}"/>`
  })
  $('personal').innerHTML =
    meterCards(meters, 'mini-metrics') +
    `<svg viewBox="0 0 ${days * 4} 30" preserveAspectRatio="none" class="mini-trend" role="img" aria-label="Active on ${Object.keys(daysActive).length} days up to this turn">${ticks.join('')}</svg>`
  $('personal-feed').innerHTML = feed(personal, { personal: true })
  if (!small.matches) $('detail').style.height = $('board').offsetHeight + 'px'
}

function log() {
  const query = $('search').value.trim().toLowerCase()
  $('clear-date').hidden = !selectedDate
  if (selectedDate)
    $('clear-date').textContent = byId.get(selectedDate.id).name + ' · ' + longDate(selectedDate.day) + ' ×'
  const range = selectedDate
    ? events.filter((e) => e.day === selectedDate.day && e.player === selectedDate.id)
    : $('turn-only').checked
      ? turn
      : visible
  const group = $('group').value
  const rows = range.filter((e) => {
    const player = byId.get(e.player)
    const matches = {
      visits: e.kind === 'visit',
      complete: e.kind === 'complete',
      refresh: e.kind === 'refresh',
      handoffs: isHandoff(e),
      stale: isStale(e)
    }
    return (
      (group === 'all' || matches[group] || groups[group]?.includes(e.kind)) &&
      (!query ||
        [
          player.name,
          player.id,
          e.kind,
          e.device,
          e.previousDevice,
          e.summary,
          e.reason,
          titleOf.get(e.content)
        ].some((x) => x?.toLowerCase().includes(query)))
    )
  })
  $('event-count').textContent = `${n(rows.length)} matching · UTC`
  $('event-feed').innerHTML = feed(rows)
}
function configuration() {
  const prefs = { ...initialConfig }
  const available = new Set(catalog.filter((c) => c.available).map((c) => c.id))
  for (const e of changed) {
    if (e.kind === 'publish') available.add(e.content)
    if (e.kind === 'withdraw') available.delete(e.content)
    if (e.key) prefs[e.key] = e.value
  }
  document.querySelector('.as-of').textContent = 'As of ' + format(day)
  $('config').innerHTML = Object.entries({ ...prefs, titles: available.size })
    .map(([k, v]) => {
      const swatch = k === 'accent' && /^#[a-f0-9]{6}$/i.test(v) ? `<i style="background:${v}"></i>` : ''
      const value = typeof v === 'boolean' ? (v ? 'On' : 'Off') : esc(v)
      return `<span class="config-row">${esc(k[0].toUpperCase() + k.slice(1))} ${swatch}<strong>${value}</strong></span>`
    })
    .join('')
  $('change-count').textContent = `${changed.length} changes · UTC`
  $('change-feed').innerHTML = feed(changed)
}
function report() {
  const { count, seconds } = summary(visible)
  const visits = visible.filter((e) => e.kind === 'visit')
  const hardware = Object.groupBy(visits, (e) => e.device)
  const rows = Object.entries(hardware).sort((a, b) => b[1].length - a[1].length)
  const meters = rows
    .map(
      ([name, v]) =>
        `<div class="meter"><span>${esc(name)}</span><div><i style="width:${(v.length / rows[0][1].length) * 100}%"></i></div><b>${n(v.length)}</b></div>`
    )
    .join('')
  const fields = isMedia
    ? [
        ['Viewers', new Set(visits.map((e) => e.player)).size],
        ['Playbacks', n(count('play') + count('resume') + count('offline'))],
        ['Resumed', count('resume')],
        ['Watched', duration(seconds)],
        ['Saves', count('save')],
        ['Likes', count('like')],
        ['New follows', count('follow')],
        ['Downloads', count('download')],
        ['Offline plays', count('offline')],
        ['Syncs', count('sync')],
        ['Chats', count('chat')],
        ['Shares', count('share')]
      ]
    : highlights(count)
  const sessions = [
    ['Sign-ins', count('signin')],
    ['Refreshes', count('refresh')],
    ['Expiries', count('expire')],
    ['Sign-outs', count('signout')]
  ]
  $('report').innerHTML =
    `<div class="section-head"><h2>Engagement</h2><span>Through ${format(day)} · UTC</span></div>
    ${meterCards(fields, 'summary-grid')}
    <div class="drills" ${isMedia ? '' : 'hidden'}>
      <button data-tab="events" data-group="handoffs">${visible.filter(isHandoff).length} device handoffs →</button>
      <button data-tab="events" data-group="stale">${visible.filter(isStale).length} stale syncs ignored →</button>
    </div>
    <div class="section-head"><h2>Session lifecycle</h2><button id="auth-log" data-tab="events" data-group="session">Session log →</button></div>
    ${meterCards(sessions, 'summary-grid')}
    <p class="dim">${auth ? `Simulated tokens have ${esc(auth.accessDays)} days of access and a ${esc(auth.sessionDays)}-day session limit. ` : ''}No live credentials or analytics are used.</p>
    <div class="section-head"><h2>Visits by device</h2><span>${n(visits.length)} visits</span></div>
    ${meters || '<p class="empty">No visits yet.</p>'}
    ${planRows()}`
}
function board() {
  for (const page of ['players', 'calendar', 'changes', 'events', 'report']) $(page).hidden = page !== tab
  document
    .querySelectorAll('#tabs button')
    .forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab)))
  if (tab === 'players') roster()
  if (tab === 'calendar') timeline()
  if (tab === 'changes') configuration()
  if (tab === 'events') log()
  if (tab === 'report') report()
  profile()
}
function redraw() {
  visible = events.filter((e) => e.day <= day)
  turn = visible.filter((e) => e.day >= turnStart(day))
  changed = changes.filter((e) => e.day <= day)
  trend()
  metrics()
  board()
  $('play').innerHTML = icon(timer ? 'pause' : 'play')
  $('play').setAttribute('aria-label', timer ? 'Pause' : day === days ? 'Replay' : 'Play')
  $('play').title = `${$('play').getAttribute('aria-label')} (Space)`
}
function stop() {
  clearInterval(timer)
  timer = 0
  $('play').innerHTML = icon('play')
  $('play').setAttribute('aria-label', day === days ? 'Replay' : 'Play')
  $('play').title = $('play').getAttribute('aria-label') + ' (Space)'
}
function jump(d, auto = false) {
  selectedDate = undefined
  day = Math.min(days, Math.max(1, d))
  if (!auto || day === days) stop()
  limit = 80
  document.querySelectorAll('.scroll').forEach((el) => (el.scrollTop = 0))
  redraw()
}
function play() {
  if (timer) {
    stop()
    redraw()
    return
  }
  if (day === days) jump(firstDay)
  if (day === days) return
  timer = setInterval(() => nextTurn(true), 1000 / Number($('speed').value))
  redraw()
}
function closeProfile() {
  $('detail').classList.remove('open')
  $('backdrop').hidden = true
}
function inspect(id) {
  stop()
  selected = byId.get(id)
  board()
  $('personal-feed').scrollTop = 0
  if (small.matches) {
    savedFocus = document.activeElement
    $('detail').classList.add('open')
    $('backdrop').hidden = false
    $('close-profile').focus()
  }
}
function switchTab(target, group = 'all', query = '') {
  stop()
  selectedDate = undefined
  tab = target
  limit = 80
  $('group').value = group
  $('turn-only').checked = false
  $('search').value = query
  closeProfile()
  board()
  $('event-feed').scrollTop = 0
  $('change-feed').scrollTop = 0
}
function showDialog(title, html, gallery = false) {
  stop()
  $('dialog-title').textContent = title
  $('dialog-content').innerHTML = html
  $('dialog').classList.toggle('gallery', gallery)
  $('dialog').showModal()
  $('dialog').scrollTop = 0
}
function showGallery(index) {
  const images = frames.map(({ title, caption, day, actorId, image }, i) => {
    const context = [day ? 'Day ' + day : null, actorId ? esc(byId.get(actorId).name) : null]
      .filter(Boolean)
      .join(' · ')
    return `<figure id="shot-${i}"><figcaption><strong>${esc(title)}</strong>
      <p>${esc(caption)}</p>${context ? `<span class="dim">Linked scenario · ${context}</span>` : ''}</figcaption>
      ${image.startsWith('data:video') ? `<video controls preload="metadata" src="${image}" aria-label="${esc(title)}"></video>` : `<img src="${image}" alt="${esc(title)}">`}</figure>`
  })
  showDialog(
    'App captures',
    `<p>These captures are separate observations. All metrics and player actions in this replay are simulated.</p>${images.join('')}`,
    true
  )
  if (index != null) $('dialog').scrollTop = $('shot-' + index).offsetTop - 70
}
function showChecks() {
  const list = checks.map(
    (c) => `<div class="status ${c.passed ? '' : 'failed'}">
    ${icon(c.passed ? 'check' : 'warn')}<div><strong>${esc(c.name)} · ${c.passed ? 'Passed' : 'Failed'}</strong><p>${esc(c.detail)}</p></div></div>`
  )
  showDialog(
    'Simulation checks',
    `<p>Full ${days}-day run · Seed ${esc(meta.seed)}. These checks cover the simulated ledger. They do not verify live services or physical devices.</p>${list.join('')}`
  )
}
function init() {
  document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)))
  document.title = (meta.title || 'Playback') + ' · Scenario Lab'
  document.querySelector('.product').textContent = meta.title || meta.app || 'Playback'
  if (!admins.length) {
    document.querySelector('#tabs [data-tab="changes"]').hidden = true
    document.querySelector('.legend').hidden = true
    $('admin-title').parentElement.hidden = true
    $('admins').hidden = true
    document.querySelector('#legend .edited').hidden = true
  }
  if (!isMedia) {
    $('chart-label').textContent = 'Daily users'
    document.querySelector('#legend .key').hidden = true
    document.querySelector('#legend .boundary').textContent = 'Expiry'
    for (const option of Array.from($('group').options)) {
      if (!['all', 'visits', 'session', 'refresh'].includes(option.value)) option.remove()
    }
  }
  if (players.length === 1) {
    $('players').classList.add('solo')
    $('players').insertAdjacentHTML(
      'beforeend',
      '<div class="section-head"><h2>Recent activity</h2><button data-tab="events">All events →</button></div><div class="scroll" id="solo-log"></div>'
    )
  }
  $('mode').textContent = meta.preview ? 'Preview' : 'Simulated'
  $('window').textContent = format(1) + ' – ' + format(days)
  $('seek').max = days
  $('people').textContent = players.length
  $('viewer-title').textContent = `${isMedia ? 'Viewers' : 'Users'} · ${viewers.length}`
  $('admin-title').textContent = `Admins · ${admins.length}`
  $('footnote').textContent =
    `Simulated · ${meta.model === 'intent' ? 'Local intent model' : 'Weighted rules'} · Seed ${meta.seed} · ${turnDays} day${turnDays === 1 ? '' : 's'} per turn · ${n(events.length)} total events · UTC`
  const passed = checks.filter((c) => c.passed).length
  $('checks').classList.toggle('failed', passed !== checks.length)
  $('checks').innerHTML =
    `${icon(passed === checks.length ? 'check' : 'warn')} ${passed}/${checks.length} checks`
  if (frames.length) {
    $('captures').setAttribute('aria-label', 'View ' + frames.length + ' app captures')
    $('captures').hidden = false
    $('captures').innerHTML =
      `${icon('photo')} ${frames.length} <span class="long-label">capture${frames.length === 1 ? '' : 's'}</span>`
  }
  $('months').innerHTML = viewerDays
    .map((_, i) => {
      const minimumStep = Math.max(1, Math.ceil(days / 210))
      if (
        i &&
        (dateAt(i + 1).getUTCDate() !== 1 ||
          i < days / 8 ||
          i > days * 0.94 ||
          dateAt(i + 1).getUTCMonth() % minimumStep)
      )
        return ''
      return `<span style="left:${(i / days) * 100}%">${format(i + 1, { month: 'short' })}</span>`
    })
    .join('')
  for (const [id, rows] of [
    ['viewers', viewers],
    ['admins', admins]
  ]) {
    const heading = `<div class="columns" aria-hidden="true">
      <span>User</span><span>Device</span><span>Latest event</span><span>Events</span></div>`
    $(id).innerHTML = heading + rows.map((p) => `
      <button class="player" id="tile-${esc(p.id)}" data-actor="${esc(p.id)}">
        <span class="name"><b>${esc(p.name)}</b><small>${esc(p.id)}</small></span>
        <span class="last-device"></span>
        <span><span class="last-event"></span><time></time></span>
        <span class="activity">
          <svg aria-hidden="true" viewBox="0 0 ${binCount * 3} 20" preserveAspectRatio="none"><path/></svg>
          <span class="volume"></span>
        </span>
      </button>`).join('')
  }
  $('prev').onclick = previousTurn
  $('next').onclick = () => nextTurn()
  $('restart').onclick = () => jump(firstDay)
  $('play').onclick = play
  $('speed').onchange = () => {
    if (timer) {
      stop()
      play()
    }
  }
  $('seek').oninput = (e) => jump(Number(e.target.value))
  $('seek').onpointerdown = stop
  $('seek').onpointermove = (e) => {
    const rect = $('seek').getBoundingClientRect()
    const x = Math.min(rect.width, Math.max(0, e.clientX - rect.left))
    const i = Math.round(((days - 1) * x) / rect.width)
    const hint = $('hint')
    hint.textContent =
      longDate(i + 1) + ' · ' + viewerDays[i] + ' viewers' + (changeDays.has(i + 1) ? ' · Admin edit' : '')
    hint.hidden = false
    hint.style.left = Math.max(0, Math.min(x - hint.offsetWidth / 2, rect.width - hint.offsetWidth)) + 'px'
  }
  $('seek').onpointerleave = () => {
    $('hint').hidden = true
  }
  $('recent-change').onclick = () => switchTab('changes')
  $('only-player').onclick = () => switchTab('events', 'all', selected.name)
  for (const id of ['turn-only', 'search', 'group'])
    $(id).oninput = () => {
      stop()
      selectedDate = undefined
      limit = 80
      log()
      $('event-feed').scrollTop = 0
    }
  $('clear-date').onclick = () => {
    selectedDate = undefined
    log()
  }
  $('checks').onclick = showChecks
  $('captures').onclick = () => showGallery()
  $('close-dialog').onclick = () => $('dialog').close()
  $('backdrop').onclick = $('close-profile').onclick = () => {
    closeProfile()
    savedFocus?.focus()
  }
  small.onchange = closeProfile
  new ResizeObserver(() => {
    if (!small.matches) $('detail').style.height = $('board').offsetHeight + 'px'
  }).observe($('board'))
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    const { tab, day, actor, frame, group } = b.dataset
    if (day) jump(Number(day))
    if (actor) inspect(actor)
    if (tab) switchTab(tab, group)
    if (frame != null) showGallery(Number(frame))
    if (b.id === 'more') {
      limit += 80
      board()
    }
  })
  document.addEventListener('keydown', (e) => {
    if ($('dialog').open || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'Escape' && $('detail').classList.contains('open')) {
      closeProfile()
      savedFocus?.focus()
      return
    }
    if (e.target.closest('input,select,summary') || (e.key === ' ' && e.target.closest('button'))) return
    if (e.key === ' ') {
      e.preventDefault()
      play()
    }
    if (e.key === 'ArrowRight') nextTurn()
    if (e.key === 'ArrowLeft') previousTurn()
  })
  redraw()
}
init()
