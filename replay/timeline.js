'use strict'
let painted = '',
  selectedDate
function timeline() {
  const key = format(day, { year: 'numeric', month: 'long' })
  const first = Math.max(1, day - dateAt(day).getUTCDate() + 1)
  const last = Math.min(
    days,
    day +
      new Date(Date.UTC(dateAt(day).getUTCFullYear(), dateAt(day).getUTCMonth() + 1, 0)).getUTCDate() -
      dateAt(day).getUTCDate()
  )
  const span = Array.from({ length: last - first + 1 }, (_, i) => i + first)
  const grid = $('matrix')
  if (painted !== key) {
    painted = key
    $('month-label').textContent = key
    $('month-back').disabled = first === 1
    $('month-next').disabled = last === days
    $('month-back').onclick = () => jump(first - 1)
    $('month-next').onclick = () => jump(last + 1)
    const byPlayer = Object.groupBy(
      events.filter((e) => e.day >= first && e.day <= last),
      (e) => e.player
    )
    const head = span
      .map(
        (d) =>
          `<th data-col="${d}"><button data-day="${d}" title="${longDate(d)}">${dateAt(d).getUTCDate()}</button></th>`
      )
      .join('')
    const body = players
      .map((p) => {
        const cells = Object.groupBy(byPlayer[p.id] ?? [], (e) => e.day)
        const row = span
          .map((d) => {
            const list = cells[d] ?? []
            const label =
              p.name +
              ' · ' +
              longDate(d) +
              ' · ' +
              (list.length ? list.map((x) => x.summary).join(' / ') : 'No activity')
            const tone = !list.length
              ? 'empty-cell'
              : p.role === 'admin'
                ? 'edited'
                : list.some((e) => e.kind === 'expire' || isStale(e))
                  ? 'boundary'
                  : list.some((e) => e.kind === 'refresh')
                    ? 'refresh'
                    : list.some((e) => e.kind === 'complete' || isHandoff(e))
                      ? 'key'
                      : 'seen'
            return `<td data-col="${d}"><button aria-label="${esc(label)}" title="${esc(label)}" class="cell ${tone}" data-day="${d}" data-actor="${esc(p.id)}">${list.some((e) => e.scripted) ? '•' : ''}</button></td>`
          })
          .join('')
        return `<tr data-row="${esc(p.id)}"><th scope="row"><button data-actor="${esc(p.id)}">${portraits.get(p.id)}${firstName(p)}</button></th>${row}</tr>`
      })
      .join('')
    grid.innerHTML = `<table><thead><tr><th>Player</th>${head}</tr></thead><tbody>${body}</tbody></table>`
  }
  grid.querySelectorAll('.cursor,.current-row').forEach((el) => el.classList.remove('cursor', 'current-row'))
  grid.querySelectorAll('[data-col="' + day + '"]').forEach((el) => el.classList.add('cursor'))
  grid.querySelector('[data-row="' + CSS.escape(selected.id) + '"]')?.classList.add('current-row')
  const rows = (byDay[day] ?? []).filter((e) => e.player === selected.id)
  $('picked-day').textContent = selected.name + ' · ' + longDate(day)
  $('picked-detail').textContent = rows.length
    ? rows.map((e) => e.summary).join(' → ')
    : 'No activity on this date'
  $('inspect-date').disabled = !rows.length
  $('inspect-date').onclick = () => {
    const id = selected.id
    switchTab('events')
    selectedDate = { id, day }
    log()
  }
}

function firstName(p) {
  const names = p.name.trim().split(/\s+/)
  return esc(names[0] + (names.length > 1 ? ' ' + names.at(-1)[0] + '.' : ''))
}
function highlights(count) {
  return (ui.highlights ?? []).map(([key, label]) => [label, n(count(key))])
}
function planRows() {
  if (!marks.length) return ''
  return `<div class="section-head"><h2>Capture plan</h2><span>First matches · full run</span></div>
    ${marks
      .map(
        (c) => `<div class="config-row"><span>${esc(c.title)} · ${esc(c.format)} · ${esc(c.status)}</span>
      ${c.step ? `<button data-day="${c.day}" data-actor="${esc(c.player)}">${format(c.day)} →</button>` : '—'}</div>`
      )
      .join('')}
      <p class="dim">Planned captures are instructions for the connected app. Actual captures are listed separately.</p>`
}
