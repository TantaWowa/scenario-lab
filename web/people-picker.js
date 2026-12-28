let selectedPerson, selectedRoutine, bulk = new Set()
const compatible = person => person.devices.some(d => scenario.devices.includes(d))
const actionName = key => project.actions[key]?.label ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase())
function editLibrary(view) {
  const people = view === 'personas'
  panel.innerHTML = `<div id="picker">
    <section><div class="sectionHeading"><h2>${pages[view]}</h2><input id="searchPeople" type="search" placeholder="Filter ${view}" aria-label="Filter ${view}"></div>
    <div class="choices"><button id="create">+ New ${people ? 'persona' : 'routine'}</button>
      ${people ? '<button id="generate">Generate</button><button id="removeMany" disabled>Remove selected</button>' : ''}</div>
    <div id="library"></div></section><section id="editPerson"></section></div>`
  panel.onclick = null
  if (!project.personas.includes(selectedPerson)) selectedPerson = project.personas.find(p => draft.users.includes(p.id)) ?? project.personas[0]
  if (!Object.hasOwn(project.routines, selectedRoutine)) selectedRoutine = selectedPerson?.persona ?? Object.keys(project.routines)[0]
  const editor = $('editPerson')
  const library = $('library')
  function list() {
    const q = $('searchPeople').value.toLowerCase()
    if (!people) {
      library.innerHTML = Object.entries(project.routines).map(([name,r]) =>
        name.toLowerCase().includes(q) ? `<button data-routine="${esc(name)}" class="${name === selectedRoutine ? 'editing' : ''}">
        <span><b>${esc(name)}</b><small>${esc(r.focus)} · ${project.personas.filter(p => p.persona === name).length} personas</small></span></button>` : '').join('')
      return
    }
    $('removeMany').disabled = !bulk.size
    $('removeMany').textContent = bulk.size ? 'Remove ' + bulk.size + ' selected' : 'Remove selected'
    library.innerHTML = project.personas.map((p,i) => [p.name, p.persona, p.id, ...p.devices].join(' ').toLowerCase().includes(q) ?
      `<div class="cardRow"><input type="checkbox" aria-label="Select ${esc(p.name)}" value="${esc(p.id)}" ${bulk.has(p.id) ? 'checked' : ''}>
        <button data-person="${i}" class="${p === selectedPerson ? 'editing' : ''}">${avatar(i)}
        <span><b>${esc(p.name)}</b><small>${esc(p.persona)}</small><small>${esc(p.devices.join(' · '))}</small></span>
        ${draft.users.includes(p.id) ? '<strong title="In this scenario">✓</strong>' : ''}</button></div>` : '').join('')
  }
  function edit() {
    list()
    editor.oninput = null
    const p = people ? selectedPerson : project.routines[selectedRoutine]
    if (!p) { editor.innerHTML = 'Choose a persona or create one.'; return }
    const included = draft.users.includes(p.id)
    const devices = Object.entries(project.devices).filter(([,name]) => !people || p.devices.includes(name))
    const fields = people ? `
      <div class="sectionHeading">${avatar(project.personas.indexOf(p))}<h2>${esc(p.name)}</h2>
        <button id="include" ${compatible(p) || included ? '' : 'disabled'}>${included ? 'Remove from scenario' : 'Add to scenario'}</button></div>
      ${field('Name', 'name', p.name, 'text', 'maxlength="80" required')}
      ${select('Routine', 'persona', p.persona, opts(Object.keys(project.routines)))}
      ${project.logins ? select('Account', 'login', p.login, Object.entries(project.logins)) : ''}
      ${select('Route in hybrid scenarios', 'route', p.route, [['app','App'],['server','API'],['hybrid','Hybrid']])}
      ${project.sessionStates && project.sessionActions ? `<fieldset class="span choices"><legend>Session</legend>
        ${select('Action on entry', 'sessionAction', p.whenStateAction?.action, [['','No action'], ...Object.entries(project.sessionActions)])}
        ${p.whenStateAction ? '<b>When state is</b>' + Object.entries(project.sessionStates).map(([id,label]) =>
          `<label><input type="checkbox" name="sessionStates" value="${esc(id)}" ${p.whenStateAction.states.includes(id)?'checked':''}>${esc(label)}</label>`).join('') : ''}
        </fieldset>` : ''}
      <fieldset class="span" id="deviceList"><legend>Devices</legend>${Object.values(project.devices).map(name =>
        `<label><input type="checkbox" name="devices" value="${esc(name)}" ${p.devices.includes(name) ? 'checked' : ''}>${esc(name)}</label>`).join('')}</fieldset>
      ${select('Frequency', 'cadence', p.cadence, [['routine','Use routine'],['daily',project.intervalDays?'Regular interval':'Daily'],['weekly','Weekly'],['occasional','Occasional']])}
      ${p.cadence === 'daily' && project.intervalDays ? num('Every N days', 'intervalDays', p.intervalDays ?? 1, 1, 3660) : ''}
      ${field('Visit hours · UTC', 'hours', p.hours?.join(', '), 'text', p.cadence === 'routine' ? 'disabled' : '')}
      ${p.cadence === 'weekly' ? textField('Days · Sunday 0 to Saturday 6', 'weekdays', p.weekdays?.join(', ')) : ''}
      ${p.interests?textField('Interests · separated by commas', 'interests', p.interests.join(', ')):''}
      ${project.profile ? field(esc(project.profile[1]),esc(project.profile[0]),p[project.profile[0]]) : ''}
      ${project.titles ? select('Favourite','favourite',p.favourite,Object.entries(project.titles)) : ''}
      <button id="editRoutine">Open ${esc(p.persona)} routine ›</button>
      <label><input type="checkbox" name="scheduledOnly" ${p.scheduledOnly?'checked':''}> Appointments only</label>
      ${p.scheduledOnly?'':num('Start routines after day','routinesAfter',p.routinesAfter,0,3660,false)}` :
      `<div class="sectionHeading"><h2>${esc(selectedRoutine)}</h2><span>Shared by ${project.personas.filter(m=>m.persona===selectedRoutine).length} people</span></div>
       <p class="span">Frequency and hour apply to people using the routine schedule. Capture requests apply to everyone using this routine.</p>
       ${routineInputs(p, project.focus, p.budget != null)}`
    editor.innerHTML = fields + (project.moments ? `<fieldset class="span" id="requests"><legend>Evidence · ${people ? 'this persona' : 'shared routine'}</legend>
       <p>Choose “Every match” for repeated captures. Otherwise each rule records once per person. Screenshots and video need an app visit. Clips record at least 5 seconds.</p>
       ${(p.captures ?? []).map((rule,i) => `<div class="captureRule" data-index="${i}">
       ${select('Format','format',rule.format,[['screenshot','Screenshot'],['video','Video clip'],['recording','Full device video'],...(project.observations?.length?[['observation','Observation']]:[])])}
       ${rule.format==='observation'?select('At entry','name',rule.name,opts(project.observations)):
         rule.format==='recording'?'<small>After entry until the run ends</small>':select('Moment','moment',rule.moment,Object.entries(project.moments))}
       ${select('Device','device',rule.device,rule.format==='recording'?devices:[['','Any'],...devices])}
       ${num('Day','day',rule.day,1,3660,false)}${num('Hour','hour',rule.hour,0,23,false)}
       ${rule.format==='recording'?'<small>Dedicated device</small>':'<label><input name="every" type="checkbox" '+(rule.every?'checked':'')+'>Every match</label>'}
       <button data-drop="${i}" aria-label="Remove capture">×</button></div>`).join('')}
       <button id="addCapture">+ Add capture</button></fieldset>` : '')
    editor.oninput = ({target:f}) => {
      if (!f.name) return
      const key = f.name
      const rule = f.closest('.captureRule')
      if (rule) {
        const item = p.captures[rule.dataset.index]
        if (key === 'every') item.every = f.checked
        else if (f.value === '') delete item[key]
        else item[key] = f.type === 'number' ? +f.value : f.value
        if (key === 'format') {
          if (item.format === 'recording') Object.assign(item, { moment:'open', every:false, device:item.device || devices[0]?.[0] })
          if (item.format === 'observation') Object.assign(item, { moment:'open', name:project.observations[0] })
          else delete item.name
          edit()
        }
      } else if (key === 'sessionAction') {
        if (f.value) p.whenStateAction = { states: p.whenStateAction?.states ?? [], action: f.value }
        else delete p.whenStateAction
      } else if (key === 'sessionStates') {
        p.whenStateAction.states = [...editor.querySelectorAll('[name=sessionStates]:checked')].map(n=>n.value)
      } else if (key === 'devices') {
        const chosen = [...editor.querySelectorAll('[name=devices]:checked')].map(n=>n.value)
        p.devices = [...chosen, ...p.devices.filter(name=>!Object.values(project.devices).includes(name))]
      } else if (key === 'scheduledOnly') {
        if (f.checked) p.scheduledOnly = true
        else delete p.scheduledOnly
      } else if (['routinesAfter','intervalDays'].includes(key) && !f.value) delete p[key]
      else if (key === 'interests') p.interests = csvList(f.value)
      else if (['weekdays','hours'].includes(key)) p[key] = csvList(f.value).map(Number)
      else if (key === 'chance' || key === 'weekendChance') p[key] = +f.value / 100
      else p[key] = f.type === 'number' ? +f.value : f.value
      changed()
      if (['cadence','persona','devices','scheduledOnly','sessionAction'].includes(key)) edit()
      else {
        if (key === 'name') editor.querySelector('h2').textContent = p.name
        list()
      }
    }
    if (people) {
      $('include').onclick = () => {
        draft.users = included ? draft.users.filter(id => id !== p.id) : [...draft.users,p.id]
        changed()
        edit()
      }
      $('editRoutine').onclick = handle(() => { selectedRoutine = p.persona; return navigate('routines') })
    }
    if ($('addCapture')) $('addCapture').onclick = () => {
      p.captures ??= []
      p.captures.push({ format:'screenshot', moment:Object.keys(project.moments)[0] })
      changed()
      edit()
    }
    for (const button of editor.querySelectorAll('[data-drop]')) button.onclick = () => {
      p.captures.splice(+button.dataset.drop, 1)
      changed()
      edit()
    }
  }
  library.onclick = ({target}) => {
    const button = target.closest('button')
    if (!button) return
    if (people) selectedPerson = project.personas[button.dataset.person]
    else selectedRoutine = button.dataset.routine
    edit()
  }
  library.onchange = ({target}) => {
    if (target.checked) bulk.add(target.value)
    else bulk.delete(target.value)
    list()
  }
  $('searchPeople').oninput = list
  $('create').onclick = () => {
    if (people) {
      const copy = structuredClone(selectedPerson || project.personas[0])
      let index = 1
      do { copy.id = 'v' + String(index++).padStart(2,'0') } while (project.personas.some(p=>p.id===copy.id))
      copy.name = 'New persona'
      delete copy.captures
      delete copy.scheduledOnly
      delete copy.routinesAfter
      project.personas.push(copy)
      selectedPerson = copy
    } else {
      editor.oninput = null
      editor.innerHTML = field('New routine name','name','') + '<button id="addRoutine">Create from current routine</button>'
      $('addRoutine').onclick = () => {
        const name = editor.querySelector('input').value.trim()
        if (!name || name in project.routines) return message('Choose a distinct routine name.', true)
        project.routines[name] = structuredClone(project.routines[selectedRoutine])
        selectedRoutine = name
        changed()
        edit()
      }
      return
    }
    changed()
    edit()
    editor.querySelector('input').select()
  }
  if (people) {
    $('removeMany').onclick = () => {
      if (bulk.size >= project.personas.length) return message('Keep one persona in the library.', true)
      for (const item of Object.values(project.scenarios)) {
        if (item !== scenario && item.defaults.users.some(id=>bulk.has(id)))
          return message('Remove the selected people from ' + item.name + ' first.', true)
      }
      project.personas = project.personas.filter(p=>!bulk.has(p.id))
      draft.users = draft.users.filter(id => !bulk.has(id))
      bulk.clear()
      selectedPerson = project.personas[0]
      changed()
      edit()
    }
    $('generate').onclick = () => {
      editor.oninput = null
      editor.innerHTML = `<h2 class="span">Generate personas</h2>
       ${select('Based on','source',selectedPerson?.id,[['','Mix the library'],...project.personas.map(p=>[p.id,p.name])],true)}
       ${num('Count','count',5,1,195-project.personas.length)}${num('Seed','seed',draft.seed,1,4294967295)}
       <label class="span"><input type="checkbox" name="join" checked> Add compatible people to this scenario</label>
       <button id="makePeople">Generate</button><button id="cancelGeneration">Cancel</button>`
      $('cancelGeneration').onclick = edit
      $('makePeople').onclick = handle(async () => {
        const value = key => editor.querySelector('[name=' + key + ']').value
        const role = project.personas.find(p=>p.id===value('source'))?.role ?? project.personas[0].role
        const plan = { project:project.project, role, seed:+value('seed'), scenario:{players:project.personas} }
        const created = await request('/api/generate', {plan, count:+value('count'), source:value('source')})
        project.personas.push(...created)
        if (editor.querySelector('[name=join]').checked) draft.users.push(...created.filter(compatible).map(p=>p.id))
        selectedPerson = created[0]
        bulk = new Set(created.map(p=>p.id))
        $('searchPeople').value = ''
        changed()
        edit()
        library.scrollTop = library.scrollHeight
        message('Generated ' + created.length + ' personas. They are selected for bulk removal.')
      })
    }
  }
  edit()
}

