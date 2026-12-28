'use strict'
const {people:roster,visits:timeline,labels:L,summary,media={}}=data
let people=roster,visits=timeline,byDay,mediaVisits,stories,filtered=false
const el=id=>document.getElementById(id)
const html=(id,value)=>el(id).innerHTML=value
const x=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt=n=>n.toLocaleString('en-US')
const dayMs=86400000
const utc=s=>new Date(s).toISOString()
const midnight=s=>Math.floor(Date.parse(s)/dayMs)*dayMs
const start=data.run.start?midnight(data.run.start):visits.reduce((at,v)=>Math.min(at,midnight(v.at)),Infinity)
const date=(d,opts={month:'short',day:'numeric'})=>new Date(start+(d-1)*dayMs).toLocaleDateString('en-US',{timeZone:'UTC',...opts})
const range=(lo,hi)=>Array.from({length:hi-lo+1},(_,i)=>i+lo)
const colors=['#c2b9ff','#f1a986','#76d7bf','#ffc66c','#9bc7fa','#f5b4ce','#d3e485','#baccef','#91dfc8']
const groupBy=(list,key)=>list.reduce((all,item)=>{(all[key(item)]??=[]).push(item);return all},Object.create(null))
const mapBy=(list,key)=>new Map(list.map(v=>[v[key],v]))
const crew=mapBy(people,'id')
const items=mapBy(data.catalogue||[],'id')
const events=mapBy(visits,'visitId')
const attached=v=>v.evidence?.some(a=>media[a.file])
const failed=v=>!!v.error||v.status==='failed'
const missedStart=v=>!v.types&&failed(v)&&v.action==='play'&&Number.isFinite(v.from)&&Number.isFinite(v.first)&&
 v.checks?.some(check=>check.kind==='comparison'&&check.name===(L.openingCheck??'opening')&&check.passed===false&&
  !check.missing&&check.expected===v.from&&check.actual===v.first)
