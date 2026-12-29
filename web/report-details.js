'use strict'

function dayTimeline(body, entries, refresh) {
  const days = new Map()
  for (const entry of entries) {
    const date = new Date(entry.row.at).toISOString().slice(0, 10)
    if (!days.has(date)) days.set(date, [])
    days.get(date).push(entry)
  }
  const start = days.keys().next().value
  if (days.size === 1) {
    const label = document.createElement('b')
    label.textContent = shortDate(start) + ' · UTC'
    body.append(label)
    return () => entries
  }
  const finish = entries.at(-1).row.at
  const end = new Date(finish).toISOString().slice(0, 10)
  const offset = date => (Date.parse(date) - Date.parse(start)) / 86400000
  const span = offset(end) + 1
  const peak = [...days.values()].reduce((max, list) => Math.max(max, list.length), 1)
  const strip = document.createElement('div')
  strip.className = 'days'
  const bars = [...days].map(([date, list]) => {
    const height = 48 * list.length / peak
    return `<g data-day="${date}"><title>${date} · ${list.length}</title>
      <rect x="${offset(date)}" width="1" height="48" fill="transparent"></rect>
      <rect x="${offset(date) + .06}" y="${48 - height}" width=".88" height="${height}"></rect></g>`
  }).join('')
  strip.innerHTML = `<div class="row"><b>${number(span)} days</b>
    ${select('Day in UTC', 'day', '', [['', 'All days'], ...[...days].map(([date, rows]) => [date, date + ' · ' + rows.length])])}</div>
    <svg viewBox="0 0 ${span} 48" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>
    <div class="row"><span>${shortDate(start)}</span><span>${shortDate(end)}</span></div>`
  body.append(strip)
  const picker = strip.querySelector('select')
  picker.onchange = () => {
    for (const bar of strip.querySelectorAll('g')) bar.classList.toggle('chosen', picker.value === bar.dataset.day)
    refresh()
  }
  strip.querySelector('svg').onclick = event => {
    const date = event.target.closest('g')?.dataset.day
    if (!date) return
    picker.value = picker.value === date ? '' : date
    picker.onchange()
  }
  return () => days.get(picker.value) ?? entries
}

function recordList(body, entries, kind) {
  body.replaceChildren()
  if (!entries.length) {
    body.textContent = kind === 'evidence' ? 'No reviewed media for these visits.' : 'No matching records.'
    return
  }
  const query = document.createElement('input')
  query.type = 'search'
  query.placeholder = 'Find a visit, actor, device or item'
  query.setAttribute('aria-label', query.placeholder)
  const count = document.createElement('span')
  count.className = 'count'
  count.setAttribute('role', 'status')
  const list = document.createElement('div')
  const more = document.createElement('button')
  more.className = 'link'
  more.textContent = 'Show more records'
  const results = document.createElement('div')
  results.className = 'row search'
  if (entries.length > 3) results.append(query)
  results.append(count)
  const selected = kind === 'timeline' ? dayTimeline(body, entries, filter) : () => entries
  body.append(results, list, more)
  function filter() {
    list.replaceChildren()
    const search = query.value.trim().toLowerCase()
    const all = selected()
    const exact = all.filter(({ row }) => row.visitId?.toLowerCase?.() === search)
    const matches = !search ? all : exact.length ? exact : all.filter(({ row, previous }) =>
      [row, previous].some(item => item && Object.values(item).some(value =>
        value != null && typeof value !== 'object' && String(value).toLowerCase().includes(search))))
    count.textContent = number(matches.length) + (matches.length === 1 ? ' record' : ' records')
    let rendered = 0
    function next() {
      const end = Math.min(rendered + 12, matches.length)
      while (rendered < end) {
        const entry = matches[rendered++]
        const details = document.createElement('details')
        details.innerHTML = '<summary>' + entryTitle(entry) + '</summary>'
        details.ontoggle = () => {
          if (details.open && details.children.length === 1) entryDetail(details, entry)
          if (!details.open) details.querySelectorAll('video').forEach(clip => clip.pause())
        }
        list.append(details)
        if (!kind && matches.length === 1) details.open = true
      }
      more.hidden = end >= matches.length
    }
    more.onclick = next
    next()
  }
  query.oninput = filter
  filter()
}