function scenarioForm() {
  panel.onclick = null
  const eligible = project.personas.filter(p => compatible(p) || draft.users.includes(p.id))
  panel.innerHTML = `<section><div class="sectionHeading"><h2>${esc(scenario.name)}</h2><span id="rosterCount"></span></div>
    <div id="scheduleFields">${num('Days','days',draft.days,1,3660)}${num('Runs','runs',draft.runs,1,31)}${num('First seed','seed',draft.seed,1,4294967295)}
      ${'appFromDay' in draft ? num('Hybrid · switch to app on day', 'appFromDay', draft.appFromDay, 1, draft.days, false)
        + num('Last app day · optional', 'appThroughDay', draft.appThroughDay, draft.appFromDay || 1, draft.days, false) : ''}
      ${'asDevice' in draft ? '<label><input type="checkbox" name="asDevice" '+(draft.asDevice?'checked':'')+'> Send API visits as each person’s device</label>' : ''}</div>
    ${'appFromDay' in draft ? '<p>Hybrid personas use the API outside these days. Leave both blank for their usual mix. A date window or device identity keeps the session with the same person and device when the route changes.</p>' : ''}
    <div class="choices"><b>People in this scenario</b><input id="searchRoster" type="search" placeholder="Find name or persona" aria-label="Filter available people">
      <label><input type="checkbox" id="inPlan"> Selected only</label><button id="allPeople">Select all</button>
      <button id="clearPeople">Clear selection</button><button id="editPeople">Edit personas</button></div>
    <div id="roster">${eligible.map(p=>`<label><input type="checkbox" value="${esc(p.id)}" ${draft.users.includes(p.id)?'checked':''}>
      ${avatar(project.personas.indexOf(p))}<span><b>${esc(p.name)}</b><small>${esc(p.persona)}</small></span></label>`).join('')}</div>
    <div class="sectionHeading"><h2>Scheduled actions</h2><span>In addition to routines</span></div>
    <form id="appointments"></form><div id="agenda"></div></section>`
  const count = () => { $('rosterCount').textContent = draft.users.length + ' selected · ' + eligible.length + ' compatible' }
  count()
  $('scheduleFields').oninput = ({target}) => {
    draft[target.name] = target.type === 'checkbox' ? target.checked : target.value === '' ? null : +target.value
    if (['days','appFromDay','appThroughDay'].includes(target.name)) {
      for (const input of $('scheduleFields').querySelectorAll('[name^=app]')) input.max = draft.days
      const end = $('scheduleFields').querySelector('[name=appThroughDay]')
      if (end) end.min = draft.appFromDay || 1
      form.elements.day?.dispatchEvent(new Event('change', {bubbles:true}))
    }
    changed()
  }
  $('editPeople').onclick = handle(() => navigate('personas'))
  $('allPeople').onclick = () => { draft.users = eligible.filter(compatible).map(p=>p.id); changed(); scenarioForm() }
  $('clearPeople').onclick = () => { draft.users = []; changed(); scenarioForm() }
  const filterRoster = () => {
    const q = $('searchRoster').value.toLowerCase()
    for (const row of $('roster').children) {
      const box = row.querySelector('input')
      row.hidden = ($('inPlan').checked && !box.checked) || ![box.value, row.textContent].join(' ').toLowerCase().includes(q)
    }
  }
  $('searchRoster').oninput = $('inPlan').onchange = filterRoster
  $('roster').onchange = ({target}) => {
    draft.users = target.checked ? [...draft.users, target.value] : draft.users.filter(id=>id!==target.value)
    changed()
    count()
    filterRoster()
    appointment()
    agenda()
  }
  const people = () => [...project.personas.filter(p => draft.users.includes(p.id)), ...project.editors ?? []]
  const form = $('appointments')
  function appointment(existing, owner = draft.appointments) {
    const entries = people()
    if (!entries.length) { form.replaceChildren(); form.oninput = form.onchange = form.onsubmit = null; return }
    const p = entries.find(p=>p.id===existing?.actor) ?? entries[0]
    const event = { day:1, hour:9, ...existing, actor:p.id }
    function inputs() {
      const person = entries.find(p=>p.id===event.actor)
      const devices = person.device ? [[person.device,person.deviceName ?? person.device]] : Object.entries(project.devices)
        .filter(([,label]) => person.devices.includes(label) && scenario.devices.includes(label))
      if (!devices.some(([key])=>key===event.device)) event.device = devices[0]?.[0]
      const route = scenario.route === 'hybrid' ? person.route : scenario.route
      const apiDay = route === 'hybrid' && draft.appFromDay && (event.day < draft.appFromDay || event.day > (draft.appThroughDay || draft.days))
      const via = person.device ? person.via : route === 'server' || apiDay ? 'server-only' : 'client+server'
      const actions = scenario.actions.filter(key => {
        const a = project.actions[key]
        return (!person.actions || person.actions.includes(key)) && (!a.roles || a.roles.includes(person.role)) &&
         (!a.devices || a.devices.includes(event.device)) && (!a.routes || a.routes.includes(via))
      })
      if (!actions.includes(event.kind)) event.kind = actions[0]
      const parameters = Object.entries(project.actions[event.kind]?.parameters ?? {}).map(([key,rule]) => {
        const value = event[key]
        if (rule.role) return select(esc(key),esc(key),value,entries.filter(p=>p.role===rule.role).map(p=>[p.id,p.name]))
        if (rule.choices) return select(esc(key),esc(key),value,[...(rule.required?[]:[['','Auto']]),...rule.choices.map(v=>[v,project.titles?.[v] ?? v])])
        if (rule.type === 'boolean') return select(esc(key),esc(key),value,[['true','Yes'],['false','No']])
        if (rule.type === 'integer' || rule.type === 'number') return num(esc(key),esc(key),value,rule.min??0,rule.max??99999,!!rule.required)
        return field(esc(key),esc(key),value,'text',rule.required?'required':'')
      }).join('')
      form.innerHTML = num('Day','day',event.day,1,draft.days)+num('Hour · UTC','hour',event.hour,0,23)+
        select('Person','actor',event.actor,entries.map(p=>[p.id,p.name]))+select('Device','device',event.device,devices)+
        select('Action','kind',event.kind,actions.map(key=>[key,actionName(key)]))+parameters+
        `<button class="primary" ${!event.kind?'disabled':''}>${existing ? 'Update' : 'Add action'}</button>`
    }
    inputs()
    form.oninput = ({target:f}) => {
      event[f.name] = f.type === 'number' ? +f.value : f.value
    }
    form.onchange = ({target:f}) => {
      if (['actor','device','kind','day'].includes(f.name)) inputs()
    }
    form.onsubmit = e => {
      e.preventDefault()
      const row = existing && existing.kind === event.kind ? {...existing} : {}
      for (const [key,value] of new FormData(form)) {
        if (!value) { delete row[key]; continue }
        const type = project.actions[event.kind].parameters?.[key]?.type
        row[key] = form.elements[key].type === 'number' ? +value : type === 'boolean' ? value === 'true' : value
      }
      if (entries.find(p=>p.id===row.actor)?.device) delete row.device
      if (existing) owner.splice(owner.indexOf(existing),1,row)
      else owner.push(row)
      changed()
      agenda()
      appointment()
    }
  }
  function agenda() {
    const selected = new Set(people().map(p=>p.id))
    const names = new Map([...project.personas,...project.editors??[]].map(p=>[p.id,p.name]))
    const rows = [draft.appointments,draft.editorial ?? []].flatMap(owner=>owner.map(e=>({
      e,owner,inCast:[e.actor,e.viewer,e.sender].every(id=>!id||selected.has(id))
    })))
    rows.sort((a,b)=>a.e.day-b.e.day || (a.e.hour??0)-(b.e.hour??0))
    $('agenda').innerHTML = rows.map(({e,inCast},i)=>`<div><b>Day ${e.day}${e.hour==null?'':' · '+String(e.hour).padStart(2,'0')+':00'}</b>
      <span>${esc(names.get(e.actor) ?? e.actor)}${inCast?'':' · Outside cast'}</span><span>${esc(actionName(e.kind))} · ${esc(project.editors?.find(p=>p.id===e.actor)?.deviceName??project.devices[e.device]??'Auto')}</span>
      <small>${esc(e.name??project.titles?.[e.content]??'')}</small><button data-edit="${i}" ${inCast?'':'disabled'}>Edit</button><button data-remove="${i}">Remove</button></div>`).join('')
    $('agenda').onclick = ({target}) => {
      const {edit,remove} = target.dataset
      if (edit != null) {
        const {e,owner} = rows[edit]
        appointment(e,owner)
        form.scrollIntoView({block:'center'})
      }
      if (remove != null) {
        const {e,owner} = rows[remove]
        owner.splice(owner.indexOf(e),1)
        changed()
        agenda()
        appointment()
      }
    }
  }
  appointment()
  agenda()
}