const failureLabel=v=>v.types?'Recorded error':missedStart(v)?'Missed start':'Failed action'
function device(v){
 const info=L.devices?.[v.device]
 const guess=/^(?:web|browser|desktop)$/i.test(v.device)?'web':'other'
 const glyph=info?.icon==='browser'?'web':info?.icon
 return {icon:['tv','phone','web','admin','other'].includes(glyph)?glyph:guess,label:info?.label||(guess==='web'?'Web':v.device)}
}
const devices=p=>(p.visibleDevices||p.devices).map(id=>device({device:id}))
const sourceLabel=p=>L.terms?.route?.[p.route]||p.route||(p.role==='editor'?'Server only':'')
const cadence=p=>p.intervalDays>1?'Every '+p.intervalDays+' days':p.cadence==='daily'&&Object.keys(p.days).length<data.run.days?'':L.terms?.cadence?.[p.cadence]||p.cadence
const peopleLabel=p=>[sourceLabel(p),cadence(p),...p.interests||[]].filter(Boolean)
const rowsFor=(p,d)=>p.days[d]||[]
const videoFile=file=>media[file]?.startsWith('data:video/')||/\.(mp4|webm)$/.test(file)
const files=(v,key='')=>v.evidence?.filter(a=>media[a.file]&&(!key||videoFile(a.file)===(key==='video/')))||[]
const lateEvents=(data.log||[]).filter(v=>v.late)
const playback=groupBy(data.log||[],v=>v.visitId)
const receipts=groupBy(data.responses||[],v=>v.visitId)
const mark=v=>v.role==='editor'?'admin':device(v).icon
const title=v=>v.programme||items.get(v.item)?.title||(failed(v)||!v.attempted?v.action:L.actions?.[v.action]||v.action)
const transitions={takeover:'API → App',fromApp:'App → API',manual:'Manual control'}
const handoffLabel=v=>v.takeover?transitions.takeover:v.fromApp?transitions.fromApp:''
const src=v=>handoffLabel(v)?(v.attempted?'':'Planned · ')+handoffLabel(v):v.types&&!v.attempted?(v.source==='server'?'Planned · API':'Planned · app'):v.source==='server'?'Server only':v.source==='device'?'App + server':v.source==='fixture'?'Fixture':'Unobserved'
const shortTime=seconds=>Number.isFinite(seconds)?Math.floor(Math.round(seconds)/60)+':'+String(Math.round(seconds)%60).padStart(2,'0'):'—'
const elapsedLabel=ms=>ms<60000?(ms/1000).toFixed(1)+'s':shortTime(ms/1000)
const clock=v=>utc(v.at).slice(11,16)
const time=v=>date(v.day)+' · '+clock(v)
const firstName=p=>p.name.split(' ')[0]
const who=id=>firstName(crew.get(id)||{name:id})
const nod=(p,full=false)=>`<span class="portrait ${full?'large':''}" style="--hue:${p.color}">${avatar(p.index)}</span>`
paths.web='M3 5h18v14H3ZM3 10h18M6 7.5h.1m3 0h.1'
paths.link='M10 14l4-4m-7 2-3 3a4 4 0 0 0 6 6l4-4m3-5 3-3a4 4 0 0 0-6-6l-4 4'
paths.search='M17 17l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0'
paths.list='M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1'
paths.stats='M4 20V9M10 20V4M16 20v-8M22 20V7'
paths.up='M5 15l7-7 7 7'
paths.back='M15 5l-7 7 7 7'
paths.forward='M9 5l7 7-7 7'
paths.expand='M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4'
paths.star='M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z'
paths.scene='M3 5h18v14H3ZM3 10h18M8 5l-3 5m10-5-3 5m9-5-3 5M10 13l4 2-4 2Z'
paths.circle='M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0'
paths.down='M5 9l7 7 7-7'
paths.arrowRight='M5 12h14m-5-5 5 5-5 5'
for(const v of visits)v.day=Math.round((midnight(v.at)-start)/dayMs)+1
const days=visits.reduce((n,v)=>Math.max(n,v.day),data.run.days||0)
let firstDay=1,lastDay=days,viewStart=1,viewEnd=days
const months=[]
for(const d of range(1,days)){
 const name=date(d,{month:'short'})
 if(months.at(-1)?.name!==name)months.push({name,start:d,count:0})
 months.at(-1).count++
}
for(const [index,p] of people.entries()){
 p.index=index;p.color=colors[index%colors.length]
}
const allStories=(L.stories||[]).filter(s=>s.steps.length&&s.steps.every(([id])=>events.has(id)))
let selected=(follow&&(events.get(data.run.active?.at(-1)?.visitId)||visits.findLast(v=>v.attempted)))||events.get(L.first)||visits[0], day=selected.day, current=crew.get(selected.actor)
let story=allStories.find(s=>s.steps.some(([id])=>id===selected.visitId))
let speed=1, timer=0, mode='rest', panel=story?'story':'person'
const legends={phone:'Phone',tv:'TV',web:'Web',other:'Other',mix:'Multi',admin:'Editor',fault:data.run.id?'Error':visits.some(v=>failed(v)&&!missedStart(v))?'Failed':'Missed start'}
const mediaWidth=matchMedia('(max-width: 900px)')
function classify(rows){
 if(rows.some(v=>v.role==='editor'))return 'admin'
 return new Set(rows.map(v=>v.device)).size>1?'mix':mark(rows[0])
}
function phrase(v) {
 if(v.types?.length)return v.types.map(key=>L.actions[key]||key).join(' · ')
 if(failed(v))return failureLabel(v)
 if(!v.attempted)return 'Planned only'
 if(!v.completed)return 'Incomplete action'
 if(v.action==='play'){
   if(v.reconnect)return 'Reconnected'
   if(v.offline)return 'Watched offline'
   if(v.format==='live')return 'Joined a live show'
   if(v.finished)return v.format==='episode'?'Finished an episode':'Finished watching'
   if(v.handoff)return 'Switched screens'
   if(v.intent==='resume')return 'Continued watching'
 }
 return L.actions[v.action]||v.action
}
const proofIcons=v=>(failed(v)?icon('warn'):'')+(attached(v)?icon(files(v,'video/').length?'scene':'photo'):'')
function drawTicks(){
 const width=el('ruler').clientWidth,step=width/(viewEnd-viewStart+1)
 const labels=[]
 if(step<5){
  for(const m of months){
   const first=Math.max(m.start,viewStart)
   const size=step*(Math.min(m.start+m.count,viewEnd+1)-first)
   if(size<9)continue
   const month=size>=68?'long':size>=24?'short':'narrow'
   labels.push(`<span style="left:${step*(first-viewStart)}px;width:${size}px">${date(first,{month})}</span>`)
  }
 }else{
  const weekly=step<21
  let next=0
  for(let d=viewStart;d<=viewEnd;d++){
   const at=new Date(start+(d-1)*dayMs)
   if(weekly&&d!==viewStart&&at.getUTCDay()!==1)continue
   const size=weekly?42:step
   const left=clamp(step*(d-viewStart+.5)-size/2,0,width-size)
   if(left+.1<next)continue
   const label=step<46&&!weekly?at.getUTCDate():date(d)
   const weekday=date(d,{weekday:step>100?'long':'short'})
   labels.push(`<span style="left:${left}px;width:${size}px"><small>${weekday}</small>${label}</span>`)
   next=left+size
  }
 }
 html('ticks',labels.join(''))
}
function drawBoard(matching){
 const span=viewEnd-viewStart+1,dates=range(viewStart,viewEnd)
 const activity=matching===visits?byDay:groupBy(matching,v=>v.day)
 const counts=dates.map(d=>activity[d]?.length||0)
 const peak=Math.max(1,...counts)
 document.documentElement.style.setProperty('--days',span)
 const visible=months.filter(m=>m.start<=viewEnd&&m.start+m.count>viewStart)
 drawTicks()
 drawBounds(firstDay,lastDay)
 html('bars',counts.map(n=>`<i style="height:${Math.max(9,n/peak*100)}%"></i>`).join(''))
 const seen=new Set()
 const lines=people.map(p=>{
  const activity=dates.map(d=>{
   if(d<firstDay||d>lastDay)return '<i class="outside"></i>'
   const rows=p.days[d]
   if(!rows)return `<i data-day="${d}"></i>`
   const kind=classify(rows)
   seen.add(kind)
   const classes=[kind,rows.every(v=>!v.attempted)&&'planned',rows.length>1&&'many']
   for(const [key,match] of [['proof',attached],['fault',failed],['lost',lostSession],['login',signIn]]){
    if(rows.some(match)){classes.push(key);seen.add(key)}
   }
   return `<i class="${classes.filter(Boolean).join(' ')}" data-day="${d}"></i>`
  }).join('')
  return `<div class="line ${p.role==='editor'?'editor':''}" data-actor="${x(p.id)}">
    <button class="name" data-person="${x(p.id)}" title="View ${x(p.name)}">${nod(p)}<b>${x(p.name)}${data.run.id?`<small>${x(p.persona)}</small>`:''}</b><span class="devices">${devices(p).map(d=>icon(d.icon)).join('')}</span></button>
    <div class="track">${activity}</div></div>`
 }).join('')
 const divisions=visible.slice(1).map(m=>`<div class="division" style="--at:${(m.start-viewStart)/span}"></div>`).join('')
 html('rows',`<div class="rowContent">${lines||'<div class="noMatch">No visits match these filters.</div>'}${lines?`<div class="needle"></div>${divisions}`:''}</div>`)
 html('legend',Object.entries({...legends,proof:'Media',lost:'Session lost',login:sessionEvent}).filter(([key])=>seen.has(key))
  .map(([key,label])=>`<span><i class="${key}"></i>${x(label)}</span>`).join(''))
}
function drawTime(){
 const rows=byDay[day]||[]
 document.documentElement.classList.toggle('running',mode==='all')
 slider('scrubber',day,firstDay,lastDay)
 el('dateRange').parentNode.style.setProperty('--pos',(day-viewStart+.5)/(viewEnd-viewStart+1))
 html('play',icon(mode!=='rest'?'pause':'play')+`<span>${mode!=='rest'?'Pause':data.run.running?'Replay':'Play'}</span>`)
 html('stamp',`<strong>${date(day,{weekday:'short',month:'short',day:'numeric'})}</strong><span>Day ${day} of ${days}</span>`)
 for(const row of el('rows').querySelectorAll('.line')){
   const p=crew.get(row.dataset.actor)
   const active=panel!=='day'&&current===p
   row.classList.toggle('active',active)
   row.classList.toggle('today',!!p.days[day])
   row.classList.toggle('pulse',mode==='all'&&!!p.days[day]&&day%2===1)
   row.querySelector('.name').setAttribute('aria-pressed',String(active))
 }
 for(const prev of document.querySelectorAll('.track .today'))prev.classList.remove('today')
 for(const cell of el('rows').querySelectorAll('.track i[data-day="'+day+'"]'))cell.classList.add('today')
 for(const [i,bar] of [...el('bars').children].entries()){
  const d=i+viewStart
  bar.className=d<firstDay||d>lastDay?'outside':d===day?'now':d<day?'past':''
 }
 el('prev').disabled=day<=firstDay;el('next').disabled=day>=lastDay
 el('speed').textContent=speed+'×'
 const active=Object.keys(groupBy(rows,v=>v.actor)).length
 html('note',`<b>${active} active</b> · ${rows.length} ${rows.length===1?'visit':'visits'} on ${date(day)} · All times UTC`)
}
function rowButton(v,named=false,withDate=false){
 const p=crew.get(v.actor)
 const extras=failed(v)?'risk':v.role==='editor'?'edit':''
 return `<button data-visit="${x(v.visitId)}" class="event ${extras} ${selected===v?'picked':''}">
  ${named?nod(p):`<span class="device ${mark(v)}">${icon(mark(v))}</span>`}
  <div><div class="mini">${named?x(p.name)+' · '+(withDate?time(v):clock(v)):time(v)+' · '+x(v.clientDevice||device(v).label)} · ${x(src(v))}${v.manual?' · Manual control':''}</div>
  <strong>${x(phrase(v))}</strong>${phrase(v)!==title(v)?`<small>${x(title(v))}</small>`:''}${sessionBadge(v)}</div>
  <span>${proofIcons(v)}${icon('forward')}</span>
 </button>`
}
function profile(p){
 const items=devices(p).map(info=>info.label).join(' + ')
 const meta=[p.persona,p.role==='editor'?'':items].filter(Boolean).map(x).join(' · ')
 return `<div class="profile" style="--accent:${p.color}">
   <button class="identity" data-bio="${x(p.id)}" aria-label="About ${x(p.name)}">${nod(p,true)}</button><div><button class="idname" data-bio="${x(p.id)}"><h2>${x(p.name)}</h2>${icon('forward')}</button><div class="persona">${meta}</div><p>${x(p.goal)}</p></div>
 </div>`
}
function storyPanel(){
 const idx=stories.indexOf(story)
 return `<div class="storycap"><button id="pickStory">${icon('scene')}Story ${idx+1} / ${stories.length} ${icon('down')}</button><div><button id="beforeStory" aria-label="Previous story">${icon('back')}</button><button id="afterStory" aria-label="Next story">${icon('forward')}</button></div></div>
 <div class="narrative"><h2>${x(story.title)}</h2><p>${x(story.sub)}</p></div>
 <div class="beats">${story.steps.map(([id,label,caption],idx)=>{
   const v=events.get(id),active=v===selected
   const stop=v.screenStop??v.after
   return `<button class="beat ${active?'on':''}" data-beat="${idx}" aria-pressed="${active}">
     <span class="device ${mark(v)}">${icon(mark(v))}</span>
     <span class="copy"><small>${date(v.day)} · ${x(device(v).label)}${v.source==='server'?' · Server':''}</small>
     <strong>${x(label)}</strong>${active?`<span class="say">${x(caption)}</span>`:''}</span>
     <span class="duration">${v.format==='live'?'Live':v.action==='play'&&Number.isFinite(stop)?shortTime(stop):icon('forward')}</span>
   </button>`
 }).join('')}</div>
 ${momentCard(selected)}
 <button id="playStory" class="primary">${icon(mode==='story'?'pause':'play')}${mode==='story'?'Pause story':'Play this story'}</button>`
}
function momentCard(v){
 const picture=files(v,'image/')[0]
 const clip=files(v,'video/')[0]
 let description=v.programme||items.get(v.item)?.title||phrase(v)
 const result=missedStart(v)?'First '+shortTime(v.first)+' · Expected '+shortTime(v.from):failed(v)||!v.completed?phrase(v):Number.isFinite(v.resumed)?'Resumed at '+shortTime(v.resumed)+' · Played to '+shortTime(v.screenStop):v.pending?v.pending+' uploads queued · '+shortTime(v.after)+' online':v.action==='play'&&v.format!=='live'?'Saved at '+shortTime(v.after):src(v)
 return `<button class="moment" data-visit="${x(v.visitId)}">
  ${picture?`<img alt="" src="${safeMedia(picture.file)}">`:`<span class="round">${icon(mark(v))}</span>`}
  <span class="copy"><small>${clip?'Watch clip':picture?'View screen':'See action'} · #${x(v.visitId)}</small>
  <strong>${x(description)}</strong><span>${x(result)}</span></span>${icon(clip?'play':'expand')}</button>`
}
function drawSide(){
 el('feature').hidden=true
 if(!people.length){
  html('aside','<div class="daycap"><h2>No matching visits</h2><p>Change a filter or widen the date range.</p><button data-reset="all" class="primary">Clear all filters</button></div>')
  return
 }
 const dayVisits=byDay[day]||[]
 el('aside').dataset.view=panel
 let content=''
 if(panel==='story')content=profile(current)+`<div class="pane">${storyPanel()}</div>`
 else if(panel==='day'){
  const who=new Set(dayVisits.map(v=>v.actor)).size
  content=`<div class="daycap"><div class="eyebrow">Day ${day} · ${who} ${who===1?'person':'people'}</div><h2>${date(day,{weekday:'long',month:'long',day:'numeric'})}</h2><p>${dayVisits.length} ${dayVisits.length===1?'visit':'visits'} · ${dayVisits.filter(v=>v.source==='device').length} in apps</p></div>
  <div class="feed">${daySpotlight(dayVisits)}${dayVisits.map(v=>rowButton(v,true)).join('')||'<p>Nothing recorded today.</p>'}</div>`
 }else{
   const p=current,today=p.days[day]||[]
   const other=p.visits.filter(v=>v.day!==day)
   const recorded=data.run.id&&!isPreview?p.visits.filter(v=>v.attempted):p.visits
   const activeDays=new Set(recorded.map(v=>v.day)).size
   const count=recorded.filter(v=>v.day<=day).length
   const before=other.filter(v=>v.day<day).reverse(),after=other.filter(v=>v.day>day)
   const block=(title,rows)=>rows.length?`<div class="bucket">${title}</div>${rows.map(v=>rowButton(v)).join('')}`:''
   content=profile(p)+`<div class="traits">${peopleLabel(p).map(t=>`<span>${x(t)}</span>`).join('')}</div><div class="stats"><span><b>${count}</b> so far</span><span><b>${p.visits.length}</b> total</span><span><b>${activeDays}</b> ${activeDays===1?'day':'days'} ${isPreview?'planned':'active'}</span></div>
   <div class="feed">${block('Today · '+date(day),today)}
   ${!today.length?`<div class="rest">No visit on ${date(day)}</div>`:''}
   ${block('Coming up',after.slice(0,2))}${block('Earlier',before)}${block('Later in the season',after.slice(2))}</div>`
 }
 html('aside',`<div class="mobileTools"><button id="toCalendar">${icon('up')} Calendar</button><span class="spacer"></span><button data-step="-1" aria-label="Previous day" ${day===firstDay?'disabled':''}>${icon('back')}</button><b>${date(day)}</b><button data-step="1" aria-label="Next day" ${day===lastDay?'disabled':''}>${icon('forward')}</button><button id="asidePlay" aria-label="${mode==='all'?'Pause':'Play'}">${icon(mode==='all'?'pause':'play')}</button></div><nav><button data-panel="story" ${!stories.length?'hidden':''}>Stories</button><button data-panel="person">Person</button><button data-panel="day">${date(day)} <em>${dayVisits.length}</em></button></nav>${content}`)
 const highlight=story||stories[0]
 if(highlight){
  el('feature').hidden=false
  html('feature',nod(crew.get(events.get(highlight.steps[0][0]).actor))+'<span><small>Play a story</small><strong>'+x(highlight.title)+'</strong></span><span class="go">'+icon('play')+'</span>')
 }
 const beatList=el('aside').querySelector('.beats')
 if(beatList?.scrollHeight>beatList?.clientHeight){
  const b=beatList.querySelector('.on')
  beatList.scrollTop=b.offsetTop-(beatList.clientHeight-b.offsetHeight)/2
 }
 el('aside').querySelector('[data-panel="'+panel+'"]').setAttribute('aria-pressed','true')
}
function render(){
 el('hint').hidden=true
 drawTime()
 drawSide()
 const rows=el('rows'),line=rows.querySelector('.line.active')
 if(line&&(line.offsetTop<rows.scrollTop||line.offsetTop+line.offsetHeight>rows.scrollTop+rows.clientHeight))
  rows.scrollTop=line.offsetTop-(rows.clientHeight-line.offsetHeight)/2
 focusActivity?.()
}
function stop(){
 clearTimeout(timer);mode='rest'
}
function jump(d,follow=false){
 if(data.run.id&&sheet.open)hideSheet()
 day=Math.max(firstDay,Math.min(lastDay,d))
 if(panel==='story')panel=follow?'person':'day'
 selected=current?.days[day]?.[0]||(panel==='day'?byDay[day]?.[0]:null)
 render()
}
function beat(i){
 selected=events.get(story.steps[i][0])
 current=crew.get(selected.actor);day=selected.day;panel='story';render()
}
function showStory(i){
 stop();story=stories[(i+stories.length)%stories.length]
 beat(0)
}
function playDay(){
 if(mode!=='rest'){stop();render();return}
 if(!visits.length)return
 if(panel==='story')panel='day'
 if(day===lastDay||panel==='person'&&day>=current.visits.at(-1).day){
  day=panel==='person'?current.visits[0].day:firstDay
  selected=panel==='person'?current.visits[0]:byDay[day]?.[0]
 }
 mode='all';render()
 function advance(){
   if(day>=lastDay){stop();render();return}
   const next=panel==='person'?current.visits.find(v=>v.day>day)?.day:day+1
   if(!next){stop();render();return}
   jump(next)
   timer=setTimeout(advance,1800/speed)
 }
 timer=setTimeout(advance,1200/speed)
}
function pickPerson(p,d){
 if(data.run.id&&sheet.open)hideSheet()
 stop();current=p;panel='person'
 day=d??(p.days[day]?day:p.visits[0].day)
 selected=p.days[day]?.[0]||null
 render()
 revealSide()
}
function drawSelection(initial,matching){
 byDay=groupBy(visits,v=>v.day)
 mediaVisits=visits.filter(attached)
 const patterns=groupBy(visits,v=>v.actor)
 people=roster.filter(p=>patterns[p.id])
 for(const p of roster){
  p.visits=patterns[p.id]||[]
  p.days=groupBy(p.visits,v=>v.day)
  p.visibleDevices=filtered?[...new Set(p.visits.map(v=>v.device))]:null
 }
 stories=filtered?allStories.filter(s=>s.steps.every(([id])=>visits.includes(events.get(id)))):allStories
 if(!stories.includes(story)){story=null;if(panel==='story')panel='person'}
 if(!selected&&!initial&&people.includes(current)&&day>=firstDay&&day<=lastDay){
  selected=current.days[day]?.[0]
 }else{
  if(!visits.includes(selected))selected=follow&&initial&&visits.findLast(v=>v.attempted)||visits[0]
  current=selected&&crew.get(selected.actor)
  day=selected?.day??firstDay
 }
 document.body.classList.toggle('smallCast',people.length<=5)
 el('rows').style.setProperty('--count',Math.max(1,people.length))
 drawReportHeader()
 drawBoard(matching)
 showRecordings()
 if(data.run.id)showActivity()
 render()
}
function drawReportHeader(){
 html('intro',`<i ${data.run.running?'':'hidden'}></i> ${x(L.label)} <span>·</span> ${filtered?'Filtered · ':''}${date(firstDay)} – ${date(lastDay,{month:'short',day:'numeric',year:'numeric'})}`)
 const counts=Object.entries(groupBy(people,p=>p.role))
  .map(([role,list])=>`<span><b>${list.length}</b> ${x(list.length===1?role:L.groups[role]||role)}</span>`).join('')
 const total=filtered?`<b>${fmt(visits.length)} of ${fmt(timeline.length)}</b> visits`:
  data.run.id&&data.run.id!=='preview'?`<b>${fmt(summary.attempted)}/${fmt(visits.length)}</b> attempts`:`<b>${fmt(visits.length)}</b> visits`
 const seed=data.run.seed!=null?`<span>Seed <b>${x(data.run.seed)}</b></span>`:''
 const elapsed=!filtered&&data.run.elapsed!=null?`<span><b>${elapsedLabel(data.run.elapsed)}</b> elapsed</span>`:''
 const routes=data.run.id==='preview'?Object.entries(groupBy(visits,v=>v.source)).map(([key,list])=>
  `<span><b>${fmt(list.length)}</b> ${key==='server'?'API':key==='device'?'app':x(key)}</span>`).join(''):''
 html('headline',counts+`<span>${total}</span>`+routes+seed+elapsed)
 html('stories',icon('scene')+(stories.length?'Highlights':'Evidence'))
 el('stories').hidden=isPreview||!stories.length&&!mediaVisits.length&&!visits.some(v=>hasFacts(v)||mediaRequests(v).length)
 html('numbers',icon('stats')+(isPreview?'Capture plan':filtered?'Selection':'Run details'))
}
function init(){
 document.title=L.caption+' · Scenario Lab'
 el('title').textContent=L.caption;el('project').textContent=L.title
 html('prev',icon('prev'));html('next',icon('next'));html('restart',icon('restart'))
 if(data.run.id){
  el('hint').hidden=true
  if(sheet.parentElement!==el('aside').parentElement)el('aside').after(sheet)
  document.body.classList.add('activity')
 }
 setupFilters()
 el('play').onclick=playDay
 el('prev').onclick=()=>{stop();jump(day-1)}
 el('next').onclick=()=>{stop();jump(day+1)}
 el('restart').onclick=()=>{stop();jump(firstDay)}
 el('speed').onclick=()=>{speed=({1:2,2:4,4:8,8:1})[speed];drawTime()}
 bindControls()
 document.addEventListener('click',e=>{
  const b=e.target.closest('button')||e.target
  if(!b.dataset||routeClick(b,e))return
  if(b.dataset.panel){
   stop();panel=b.dataset.panel
   if(panel==='story'){story??=stories[0];beat(Math.max(0,inStory(selected??{})))}
   else render()
  }else if(b.dataset.beat){stop();beat(+b.dataset.beat)}
  else if(b.id==='beforeStory')showStory(stories.indexOf(story)-1)
  else if(b.id==='afterStory')showStory(stories.indexOf(story)+1)
  else if(b.id==='playStory')playStory()
  else if(b.dataset.person)pickPerson(crew.get(b.dataset.person))
  else if(b.dataset.day){
   const p=b.closest('.line')
   const row=p&&data.run.id&&crew.get(p.dataset.actor)?.days[+b.dataset.day]
   const visit=row&&(row.find(lostSession)||row.find(signIn)||row.find(failed)||row[0])
   if(visit)showVisit(visit)
   else if(p)pickPerson(crew.get(p.dataset.actor),+b.dataset.day)
   else{stop();jump(+b.dataset.day)}
  }
 },{signal})
}