function entryTitle({ row, table, previous, comparison }) {
  const date = row.at && Number.isFinite(Date.parse(row.at)) ? new Date(row.at).toISOString().slice(0, 16).replace('T', ' ') : ''
  const state = comparison ? comparison.missing ? 'missing' : comparison.passed ? 'passed' : 'failed' : row.status
  const title = joinText(row.actor, row.action, row.item, table === 'evidence' ? row.kind : row['capture.point'])
  const time = joinText(date, row.visitId, previous && previous.device + ' → ' + row.device,
    table === 'evidence' && row.start != null ? row.start + '–' + row.end + ' s' : '')
  const origin = joinText(row.source === 'server' ? 'Server only' : row.source, row.device)
  return `<span class="entry"><span><b>${esc(title || table)}</b><small>${esc(time)}</small></span>
    <span>${esc(origin)}</span>${state ? `<span class="pill ${['recorded', 'passed'].includes(state) ? '' : 'bad'}">${esc(state)}</span>` : ''}</span>`
}

function facts(row, fields) {
  const values = Object.entries(fields).map(([name, rule]) =>
    `<div><dt>${esc(name)}</dt><dd>${esc(format(row[name], rule.unit))}</dd></div>`)
  return `<dl>${values.join('')}</dl>`
}

function comparisonText(check) {
  const { expected, actual, unit } = check
  const wanted = expected?.not !== undefined ? 'anything except ' + format(expected.not, unit)
    : format(expected?.equals ?? expected, unit)
  const tolerance = check.tolerance ?? expected?.tolerance
  return joinText(check.name, 'Expected ' + wanted + (tolerance == null ? '' : ' ± ' + format(tolerance, unit)),
    'Observed ' + format(actual, unit))
}

function visitDetail(row) {
  const checks = row.checks.map(check => {
    const comparison = 'expected' in check || 'actual' in check
    const status = check.missing || (comparison && check.actual == null) ? 'Missing' : check.passed ? 'Passed' : 'Failed'
    return `<p><b>${status}</b> · ${esc(comparison ? comparisonText(check) : joinText(check.name, check.detail))}
      <small>${esc(check.evidence)}</small></p>`
  })
  const readings = row.readings.map(reading => `<p>${esc(joinText(reading.name, format(reading.value, reading.unit),
    reading.source, 'Attempt ' + reading.attempt, reading.at, reading.stale && 'Stale' || ''))}
    <small>${esc(joinText(reading.occurredAt && 'Occurred ' + reading.occurredAt,
      reading.receivedAt && 'Received ' + reading.receivedAt, reading.originVisitId && 'Source visit ' + reading.originVisitId))}</small></p>`)
  const history = row.history.map(attempt => `<p>${esc(joinText('Recorded attempt ' + attempt.attempt, attempt.source,
    attempt.at, attempt.attempted ? attempt.error || attempt.passed === false ? 'Error' : 'Recorded' : 'Not attempted',
    attempt.retry ? 'Retried' : '', attempt.error))}<small>${esc(attempt.evidence)}</small></p>`)
  const relevant = Object.fromEntries(Object.entries(snapshot.report.tables.visits.fields)
    .filter(([name]) => !name.includes('.') || name in row))
  return `<h4>Visit ${esc(row.visitId)}</h4><small>${esc(row.parentVisitId ? 'Follow-up to ' + row.parentVisitId : row.planEvidence)}</small>
    ${row.issues.map(reason => `<p class="failed">${esc(reason)}</p>`).join('')}
    ${checks.join('')}${readings.join('')}${history.join('')}${facts(row, relevant)}`
}

function entryDetail(details, { row, table, previous, comparison }) {
  const content = document.createElement('div')
  content.className = 'reading'
  if (comparison) {
    const description = document.createElement('p')
    description.textContent = comparisonText(comparison)
    content.append(description)
  }
  if (table === 'evidence') addMedia(content, row)
  const linked = new Set()
  for (const record of [previous, row].filter(Boolean)) {
    if (table !== 'visits') content.insertAdjacentHTML('beforeend', facts(record, snapshot.report.tables[table].fields))
    for (const id of [record.originVisitId, record.visitId]) {
      const visit = visits.get(id)
      if (!visit || linked.has(visit)) continue
      linked.add(visit)
      if (visit['capture.point']) locationDetail(content, visit)
      content.insertAdjacentHTML('beforeend', visitDetail(visit))
      if (table !== 'evidence') for (const proof of visit.evidence) addMedia(content, proof)
    }
  }
  details.append(content)
}

