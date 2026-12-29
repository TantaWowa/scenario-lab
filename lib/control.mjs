export async function control(options) {
  const port = Number(process.env.SCENARIO_LAB_PORT ?? 5191)
  const origin = 'http://127.0.0.1:' + port
  const { control, id, before, after, operator = 'human', scenario, preview } = options
  async function request(path, body) {
    const response = await fetch(origin + '/api/' + path, {
      redirect: 'error',
      ...(body && { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    }).catch(() => { throw Error('Start the connected app Studio on ' + origin) })
    const data = await response.json()
    if (!response.ok) throw Error(data.error || 'Studio request failed')
    return data
  }
  const status = () => request('adapter')
  const start = previewId => request('live/start', { previewId })
  if (control === 'describe') return request('controls')
  if (control === 'reports') return request('live/runs')
  if (control === 'status') return status()
  if (['resume', 'stop', 'transfer'].includes(control)) {
    const { job } = await status()
    if (!id || job?.id !== id || job.state !== 'running') throw Error('Supply the active run --id from --control status')
    return request('live/' + control, { id, visitId: job.manual?.visitId, operator: options.operator })
  }
  if (control === 'start' && preview) return start(preview)
  if (!['run', 'preview'].includes(control) || !!id === !!scenario)
    throw Error('Choose --control preview or run with --id SAVED_RUN or --scenario ID. See --help.')
  if (before && after) throw Error('Choose one breakpoint')
  const visitId = before ?? after
  const settings = id ? { recording: id } : (await request('controls')).scenarios[scenario]?.defaults
  if (!settings) throw Error('Choose a scenario from --control describe')
  if (visitId != null) {
    if (!String(visitId).trim() || !['human', 'agent'].includes(operator)) throw Error('Choose a visit ID and human or agent')
    const manual = settings.manual = { id: visitId, phase: before ? 'before' : 'after', operator }
    if (!id) {
      const plan = await request('live/preview', { ...settings, manual: undefined })
      const visit = plan.visits.find(v => String(v.visitId) === visitId)
      if (!visit) throw Error('Choose a visit from the preview')
      const { actor, device, at } = visit
      Object.assign(manual, { id: visit.visitId, actor, device, at })
    }
  }
  const data = await request('live/preview', settings)
  if (control === 'run') return start(data.previewId)
  if (options.print) return data
  const pause = data.visits.find(v => v.manual)
  return { previewId: data.previewId, run: data.run, summary: data.summary, people: data.people, pause }
}
