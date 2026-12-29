'use strict'
const $ = (id) => document.getElementById(id)
const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const number = (v) => (v ?? 0).toLocaleString('en-US')
const opts = (items) => items.map((k) => [k, k])
const select = (
  label,
  name,
  value,
  options,
  wide = false
) => `<label class="${wide ? 'span' : ''}">${label}<select name="${name}">
  ${options.map(([k, v]) => `<option value="${esc(k)}"${String(value ?? '') === String(k) ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`
const field = (label, name, value, type = 'text', attrs = '', wide = false) =>
  `<label class="${wide ? 'span' : ''}">${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`
const textField = (label, name, value, required = false) =>
  field(label, name, value, 'text', required ? 'required' : '', true)
const num = (label, name, value, min, max, required = true) =>
  field(label, name, value, 'number', `min="${min}" max="${max}" ${required ? 'required' : ''}`)
const csvList = (v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
async function request(path, data, includePreview = false) {
  const response = await fetch(
    path,
    data == null
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
  )
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Unable to read the local service')
  return includePreview ? { plan: result, previewId: response.headers.get('X-Scenario-Preview') } : result
}
function message(text = '', error = false) {
  $('message').hidden = !text
  $('message').classList.toggle('error', error)
  $('message').textContent = text
}

function routineInputs(r, choices, media) {
  return `    <div class="form compact">
    ${num('Weekday visits (%)', 'chance', Math.round(r.chance * 100), 0, 100)}
    ${num('Weekend visits (%)', 'weekendChance', Math.round((r.weekendChance ?? r.chance) * 100), 0, 100)}
    ${num('Usual hour · UTC', 'hour', r.hour, 0, 21)}
    ${select('Routine focus', 'focus', r.focus, opts(choices))}
    ${media ? num('Typical viewing (seconds)', 'budget', r.budget, 3, 3900) : ''}
    </div>`
}
