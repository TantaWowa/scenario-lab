'use strict'

let dataset, definition, busy = false
const dialog = document.createElement('dialog')
dialog.setAttribute('aria-labelledby', 'edit-title')
dialog.innerHTML = `<form id="edit-layout">
  <div class="row"><h2 id="edit-title"></h2><button id="cancel" type="button">Cancel</button></div>
  <div id="names" class="form"></div><div id="fields" class="form"></div>
  <div id="issue" role="alert" tabindex="-1"></div>
  <div class="row actions"><button id="remove" class="danger" type="button">Remove</button>
  <button class="primary">Apply changes</button></div></form>`
document.body.append(dialog)
$('cancel').onclick = () => dialog.close()
$('mode').textContent = 'Local Studio'
$('tools').innerHTML = `<button id="open">Open layout</button><input type="file" hidden id="file" accept=".json">
  <button id="save" disabled>Save layout</button><button id="export" class="primary" disabled>Export HTML</button>`

async function run(action) {
  if (busy) return
  busy = true
  message()
  $('issue').textContent = ''
  $('edit-layout').inert = true
  document.querySelector('main').inert = true
  $('tools').inert = true
  try {
    await action()
  } catch (error) {
    if (dialog.open) {
      $('issue').textContent = error.message
    } else message(error.message, true)
  } finally {
    busy = false
    $('edit-layout').inert = false
    document.querySelector('main').inert = false
    $('tools').inert = false
    if ($('issue').textContent) $('issue').focus()
  }
}

function download(blob, filename) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
$('save').onclick = () => download(new Blob([JSON.stringify(definition, null, 2) + '\n'],
  { type: 'application/json' }), 'layout.json')
$('export').onclick = () => run(async () => {
  const response = await fetch('/api/report/export', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataset, definition })
  })
  if (!response.ok) throw Error((await response.json()).error)
  download(await response.blob(), 'report.html')
})
$('open').onclick = () => $('file').click()
$('file').onchange = () => run(async () => {
  const file = $('file').files[0]
  $('file').value = ''
  if (!file) return
  if (file.size > 1_000_000) throw Error('Choose a JSON layout under 1 MB.')
  const next = JSON.parse(await file.text())
  await openRun(Number($('run').value), next)
})

async function openRun(index, next, section = 0) {
  try {
    const data = await request('/api/report/open', { dataset: index, definition: next })
    const { sections, views } = data.report
    definition = { ...next, sections, views: views.map(({ groups, ...view }) => view) }
    dataset = index
    $('export').disabled = $('save').disabled = false
    showReport(data, section)
  } catch (error) {
    if (dataset !== undefined) $('run').value = String(dataset)
    throw error
  }
}

function positions(size, value) {
  $('position').replaceChildren(...Array.from({ length: size }, (_, i) =>
    new Option(String(i + 1), String(i), false, i === value)))
}

function edit(key, type) {
  const section = activeSection
  const next = structuredClone(definition)
  const isView = type === 'view'
  const create = key == null
  const original = next.sections[section]
  const list = isView ? original.views : next.sections
  const index = isView ? original.views.indexOf(key) : section
  let item = isView ? next.views.find(v => v.id === key) : original
  if (create) {
    item = { title: '' }
    if (isView) {
      let i = 1
      while (next.views.some(v => v.id === 'view-' + i)) i++
      Object.assign(item, { id: 'view-' + i, kind: 'count' })
    } else item.views = []
  }
  $('edit-title').textContent = (create ? 'Add ' : 'Edit ') + type
  $('issue').textContent = ''
  $('names').innerHTML = `<label class="span">Name<input id="name" required maxlength="180"></label>
    <label>Position<select id="position"></select></label>`
  $('name').value = labelFor(item)
  positions(list.length + Number(create), create ? list.length : index)
  $('fields').replaceChildren()
  if (isView) {
    $('names').insertAdjacentHTML('beforeend', select('Section', 'section', section,
      next.sections.map(({ title }, i) => [i, title])))
    $('names').querySelector('select[name=section]').onchange = event => {
      const target = Number(event.target.value)
      const n = next.sections[target].views.length
      positions(n + Number(create || section !== target), section === target && !create ? index : n)
    }
    viewFields($('fields'), item, snapshot.report.tables)
  }
  $('remove').hidden = create || (!isView && next.sections.length === 1)
  $('remove').textContent = isView ? 'Remove view' : 'Remove section'
  $('remove').onclick = () => {
    if (!isView && original.views.length && !confirm('Remove this section and its views?')) return
    const draft = structuredClone(definition)
    const remove = isView ? [key] : original.views
    draft.views = draft.views.filter(v => !remove.includes(v.id))
    if (isView) draft.sections[section].views.splice(index, 1)
    else draft.sections.splice(section, 1)
    apply(draft, Math.min(section, draft.sections.length - 1))
  }
  $('edit-layout').onsubmit = event => {
    event.preventDefault()
    const draft = structuredClone(next)
    item.title = $('name').value.trim()
    const position = Number($('position').value)
    if (isView) {
      const target = Number(event.target.elements.section.value)
      if (!create) draft.sections[section].views.splice(index, 1)
      draft.sections[target].views.splice(position, 0, item.id)
      if (create) draft.views.push(item)
      else draft.views[draft.views.findIndex(v => v.id === item.id)] = item
      apply(draft, target)
    } else {
      if (!create) draft.sections.splice(section, 1)
      draft.sections.splice(position, 0, item)
      apply(draft, position)
    }
  }
  dialog.showModal()
  dialog.scrollTop = 0
  $('name').focus()
}

function apply(draft, index) {
  run(async () => {
    const result = await request('/api/report/preview', { dataset, definition: draft })
    definition = draft
    Object.assign(snapshot.report, result)
    showSection(index)
    dialog.close()
  }).then(() => {
    if (!dialog.open) $('section-name').focus()
  })
}

editor = {
  location: replayControls,
  card(parent, key) {
    const button = document.createElement('button')
    button.textContent = 'Edit'
    button.className = 'soft'
    button.setAttribute('aria-label', 'Edit view ' + labelFor(definition.views.find(view => view.id === key)))
    button.onclick = () => edit(key, 'view')
    parent.append(button)
  },
  section() {
    $('sections').insertAdjacentHTML('beforeend', '<button class="link" id="add-section">+ Add section</button>')
    $('add-section').onclick = () => edit(null, 'section')
    $('section-actions').innerHTML = '<button class="link" id="edit-section">Edit section</button><button class="outline" id="add-view">+ Add view</button>'
    $('edit-section').onclick = () => edit(activeSection, 'section')
    $('add-view').onclick = () => edit(null, 'view')
  }
}

run(async () => {
  const initial = await request('/api/report')
  if (!initial.datasets.length) throw Error('Run a journey first, then open its report.')
  const index = Math.max(0, initial.datasets.indexOf(location.hash.slice(1)))
  $('dataset').innerHTML = '<label>Recorded run<select id="run"></select></label>'
  initial.datasets.forEach((name, i) => $('run').add(new Option(name, String(i), false, i === index)))
  $('run').onchange = event => {
    const target = Number(event.target.value)
    run(() => openRun(target, definition ?? initial.definition, activeSection))
  }
  await openRun(index, initial.definition)
})
