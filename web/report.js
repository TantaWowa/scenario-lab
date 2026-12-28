'use strict'

const kinds = {
  count: 'Count', total: 'Total', trend: 'Trend', breakdown: 'Breakdown', comparison: 'Comparison',
  transition: 'Transition', timeline: 'Journey timeline', evidence: 'Evidence'
}
const format = (v, unit) => {
  if (v == null) return 'Missing'
  const text = typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 12 }) :
    typeof v === 'object' ? JSON.stringify(v) : String(v)
  return text + (unit ? ' ' + unit : '')
}
const labelFor = view => view.title ?? view.id.replace(/[-_]+/g, ' ')
  .replace(/([a-z])([A-Z])/g, (_, a, b) => a + ' ' + b.toLowerCase()).replace(/^./, c => c.toUpperCase())
const shortDate = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const joinText = (...items) => items.filter(v => v != null && v !== '').join(' · ')
const rowsFor = (table, indices) => indices.map(index => ({ table, row: snapshot.report.tables[table].rows[index] }))
let snapshot, editor, activeSection = 0, visits

function showReport(data, section = 0) {
  snapshot = data
  const { project, summary, tables } = data.report
  const rows = tables.visits.rows
  visits = new Map(rows.map(row => [row.visitId, row]))
  const dates = [...new Set([rows[0], rows.at(-1)].map(r => shortDate(r.at)))].join(' – ')
  $('context').textContent = joinText(project, dates)
  if (!editor) $('dataset').textContent = data.name
  const metrics = ['planned', 'completed', 'recorded' in summary ? 'recorded' : 'passed', 'failed', 'missing']
  $('totals').innerHTML = metrics.map(key =>
    `<button data-key="${key}"><span>${key}</span><strong>${number(summary[key])}</strong></button>`).join('')
  const counts = Object.entries(Object.groupBy(rows, row => row.source))
    .map(([source, list]) => number(list.length) + ' ' + source + (list.length === 1 ? ' visit' : ' visits'))
  $('activity').textContent = joinText(counts.join(' / '), number(summary.retries) + (summary.retries === 1 ? ' retry' : ' retries'),
    number(summary.late) + ' late', number(summary.duplicates) + ' duplicates')
  showLocations()
  showSection(section)
}

function showLocations() {
  const rows = [...visits.values()].filter(row => row['capture.point'])
  const panel = $('locations')
  panel.hidden = !rows.length
  if (!rows.length) return
  const recorded = rows.filter(row => row['location.screen']).length
  const later = snapshot.later ?? []
  const photos = later.filter(record => record.image).length
  panel.innerHTML = `<button class="outline">Capture points · ${number(rows.length)}</button>
    <span>${number(recorded)} recorded · ${number(photos)} later screenshot${photos === 1 ? '' : 's'}</span>`
  panel.querySelector('button').onclick = () => drill('Capture points', rows.map(row => ({ table: 'visits', row })))
}

$('totals').onclick = event => {
  const key = event.target.closest('button')?.dataset.key
  if (!key) return
  const selected = [...visits.values()].filter(row =>
    key === 'planned' || (key === 'completed' ? row.completed : row.status === key))
  drill(key[0].toUpperCase() + key.slice(1) + ' visits', selected.map(row => ({ table: 'visits', row })))
}

function showSection(index) {
  const { sections, views } = snapshot.report
  const section = sections[index]
  activeSection = index
  $('sections').innerHTML = sections.map(({ title, views }, i) =>
    `<button data-index="${i}" aria-pressed="${i === index}">${esc(title)}<small>${views.length}</small></button>`
  ).join('')
  $('sections').querySelectorAll('button').forEach(button => button.onclick = () => {
    showSection(Number(button.dataset.index))
    $('section-name').focus()
  })
  $('section-name').textContent = section.title
  $('views').replaceChildren()
  if (!section.views.length) $('views').textContent = editor ? 'Choose Add view to start this section.' : 'No views in this section.'
  for (const key of section.views) {
    const view = views.find(view => view.id === key)
    const card = document.createElement('article')
    const wide = ['timeline', 'evidence'].includes(view.kind)
    card.className = 'panel' + (wide ? ' span' : '')
    card.innerHTML = `<div class="row"><div><span class="overline">${esc(joinText(kinds[view.kind], view.table))}</span>
      <h3>${esc(labelFor(view))}</h3></div></div><div class="result"></div>`
    $('views').append(card)
    const body = card.lastElementChild
    if (wide) {
      const entries = rowsFor(view.table, view.groups[0].rows)
      recordList(body, entries, view.kind)
    } else groupResults(body, view)
    editor?.card(card.firstElementChild, key)
  }
  editor?.section()
}

function groupResults(body, view) {
  const { groups, kind, period = 'day' } = view
  const note = view.sources ? view.sources.map(s => s.table).join(' + ') :
    joinText(kind === 'trend' ? 'Per ' + period : '', view.measure && (view.aggregate ?? 'sum') + ' of ' + view.measure,
      view.expected && (kind === 'transition' ? 'Previous ' : '') + view.expected + ' vs ' + view.actual,
      view.change && 'Change in ' + view.change)
  if (note) {
    const description = document.createElement('p')
    description.textContent = note
    body.append(description)
  }
  if (!groups.length) return body.append('No matching observations.')
  const max = groups.reduce((n, group) => Math.max(n, Math.abs(group.value)), 0)
  let rendered = 0
  const more = document.createElement('button')
  more.className = 'link'
  more.textContent = 'Show more groups'
  function next() {
    more.remove()
    const limit = Math.min(rendered + 12, groups.length)
    while (rendered < limit) {
      const group = groups[rendered++]
      const { by, value, unit, missing, passed, failed } = group
      const name = Object.entries(by).map(([key, v]) => (key === 'period' ? '' : key + ' · ') + format(v)).join(' / ')
      const row = document.createElement('button')
      row.className = 'metric' + (name ? '' : ' single')
      const compare = group.comparisons ? `<span class="good">${number(passed)} passed</span>
        <span class="failed">${number(failed)} failed</span>` : ''
      row.innerHTML = `<span class="row"><span>${esc(name)}</span><b>${esc(format(value, unit))}</b></span>
        ${name && max && value != null ? `<progress aria-hidden="true" max="${max}" value="${Math.abs(value)}"></progress>` : ''}
        ${compare || missing ? `<small>${compare}<span>${number(missing)} missing</span></small>` : ''}`
      row.onclick = () => {
        const items = group.sources ? group.sources.flatMap(s => rowsFor(s.table, s.rows)) :
          rowsFor(view.table, group.rows).map((entry, i) => ({ ...entry, comparison: group.comparisons?.[i],
            previous: group.previous && snapshot.report.tables[view.table].rows[group.previous[i]] }))
        drill(joinText(labelFor(view), name), items)
      }
      body.append(row)
    }
    if (limit < groups.length) body.append(more)
  }
  more.onclick = next
  next()
}

function drill(title, entries) {
  $('drill-title').textContent = title
  recordList($('records'), entries)
  $('drill').showModal()
  $('drill').scrollTop = 0
}
$('close-drill').onclick = () => $('drill').close()
$('drill').onclose = () => $('records').replaceChildren()

if ($('snapshot')) showReport(JSON.parse($('snapshot').textContent))
