'use strict'
const $ = (id) => document.getElementById(id)
const { people, daily, events, receipts, year, preview } = JSON.parse($('club').textContent)
const byId = new Map(people.map((person) => [person.id, person]))
const byDay = Object.groupBy(events, (row) => row.day)
const dates = daily.map(({ date }) => new Date(date).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC'
}))
const max = Math.max(...daily.map((row) => row.events))
const time = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
let person = people[0]
let day = 4
let timer

function playback(button, playing, target) {
  const label = (playing ? 'Pause ' : 'Play ') + target
  button.setAttribute('aria-label', label)
  button.title = label
  button.querySelector('path').setAttribute('d', playing ? 'M7 4h4v16H7zM14 4h4v16h-4z' : 'M7 4l13 8-13 8Z')
}

function pauseTimeline() {
  clearInterval(timer)
  timer = undefined
  playback($('advance'), false, 'timeline')
}

function element(tag, text) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function eventRow(row) {
  const detail = document.createElement('details')
  const title = document.createElement('summary')
  const heading = element('strong', row.summary)
  const device = row.previousDevice && row.previousDevice !== row.device
    ? row.previousDevice + ' → ' + row.device
    : row.device
  const progress = row.from == null ? '' : ' · ' + time(row.from) + ' → ' + time(row.to)
  const who = person ? '' : byId.get(row.player).name + ' · '
  heading.append(element('small', who + device + progress))
  title.append(element('time', row.at.slice(11, 16)), heading)
  detail.append(title, element('p', row.at.slice(11, 19) + ' UTC · ' + row.reason))
  return detail
}

function active(direction) {
  for (let index = day + direction; index >= 1 && index <= daily.length; index += direction)
    if (byDay[index]?.some((row) => !person || row.player === person.id)) return index
}

function show(nextDay, auto = false) {
  if (!auto || nextDay === daily.length) pauseTimeline()
  day = nextDay
  const selected = daily[day - 1]
  const date = dates[day - 1]
  $('date').textContent = date
  $('day').textContent = 'Day ' + day + ' / ' + daily.length
  $('seek').value = day
  $('seek').setAttribute('aria-valuetext', date + ', ' + selected.events + ' events')
  $('back').disabled = day === 1
  $('forward').disabled = day === daily.length
  for (const [i, bar] of Array.from($('chart').children).entries()) bar.classList.toggle('past', i < day)
  const rows = (byDay[day] ?? []).filter((row) => !person || row.player === person.id)
  $('name').textContent = (person?.name ?? 'Everyone') + ' · ' + date
  const count = rows.length + (rows.length === 1 ? ' event' : ' events')
  $('stats').textContent = count + ' today · UTC' + (person ? ' · ' + person.days + ' active days in this run' : '')
  $('events').replaceChildren(...rows.map(eventRow))
  $('events').scrollTop = 0
  if (!rows.length) $('events').append(element('p', 'No events on this date. Use the arrows above to find the previous or next active day.'))
  $('earlier').disabled = !active(-1)
  $('later').disabled = !active(1)
  $('proof').hidden = person !== people[0] || day > 5
  for (const button of moments.children)
    button.setAttribute('aria-pressed', String(person === people[0] && day === Number(button.dataset.day)))
  $('all').setAttribute('aria-pressed', String(!person))
  for (const [i, button] of Array.from($('people').children).entries()) {
    button.setAttribute('aria-pressed', String(people[i] === person))
    button.tabIndex = people[i] === (person ?? people[0]) ? 0 : -1
  }
}

function choose(nextPerson) {
  person = nextPerson
  show(day)
}

$('totals').textContent = people.length + ' people · ' + daily.length + ' days · ' +
  events.length.toLocaleString('en-US') + ' events'
for (const [index, row] of daily.entries()) {
  const bar = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  const height = Math.max(3, Math.round(54 * row.events / max))
  bar.setAttribute('x', index * 10 + 1)
  bar.setAttribute('width', 7)
  bar.setAttribute('height', height)
  bar.setAttribute('y', 60 - height)
  bar.setAttribute('rx', 2)
  $('chart').append(bar)
}
for (const [index, member] of people.entries()) {
  const button = document.createElement('button')
  button.textContent = member.name
  button.setAttribute('aria-label', member.name)
  button.title = member.name + ' · ' + member.persona
  button.onclick = () => choose(member)
  button.onkeydown = (key) => {
    const columns = matchMedia('(max-width:760px)').matches ? 1 : 3
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, Home: -index, End: people.length - index - 1 }
    if (!Object.hasOwn(moves, key.key)) return
    key.preventDefault()
    const next = (index + moves[key.key] + people.length) % people.length
    choose(people[next])
    $('people').children[next].focus()
  }
  $('people').append(button)
}
function followJo(day) {
  person = people[0]
  show(day)
}

const moments = document.querySelector('.moments')
moments.hidden = false
for (const button of moments.children) button.onclick = () => followJo(Number(button.dataset.day))
for (const [index, row] of receipts.entries()) {
  const link = element('a', row.day)
  link.href = '#demo'
  link.setAttribute('aria-label', 'Jo on day ' + row.day)
  link.onclick = () => followJo(row.day)
  $('writes').rows[index].cells[0].replaceChildren(link)
}
$('advance').hidden = false
$('advance').onclick = () => {
  if (timer) return pauseTimeline()
  if (day === daily.length) show(1)
  playback($('advance'), true, 'timeline')
  timer = setInterval(() => show(day + 1, true), 1200)
}
$('events').addEventListener('focusin', pauseTimeline)
document.addEventListener('visibilitychange', pauseTimeline)
$('all').onclick = () => choose(null)
$('seek').oninput = () => show($('seek').valueAsNumber)
$('back').onclick = () => show(day - 1)
$('forward').onclick = () => show(day + 1)
$('earlier').onclick = () => show(active(-1))
$('later').onclick = () => show(active(1))
show(day)