const locationIssues = {
  disabled: 'Capture disabled for this visit.',
  'server-only': 'Server only. No device screen was recorded.',
  'device-unavailable': 'Device unavailable.',
  'content-unavailable': 'Content changed or unavailable.',
  'session-expired': 'The device session expired.',
  'checkpoint-unavailable': 'Checkpoint unavailable. No historical state confirmed.',
  mismatch: 'The app, session, screen, item, position or clock did not match.',
  unavailable: 'Could not confirm the destination or obtain a reviewed image.'
}

function locationDetail(content, visit) {
  const panel = document.createElement('div')
  panel.className = 'location'
  const status = visit['location.status']
  const screen = visit['location.screen']
  const point = visit['capture.point']
  const stamp = visit['location.at']?.replace('T', ' ').replace(/(\.000)?Z$/, ' UTC')
  const summary = joinText(visit['capture.timing'], visit.source, visit.device, stamp)
  panel.innerHTML = `<span class="overline">Recorded visit · ${esc(visit.visitId)}</span>
    <h3>${esc(joinText(screen, point))}</h3><small>${esc(summary)}</small>`
  content.append(panel)
  if (!screen || !['captured', 'deferred'].includes(status)) {
    const reason = visit.source === 'server' ? 'server-only' : status
    return panel.append(locationIssues[reason] ?? 'No observed location for this visit.')
  }
  const history = document.createElement('div')
  history.className = 'later'
  history.dataset.visit = visit.visitId
  if (visit.source === 'device') editor?.location(panel, visit)
  else panel.append('Fixture reading only.')
  panel.append(history)
  for (const entry of snapshot.later ?? []) {
    if (entry.visitId === visit.visitId) showAttempt(history, entry)
  }
}

function showAttempt(history, entry) {
  const { visitId, status, device, sourceDevice, screen, at, provenance, image } = entry
  const figure = document.createElement('figure')
  const action = image ? 'Later screenshot' : status === 'reopened' ? 'Reopened later' : 'Unverified attempt'
  const mode = provenance === 'restored' ? 'Verified checkpoint restoration' :
    provenance === 'recreated' ? 'Current-state recreation' : locationIssues[status]
  const source = joinText('From ' + visitId, sourceDevice + ' → ' + device, screen)
  const time = at.replace('T', ' ').replace('Z', ' UTC')
  figure.innerHTML = `<figcaption><strong>${action}</strong> · ${esc(mode)}
    <small>${esc(source)}<br>${esc(time)}</small></figcaption>`
  if (image) {
    const still = document.createElement('img')
    still.alt = 'Later screenshot of ' + screen + ' on ' + device
    still.onerror = () => still.replaceWith('Screenshot unavailable or unsupported.')
    still.src = image
    figure.append(still)
  }
  history.prepend(figure)
}

function addMedia(content, { file, start, end, attempt }) {
  const data = snapshot.media[file]
  const figure = document.createElement('figure')
  const caption = document.createElement('figcaption')
  caption.textContent = joinText(file, 'Attempt ' + attempt, start != null ? start + '–' + end + ' s' : '')
  figure.append(caption)
  content.append(figure)
  if (!data) return figure.append('Media file unavailable.')
  const clip = data.startsWith('data:video/')
  const player = document.createElement(clip ? 'video' : 'img')
  player.onerror = () => player.replaceWith('Media unavailable or unsupported.')
  if (clip) {
    player.controls = true
    player.preload = 'metadata'
    player.playsInline = true
    if (start != null) {
      player.onloadedmetadata = () => {
        if (start >= player.duration) return player.replaceWith('Clip interval unavailable.')
        player.currentTime = start
      }
      player.onplay = () => {
        if (player.currentTime < start || player.currentTime >= end) player.currentTime = start
      }
      player.ontimeupdate = player.onseeking = () => {
        if (player.currentTime < start) player.currentTime = start
        else if (player.currentTime >= end) {
          player.pause()
          if (player.currentTime > end) player.currentTime = end
        }
      }
    }
  } else player.alt = 'Reviewed screenshot · ' + file
  player.src = data + (clip && start != null ? '#t=' + start + ',' + end : '')
  figure.append(player)
}
