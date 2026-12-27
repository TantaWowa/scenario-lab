'use strict'

function replayControls(panel, visit) {
  const report = snapshot
  if (!report.runId) return panel.append('Open Studio with a local project driver to revisit this screen.')
  const source = { dataset, runId: report.runId, visitId: visit.visitId }
  const controls = document.createElement('div')
  controls.className = 'replay'
  const note = document.createElement('p')
  note.setAttribute('role', 'status')
  panel.append(controls, note)
  async function load() {
    controls.replaceChildren()
    note.textContent = 'Checking compatible devices…'
    try {
      const { params, state, devices, screenshot } = await request('/api/report/targets', source)
      const facts = Object.entries({ ...params, ...state }).map(([key, value]) =>
        `<span>${esc(key)} <b>${esc(format(value))}</b></span>`).join('')
      const first = devices.find(target => !target.issue && target.device === visit.device) ??
        devices.find(target => !target.issue)
      const targets = devices.map(target => {
        const label = joinText(target.device, target.device === visit.device ? 'Original' : '',
          target.issue ? locationIssues[target.issue] : 'Connected')
        return `<option value="${esc(target.device)}"${target.issue ? ' disabled' : ''}
          ${target === first ? ' selected' : ''}>${esc(label)}</option>`
      }).join('')
      controls.innerHTML = `<div class="values">${facts}</div>
        <div class="destinations"><label>Target device<select name="device">${targets}</select></label>
        <label>Open with<select name="mode"><option value="current">Current state</option>
        <option value="restore">Original checkpoint</option></select></label></div>
        <div class="replay-actions"><button class="primary" data-capture>Reopen and capture</button>
        <button class="outline" data-open>Reopen only</button><button class="link" data-refresh>Refresh</button></div>`
      const device = controls.querySelector('[name=device]')
      if (!first) {
        device.add(new Option('No device available', '', true, true), 0)
        device.disabled = true
      }
      const mode = controls.querySelector('[name=mode]')
      const photo = controls.querySelector('[data-capture]')
      const open = controls.querySelector('[data-open]')
      function update() {
        const target = devices.find(entry => entry.device === device.value)
        mode.disabled = !first
        mode.options[1].disabled = !target?.checkpoint
        if (!target?.checkpoint) mode.value = 'current'
        photo.disabled = !first || !screenshot
        open.disabled = !first
        note.textContent = !first ? devices.map(item => item.device + ' · ' + locationIssues[item.issue]).join(' ') :
          mode.value === 'restore' ? 'Restore and verify the historical sandbox and both clocks.' :
          joinText(!target.checkpoint ? 'Checkpoint unavailable.' : '',
            'Recreate on the current sandbox. The original run stays unchanged.',
            !screenshot ? 'Screenshots unavailable.' : '')
      }
      async function reopen(capture) {
        if (busy || report !== snapshot) return
        controls.inert = true
        note.textContent = 'Opening and verifying the destination…'
        try {
          const entry = await request('/api/report/reopen', {
            ...source, device: device.value, restore: mode.value === 'restore', capture
          })
          if (report !== snapshot) return
          report.later ??= []
          report.later.push(entry)
          showLocations()
          for (const history of document.querySelectorAll('.later'))
            if (history.dataset.visit === entry.visitId) showAttempt(history, entry)
          note.textContent = locationIssues[entry.status] ?? (capture ? 'Verified and captured.' : 'Destination verified.')
          const result = panel.querySelector('.later figure')
          if (result) {
            await result.querySelector('img')?.decode().catch(() => {})
            result.scrollIntoView({ block: 'nearest' })
          }
        } catch (error) {
          note.textContent = error.message
        } finally {
          controls.inert = false
        }
      }
      device.onchange = mode.onchange = update
      controls.querySelector('[data-refresh]').onclick = load
      photo.onclick = () => reopen(true)
      open.onclick = () => reopen(false)
      update()
    } catch (error) {
      note.textContent = error.message
      const retry = document.createElement('button')
      retry.textContent = 'Check again'
      retry.onclick = load
      controls.append(retry)
    }
  }
  load()
}