function animate() {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const actions = {
    download: 'Download', offline: 'Play offline', save: 'Save', share: 'Share',
    play: 'Play', sync: 'Sync', resume: 'Resume', expire: 'Expired',
    unsave: 'Unsave', complete: 'Finish'
  }
  const [jo] = preview
  const highlights = [
    'Jo signs in on her phone and downloads a film. Niko and Ali start their own viewing histories.',
    'Jo moves from ' + year[0][1].previousDevice + ' to the web and resumes at ' + time(year[0][1].from) + '.',
    'Jo finishes a film on Apple TV that she started on her phone. Niko finishes another on Android.',
    'Jo’s phone session has expired. She signs back in and shares a film.',
    'Jo returns to Apple TV from her phone. She’s switched devices ' + people[0].handoffs + ' times this year.'
  ]
  const closeup = [
    'Jo downloads a film on her phone before going offline.',
    'Jo watches to ' + time(jo[1].to) + ' offline. Only the phone has this position.',
    'Jo watches the same film on the web and saves a new position of ' + time(jo[2].to) + '.',
    'The phone syncs ' + time(jo[3].to) + '. The server keeps the newer web position of ' + time(jo[2].to) + '.',
    'Jo resumes at ' + time(jo[4].from) + ' on Apple TV and watches to ' + time(jo[4].to) + '.'
  ]
  const captions = [...highlights, ...closeup].map((message) => element('span', message))
  $('moment').replaceChildren(...captions)
  const lanes = $('lanes')
  const scale = element('div', '')
  scale.className = 'lane'
  const ticks = element('div', '')
  scale.append(element('span', 'Bot'), ticks, element('span', 'Action'))
  lanes.append(scale)
  const duration = 3000
  const steps = jo.length
  let story = year
  let elapsed = 0
  let playing = !motion.matches
  let onscreen = false
  let last
  let frame
  let current
  const buttons = jo.map((_, index) => {
    const button = element('button', '')
    button.onclick = () => {
      elapsed = (index + 0.5) * duration
      play(false)
    }
    ticks.append(button)
    return button
  })
  const rows = year.map(() => {
    const row = $('lane').content.firstElementChild.cloneNode(true)
    lanes.append(row)
    return row
  })

  function draw() {
    const index = Math.floor(elapsed / duration)
    lanes.style.setProperty('--progress', elapsed / duration / steps * 100 + '%')
    if (index === current) return
    current = index
    const annual = story === year
    const day = story[0][index].day
    const visible = annual ? index : steps + index
    $('clock').textContent = dates[day - 1] + ' · Day ' + day + ' of ' + (annual ? daily.length : steps)
    $('follow').textContent = 'Explore ' + dates[day - 1] + ' on the timeline ↓'
    captions.forEach((caption, i) => { caption.style.visibility = i === visible ? 'visible' : 'hidden' })
    buttons.forEach((button, i) => {
      const target = story[0][i].day
      button.textContent = annual ? dates[target - 1].slice(0, 3) : target
      button.setAttribute('aria-label', 'Show day ' + target)
      if (i === index) button.setAttribute('aria-current', 'step')
      else button.removeAttribute('aria-current')
    })
    rows.forEach((row, i) => {
      const event = story[i][index]
      row.querySelector('strong').textContent = byId.get(event.player).name
      row.querySelector('b').textContent = actions[event.kind]
      row.querySelector('small').textContent = event.device
    })
  }

  function tick(now) {
    elapsed = (elapsed + (now - (last ?? now))) % (duration * steps)
    last = now
    draw()
    frame = requestAnimationFrame(tick)
  }

  function play(enabled) {
    playing = enabled
    cancelAnimationFrame(frame)
    last = undefined
    draw()
    playback($('toggle'), playing, 'animation')
    if (playing && onscreen && !document.hidden) frame = requestAnimationFrame(tick)
  }

  function selectStory(next, start = 0) {
    story = next
    current = undefined
    elapsed = start * duration
    $('year').setAttribute('aria-pressed', story === year)
    $('sync').setAttribute('aria-pressed', story === preview)
    play(playing)
  }

  $('stories').hidden = false
  $('year').onclick = () => selectStory(year)
  $('sync').onclick = () => selectStory(preview)
  $('follow').onclick = () => {
    play(false)
    followJo(story[0][current].day)
  }
  new IntersectionObserver(([entry]) => {
    onscreen = entry.isIntersecting
    play(playing)
  }).observe(lanes)
  $('transport').hidden = false
  $('toggle').onclick = () => play(!playing)
  $('restart').onclick = () => {
    elapsed = 0
    play(true)
  }
  document.addEventListener('visibilitychange', () => play(playing))
  motion.addEventListener('change', () => { if (motion.matches) play(false) })
  selectStory(year, motion.matches ? 1.5 : 0)
}
animate()
