const lostSession=v=>v.session?.lost===true
const signBackIn=v=>!!v.session?.action
const actionLabel=L.sessionActions ? (Object.values(L.sessionActions).length===1?Object.values(L.sessionActions)[0]:'Session action') : 'Sign back in'
const sessionEvent=L.sessionEvent||(L.sessionStates?'Session action':'Sign-in')
const recoveryLabel=L.sessionRecovered||(L.sessionStates?'Session restored':'Signed back in')
const signIn=v=>v.attempted&&(signBackIn(v)||v.types?.includes('signIn'))
const recovered=v=>v.session?.recovered??(!L.sessionStates&&signBackIn(v)&&v.session?.state==='valid')
const refreshMissing=v=>v.types?.includes('refresh')&&v.auth?.some(a=>a.session===false&&/refresh/i.test(a.operation))
const sessionLabels=L.sessionStates??{valid:'Valid session',invalid:'Invalid session',signedOut:'Signed out',guest:'Guest',unknown:'Session unknown',account:'Signed in',rejected:'Refresh returned no session'}
function sessionState(v){
 if(v.session?.state)return v.session.state
 if(refreshMissing(v))return 'rejected'
 if(!v.types||v.types.some(k=>k==='signOut'||k==='signOutEverywhere'))return 'unknown'
 const viewer=v.viewer??v.observations?.session?.viewer
 if(viewer==='USER'||viewer==='account')return 'account'
 if(viewer==='GUEST'||viewer==='guest')return 'guest'
 return viewer==='none'?'signedOut':'unknown'
}
function sessionBadge(v){
 if(!v.attempted)return ''
 const state=sessionState(v)
 if(state==='unknown'&&!v.session?.state)return ''
 const label=recovered(v)?recoveryLabel:v.session?.accessRejected&&!lostSession(v)?'Access rejected':sessionLabels[state]||state
 return `<span class="session ${lostSession(v)?'lost':x(state)}">${lostSession(v)?'Session lost → ':''}${x(label)}</span>`
}
const isPreview=data.run.id==='preview'
const hasFacts=v=>!!v.session?.state||!!v.manual?.startedAt||Object.values(v.observations??{}).some(value=>value!=null)
const mediaRequests=v=>(v.captures??[]).filter(c=>c.format!=='observation')
const noScreen=v=>v.source==='server'&&mediaRequests(v).length>0
function missingMedia(v){
 if(noScreen(v))return false
 if(v.captureError)return true
 if(!v.attempted)return false
 const requested=mediaRequests(v)
 if(!requested.length)return false
 const images=requested.filter(c=>c.format==='screenshot').length
 return files(v,'image/').length<images||files(v,'video/').length<requested.length-images
}
const evidenceOptions=isPreview?[
 ['plannedFacts','Observations requested',v=>v.captures?.some(c=>c.format==='observation')],
 ['appMedia','App media requested',v=>v.source==='device'&&mediaRequests(v).length],
 ['noScreen','API · no screen',noScreen]
]:[
 ['any','Any evidence',v=>hasFacts(v)||attached(v)],['facts','Observations',hasFacts],
 ['image/','Screenshots',v=>files(v,'image/').length],['video/','Video',v=>files(v,'video/').length],
 ['requested','Media requested',v=>mediaRequests(v).length],['missing','Missing app media',missingMedia],['noScreen','API · no screen',noScreen],['error','Errors',failed]
]
function capturePlan(){
 const requests=visits.filter(v=>v.source==='device').flatMap(mediaRequests)
 const count=type=>fmt(requests.filter(c=>c.format===type).length)
 return `<h3>Capture plan</h3>${quoteRow('App screenshots',count('screenshot'))}${quoteRow('App clips',count('video'))}
  ${quoteRow('Device recordings',count('recording'))}
  <div>${evidenceOptions.map(([key,label,match])=>filterButton('capture',key,label+' · '+fmt(visits.filter(match).length))).join('')}</div>
  <p>Select a category to show those visits. API visits have no screen. Edit capture moments in Personas or Routines.</p>`
}
const sessionOptions=[
 ['lost','Session lost',lostSession],['login',sessionEvent+' attempts',signIn],
 ['relogin',actionLabel,signBackIn],
 ['recovery','Session loss or response',v=>lostSession(v)||signBackIn(v)],
 ...[...new Set(timeline.map(v=>v.session?.atOpen).filter(Boolean))].map(state=>
  ['entry-'+state,(sessionLabels[state]||state)+' on entry',v=>v.session?.atOpen===state]),
 ['rejected','Refresh without session',refreshMissing],
 ['access','Access rejected',v=>v.session?.accessRejected],
 ...Object.entries(sessionLabels).filter(([k])=>k!=='rejected').map(([key,label])=>[key,label,v=>v.attempted&&sessionState(v)===key])
]
const quoteRow=(label,value,cls='')=>`<div class="dataRow ${cls}"><span>${x(label)}</span><strong>${x(value)}</strong></div>`
const numeric=t=>Number.isFinite(t)?shortTime(t):'—'
function narrative(v){
 const p=crew.get(v.actor)
 const name=x(firstName(p))
 if(v.types){
  if(v.error)return x(v.error)
  if(!v.attempted&&(data.run.stopped||data.run.interrupted))return 'No attempt was recorded before the run ended.'
  if(!v.attempted)return `${name} is scheduled to ${x(phrase(v).toLowerCase())} on ${x(device(v).label)}.`
  return `${name} · ${x(phrase(v))} · ${x(device(v).label)}`
 }
 if(missedStart(v))return `${name} expected ${numeric(v.from)}. The first start was ${numeric(v.first)}. ${v.retries?'A retry opened at '+numeric(v.playing)+'. The first result still counts as a missed start.':''}`
 if(failed(v))return `The recorded “${x(v.action)}” action failed for ${name}. Check the plan and observations for details.`
 if(!v.attempted)return `This action was planned for ${name}. No attempt was recorded.`
 if(!v.completed)return `An attempt was recorded for ${name} without a final result.`
 const curated=stories.flatMap(s=>s.steps).find(([id])=>id===v.visitId)
 if(curated)return x(curated[2])
 if(v.source==='fixture')return `The fixture recorded the “${x(v.action)}” action for ${name}.`
 if(v.action==='play'){
  if(v.format==='live')return v.source==='device'?`${name} opened a live broadcast. The app sampled the stream from ${numeric(v.first)} to ${numeric(v.screenStop)}. These are live player readings. There is no saved resume point.`:`The server recorded ${name} joining a live programme. There is no saved resume point.`
  if(v.source==='server')return `The server recorded ${name}’s progress${v.handoff?' after a change of device':''}. The saved position went from ${numeric(v.before)} to ${numeric(v.after)}. No app was opened.`
  if(v.pending)return `${name} reached ${numeric(v.screenStop)} with ${v.pending} pending updates. The server still showed ${numeric(v.after)}.`
  return `${name} ${v.intent==='rewatch'?'watched again':v.finished?'finished watching':'watched'} on ${x(device(v).label)}. The recorded player position went from ${numeric(v.first)} to ${numeric(v.screenStop)}. The server saved ${numeric(v.after)}.`
 }
 const r=receipts[v.visitId]?.[0]
 return `${name} ${x(phrase(v).toLowerCase())}${v.viewer&&v.viewer!==p.id?' for '+x(who(v.viewer)):''}. ${r?.observed?'The app recorded the action.':v.source==='server'?'The action ran on the sandbox server.':''}`
}
function details(v){
 const rows=[]
 const add=(key,value,cls)=>rows.push(quoteRow(key,value,cls))
 const stamp=(key,val,cls)=>{if(Number.isFinite(val))add(key,shortTime(val),cls)}
 if(v.types&&v.attempted&&v.elapsed)add('Visit duration',Math.round(v.elapsed)+' ms')
 if(v.attemptedAt)add('Wall time',v.attemptedAt)
 if(v.mode)add('Device entry',v.mode)
 for(const [label,fact] of Object.entries(v.observations??{})){
  if(fact&&typeof fact==='object'){
   for(const [key,value] of Object.entries(fact))if(label!=='session'||key!=='presentedRef')add(label+' · '+key,String(value??'Unavailable'))
  }else add(label,fact??'Unavailable')
 }
 if(v.clientDevice)add('Declared client',v.clientDevice)
 for(const item of v.auth??[]){
  add(item.operation,[item.status,item.rejected?'Rejected':item.session===true?'Session returned':item.session===false&&/refresh/i.test(item.operation)?'No session returned':'',item.account,item.viewer].filter(Boolean).join(' · '),item.rejected?'danger':'')
  if(item.reason)add('Response reason',item.reason,'danger')
  if(item.at)add('Response · wall time',item.at)
  if(item.sentAt)add('Runner clock · request',item.sentAt)
  if(item.observedAt&&item.observedAt!==item.sentAt)add('Runner clock · response',item.observedAt)
  if(item.expiresAt)add('Access expires',item.expiresAt)
  if(Number.isFinite(item.expiresIn))add('Lifetime returned',fmt(item.expiresIn)+' s')
  if(item.presentedRef)add(/refresh/i.test(item.operation)?'Refresh presented':'Access presented',item.presentedRef)
  if(item.accessRef)add('Access reference',item.accessRef)
  if(item.refreshRef)add('Refresh reference',item.refreshRef)
 }
 for(const c of mediaRequests(v))add('Requested '+c.format,[c.moment,v.source==='server'?'No screen on API':''].filter(Boolean).join(' · '))
 if(mediaRequests(v).length&&v.attempted)add('Media recorded',files(v).length+' of '+mediaRequests(v).length+' requested')
 if(v.operations)for(const [name,count] of Object.entries(v.operations))add(name,count)
 if(missingMedia(v))add('Capture',v.captureNote||'Unavailable')
 const play=v.action==='play',live=v.format==='live'
 if(play){
  if(!live)stamp('Server before',v.before)
  if(!live)stamp('Planned start',v.from)
  if(!live)stamp('Planned stop',v.target)
  stamp('Resume before seeking',v.resumed)
  if(Number.isFinite(v.first))add(v.types?'First player reading':live?'First live reading':Number.isFinite(v.resumed)?'First reading after seek':'First app reading',shortTime(v.first)+' · '+v.first.toFixed(2)+' s',missedStart(v)?'danger':'')
  if(v.retries)stamp('Retry',v.playing)
  stamp(live?'Last live reading':'Last app reading',v.screenStop)
  if(!live)stamp('Server after',v.after)
  if(v.pending)add('Updates waiting',v.pending)
  if(v.source==='server')add('App playback','Not exercised')
 }else{
  const r=receipts[v.visitId]?.[0]
  add('Planned action',v.action)
  if(v.viewer&&v.viewer!==v.actor)add('Viewer',crew.get(v.viewer)?.name??v.viewer)
  if(r?.kind)add('Recorded action',L.actions[r.kind]||r.kind)
  if(r?.observed)add('In app','Observed')
  if(r?.stored)add('Server receipt','Stored')
  if(r?.read)add('Read back','Yes')
  if(r?.matched!==undefined)add('Response',r.matched?'Matched':'Unexpected')
 }
 for(const test of (v.checks??[]).filter(check=>check.passed===false)){
  add(test.name,test.missing?'Missing observation':'Failed','danger')
 }
 if(v.expired||v.serviceExpired)add('Session expired','Yes')
 if(v.types?.includes('refresh')||v.renewed||v.serviceRenewed)add(v.types?'Session refresh request':'Session refreshed','Yes')
 if(v.prompt)add('Planned prompt',v.prompt.response+' · '+shortTime(v.prompt.position))
 if(v.marker?.response)add('Prompt action',v.marker.response+' · '+shortTime(v.marker.position))
 if(v.marker?.phone){
  const phone=v.marker.phone
  add('QR handoff',device(phone).label+' · '+phone.at)
  if(phone.action)add('Phone action',phone.action)
  if(phone.screen)add('Phone screen',phone.screen)
 }
 if(v.runner)add('Runner',v.runner)
 if(Number.isFinite(v.skew))add('Clock difference',v.skew+' ms')
 if(!v.types)add('Recorded result',v.status,failed(v)?'danger':'')
 return `<details class="fold" ${hasFacts(v)?'open':''}><summary>Plan and observations</summary>${rows.join('')}</details>`
}
function activity(v){
 const rows=playback[v.visitId]||[]
 const returns=lateEvents.filter(r=>r.originVisitId===v.visitId&&r.visitId!==v.visitId)
 const linked=[...rows,...returns]
 if(!linked.length)return ''
 const lines=linked.map(r=>{
  const name=String(r.kind||'Event').replace(/^PLAYBACK_/,'').replaceAll('_',' ').toLowerCase()
  const dateTime=s=>date(1+Math.round((midnight(s)-start)/dayMs))+' · '+utc(s).slice(11,19)
  const ref=r.visitId===v.visitId?r.originVisitId:r.visitId
  const link=r.late&&ref!==v.visitId&&events.has(ref)&&visits.includes(events.get(ref))?`<button data-visit="${x(ref)}">${r.visitId===v.visitId?'From':'Arrived at'} #${x(ref)} ${icon('arrow')}</button>`:''
  return `<div class="trace"><div><strong>${x(name)} ${Number.isFinite(r.seconds)?shortTime(r.seconds):''}</strong><small>${dateTime(r.at)}${r.late&&r.receivedAt?'<br>Received '+dateTime(r.receivedAt):''}</small></div>${link}</div>`
 }).join('')
 return `<details class="fold" ${linked.some(r=>r.late)?'open':''}><summary>Player events · ${linked.length}</summary>${lines}</details>`
}
function relations(v){
 const p=crew.get(v.actor)
 const visitsForItem=v.thread?visits.filter(r=>r.thread===v.thread):v.item?p.visits.filter(r=>r.item===v.item&&r.action===v.action):[]
 if(visitsForItem.length<2)return ''
 const idx=visitsForItem.indexOf(v),short=visitsForItem.slice(Math.max(0,idx-2),idx+3)
 return `<div class="related"><h3>${v.thread?'In this conversation':'Same title'}</h3>${short.map(r=>`<button data-visit="${x(r.visitId)}" ${r===v?'disabled':''}>
  <span class="device ${mark(r)}">${icon(mark(r))}</span><span>${date(r.day)} · ${x(who(r.actor))}<small>${x(phrase(r))} · ${x(src(r))}</small></span>
  <b>${r.action==='play'&&r.format!=='live'?shortTime(r.screenStop??r.after):''} ${icon(r===v?'circle':'forward')}</b></button>`).join('')}</div>`
}
function sessionReadout(v){
 if(!v.attempted||!v.types&&!v.session?.state)return ''
 const state=sessionState(v)
 const opening=v.session?.atOpen
 const reason=v.session?.reason
 const latest=sessionLabels[state]||state
 const action=v.session?.attempt?.action||v.session?.action||(signIn(v)?'signIn':null)
 const sequence=opening===state&&!action?[latest+' on entry and at last observation']:
  [opening&&'On entry · '+(sessionLabels[opening]||opening),action&&((signBackIn(v)&&L.sessionActions?.[action])||L.actions[action]||action),latest].filter(Boolean)
 const caption=[lostSession(v)&&'Session lost',v.session?.accessRejected&&'Access rejected',signBackIn(v)&&(recovered(v)?recoveryLabel:actionLabel+' attempted'),
  state==='rejected'&&latest].filter(Boolean).join(' · ')||'Session'
 const reference=v.observations?.session?.presentedRef
 const warn=lostSession(v)||v.session?.accessRejected||['invalid','signedOut','rejected'].includes(state)
 return `<section class="sessionCard ${warn?'alert':''}"><strong>${handoffLabel(v)?handoffLabel(v)+' · ':''}${x(caption)}</strong>
  ${caption!==latest?`<div>${x(sequence.join(' → '))}</div>`:''}
  ${v.session?.previous?quoteRow('Prior state on arrival',sessionLabels[v.session.previous]||v.session.previous):''}
  ${v.session?.attempt?.at?quoteRow('Attempt (UTC)',v.session.attempt.at):''}
  ${reason?`<small>${x(reason)}</small>`:''}
  ${reference?`<small>First access presented · ${x(reference)}</small>`:''}</section>`
}
function manualReadout(v){
 const manual=v.manual
 if(!manual)return ''
 const facts=[['Schedule',manual.at],['Initial control',manual.operator==='agent'?'Agent':'Human'],['Started (UTC)',manual.startedAt],
  ...(manual.transfers??[]).map(t=>[t.operator==='human'?'Handed to human':'Handed to agent',t.at]),
  ['Ended (UTC)',manual.endedAt],['Last device clock',manual.deviceAt],['Last reported screen',manual.screen],
  ['Last reported state',sessionLabels[manual.state]||manual.state],['Outcome',manual.outcome]]
 return `<section class="sessionCard"><strong>Breakpoint · ${manual.phase==='before'?'before action':'after visit'}</strong>${facts.filter(([,value])=>value!=null).map(([name,value])=>quoteRow(name,value)).join('')}</section>`
}
function showVisit(v,asset='clip',back){
 if(!v)return
 sheet.dataset.visit=v.visitId
 returnTo=back
 const owner=crew.get(v.actor)
 const index=inStory(v)
 if(panel==='story'&&index>=0)beat(index)
 else{
  if(panel!=='day')panel='person'
  selected=v;day=v.day;current=owner;render()
 }
 const coverage=`${x(src(v))} · ${x(v.clientDevice||device(v).label)}${v.source==='server'&&v.role!=='editor'?' profile':''}`
 const position=v.format==='live'?'Live programme':v.action==='play'?v.format==='episode'?'Episode':'Programme':title(v)===phrase(v)?'Activity':phrase(v)
 present('visit',breadcrumb('Action #'+v.visitId,slugOf(v))+`<div class="inspect">
  ${typeof takeoverButton==='function'?takeoverButton(v):''}
  ${manualReadout(v)}
  ${sessionReadout(v)}
  ${mediaFrame(v,asset)}
  <div class="record">
    <button class="byline" data-focus="${x(owner.id)}">${nod(owner)}<span>${x(owner.name)}<small>${date(day)} · ${clock(v)} UTC · Day ${day}</small></span>${icon('forward')}</button>
    <div class="eyebrow">${x(position)}${failed(v)&&position!==failureLabel(v)?' · '+failureLabel(v):''}</div>
    <h2>${x(title(v))}</h2>
    <p>${narrative(v)}</p>
    ${factCards(v)}
    <div class="source">${coverage}</div>
    ${details(v)}${activity(v)}${relations(v)}
    ${v.action==='play'?`<p class="fine">${x(L.coverage)}</p>`:''}
  </div>
 </div>`,'Action '+v.visitId)
 attachVideo(v)
}
function daySpotlight(rows){
 if(!rows.length)return ''
 const feature=[rows.find(failed),rows.find(v=>v.role==='editor'),rows.find(attached),rows.find(v=>v.thread),rows.find(v=>v.handoff),rows.find(v=>v.source==='device'),rows[0]].find(Boolean)
 const p=crew.get(feature.actor)
 const label=failed(feature)?failureLabel(feature):feature.role==='editor'?'From the editors':attached(feature)?'On screen':feature.handoff?'Across devices':'In focus'
 return `<button class="spot" data-visit="${x(feature.visitId)}" style="--tint:${p.color}"><span class="mini">${x(label)} · ${clock(feature)}</span>
 <span>${nod(p)}<span><strong>${x(p.name)}</strong>${x(phrase(feature))}${title(feature)!==phrase(feature)?' · '+x(title(feature)):''}</span>${icon('forward')}</span></button>`
}
function bio(p){
 returnTo=undefined
 const total=Object.keys(p.days).length
 const byTitle=Object.entries(groupBy(p.visits.filter(v=>v.action==='play'),title)).sort((a,b)=>b[1].length-a[1].length)
 const deviceCounts=Object.values(groupBy(p.visits,v=>v.device))
 const counts=deviceCounts.map(rows=>quoteRow(device(rows[0]).label,fmt(rows.length)+' actions')).join('')
 const favourite=byTitle.slice(0,3).map(([name,rows])=>`<button class="rank" data-visit="${x(rows[0].visitId)}">${x(name)}<b>${fmt(rows.length)} ${icon('forward')}</b></button>`).join('')
 present('bio',breadcrumb('About '+p.name)+`<div class="bio">${profile(p)}
 <div class="traits">${peopleLabel(p).map(t=>`<span>${x(t)}</span>`).join('')}</div>
 ${quoteRow('Active days',total+' of '+(lastDay-firstDay+1))}${counts}
 ${quoteRow('In the app',fmt(p.visits.filter(v=>v.source==='device').length))}
 ${quoteRow('Server only',fmt(p.visits.filter(v=>v.source==='server').length))}
 ${byTitle.length?`<h3>Most visited</h3>${favourite}`:''}
 <button class="primary" data-focus="${x(p.id)}">Follow ${x(firstName(p))} ${icon('arrow')}</button></div>`,p.name)
}
function changes(){
 const previous=new Map(),pairs=[]
 for(const v of visits){
  if(v.action!=='play')continue
  const key=JSON.stringify([v.actor,v.item])
  const prior=previous.get(key)
  if(v.handoff)pairs.push({prior,v})
  previous.set(key,v)
 }
 if(!pairs.length)return ''
 const matching=pairs.filter(({v,prior})=>prior&&prior.device!==v.device&&Number.isFinite(prior.after)&&prior.after===v.before)
 const app=matching.filter(({prior,v})=>prior.source==='device'&&v.source==='device')
 const api=matching.filter(({prior,v})=>prior.source==='server'&&v.source==='server')
 const mixed=matching.filter(({prior,v})=>prior.source!==v.source)
 const starts=pairs.filter(({v})=>v.source==='device'&&v.intent==='resume')
 const observed=starts.filter(({v})=>Number.isFinite(v.resumed))
 return `<h3>Switching devices</h3>
 ${quoteRow('Matching saved positions',matching.length+' of '+pairs.length)}
 ${quoteRow('App to app',app.length)}
 ${quoteRow('App and API',mixed.length)}
 ${quoteRow('API to API',api.length)}
 <p class="fine">These compare the saved server position before and after a switch. Of ${starts.length} returns to the app, ${observed.length} recorded the resume position before the scenario moved the player.</p>`
}
function numbers(){
 returnTo=undefined
 const total=visits.length,missed=visits.filter(missedStart),otherFailures=visits.filter(v=>failed(v)&&!missedStart(v)),server=visits.filter(v=>v.source==='server')
 const app=visits.filter(v=>v.source==='device'),editor=server.filter(v=>v.role==='editor').length
 const log=filtered?visits.flatMap(v=>playback[v.visitId]||[]):data.log||[]
 const remaining=visits.filter(v=>!['server','device'].includes(v.source))
 const stat=(value,label)=>`<div${value&&label==='Errors'?' class="warn"':''}><strong>${fmt(value)}</strong><small>${x(label)}</small></div>`
 const breakdown=Object.values(groupBy(app,v=>v.device)).map(rows=>quoteRow(device(rows[0]).label,fmt(rows.length))).join('')
 const count=f=>fmt(visits.filter(f).length)
 const span=!filtered&&Number.isFinite(data.run.elapsed)?shortTime(data.run.elapsed/1000):null
 if(data.run.id){
  const attempts=visits.filter(v=>v.attempted)
  const traffic=Object.values(groupBy(isPreview?visits:attempts,v=>v.source+'/'+v.device))
  const video=new Set(mediaVisits.flatMap(v=>files(v,'video/').map(a=>a.file)))
  present('numbers',breadcrumb(filtered?'Selection details':'Run details')+`<div class="run">
   <h2>${date(firstDay)} – ${date(lastDay,{month:'short',day:'numeric',year:'numeric'})}</h2>
   <p>${x(L.label)} · ${x(L.caption)} · Seed ${x(data.run.seed)}</p>
   ${data.run.checksum?quoteRow('Plan',data.run.checksum.slice(0,12)):''}
   <div class="breakdown">${stat(people.length,'People')}${stat(total,'Planned visits')}${isPreview?'':stat(attempts.length,'Attempts')+stat(visits.filter(failed).length,'Errors')}</div>
   ${isPreview?`<div class="evidenceStats">${capturePlan()}</div>`:`
   ${span?quoteRow('Elapsed',elapsedLabel(data.run.elapsed)):''}${quoteRow('Player events',fmt(log.length))}
   ${quoteRow('Visits with observations',count(hasFacts))}
   ${quoteRow('Screenshots',mediaVisits.flatMap(v=>files(v,'image/')).length)}${quoteRow('Video files',video.size)}
   ${quoteRow('Missing app media',count(missingMedia))}${quoteRow('Media requested on API · no screen',count(noScreen))}
   <h3>Session activity</h3>
   ${sessionOptions.map(([,label,test])=>{const n=visits.filter(test).length;return n?quoteRow(label,fmt(n)):''}).join('')}
   `}
   <h3>${isPreview?'Planned visits':'Attempts'} by route</h3>
   ${traffic.map(rows=>quoteRow((rows[0].source==='server'?'API · ':'App · ')+device(rows[0]).label,fmt(rows.length))).join('')}
   ${people.map(p=>quoteRow(p.name+' · '+p.persona,isPreview?fmt(p.visits.length):p.visits.filter(v=>v.attempted).length+' / '+p.visits.length)).join('')}
   ${otherFailures.slice(0,10).map(v=>rowButton(v,true,true)).join('')}
   ${otherFailures.length>10?'<p>Choose Errors in the evidence filter to browse all recorded errors.</p>':''}
   <p class="fine">${x(L.coverage)}</p></div>`,'Run details')
  return
 }
 const notes=span?`${span} elapsed · ${data.run.workers||1} runners`:''
 present('numbers',breadcrumb('About this run')+`<div class="run">
  <h2>${date(firstDay)} – ${date(lastDay,{month:'short',day:'numeric',year:'numeric'})}</h2>
  <p>${x(L.context)}</p>
  <div class="breakdown">${stat(total,'Planned')}${stat(visits.filter(v=>v.attempted).length,'Attempts')}${stat(visits.filter(v=>v.completed).length,'Recorded')}${stat(visits.filter(failed).length,'Errors')}</div>
  ${notes?`<div class="source">${x(notes)}</div>`:''}
  <h3>Where actions ran</h3><div class="meter" ${!app.length&&!server.length?'hidden':''}><i style="width:${100*app.length/Math.max(1,app.length+server.length)}%"></i></div>
  <div class="split"><b>${fmt(app.length)} in apps</b><b>${fmt(server.length)} server only</b></div>
  ${Object.values(groupBy(remaining,v=>v.source)).map(rows=>quoteRow(src(rows[0]),fmt(rows.length))).join('')}${breakdown}${quoteRow('Viewer API',fmt(server.length-editor))}${quoteRow('Editor API',fmt(editor))}
  ${missed.length?`<h3>First starts that missed</h3><p>A successful retry never replaces the original result. Select an action for the readings.</p>${missed.map(v=>rowButton(v,true,true)).join('')}`:''}
  ${otherFailures.length?`<h3>Failed actions</h3>${otherFailures.map(v=>rowButton(v,true,true)).join('')}`:''}
  ${changes()}
  <h3>Across the season</h3>
  ${quoteRow('Viewing sessions',count(v=>v.action==='play'))}
  ${quoteRow('Actions with a session refresh',count(v=>v.renewed||v.serviceRenewed))}
  ${quoteRow('Player events',fmt(log.length))}${quoteRow('Late player events',fmt(lateEvents.length))}
  ${quoteRow('Actions in conversations and shares',count(v=>v.thread))}
  ${quoteRow('Screenshots',fmt(visits.flatMap(v=>files(v,'image/')).length))}${quoteRow('Clips',fmt(visits.flatMap(v=>files(v,'video/')).length))}
  <p class="fine">${x(L.coverage)}</p>
  ${mediaVisits.length?'<button class="primary" data-high="media">Explore screens and clips '+icon('arrow')+'</button>':''}</div>`,'About this run')
}
