'use strict'
const data=JSON.parse(document.getElementById('recording').textContent)
const {people,visits,labels:L,summary,media}=data
const el=id=>document.getElementById(id)
const html=(id,value)=>el(id).innerHTML=value
const x=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt=n=>n.toLocaleString('en-US')
const dayMs=86400000
const utc=s=>new Date(s).toISOString()
const midnight=s=>Math.floor(Date.parse(s)/dayMs)*dayMs
const start=Math.min(...visits.map(v=>midnight(v.at)))
const date=(d,opts={month:'short',day:'numeric'})=>new Date(start+(d-1)*dayMs).toLocaleDateString('en-US',{timeZone:'UTC',...opts})
const range=(lo,hi)=>Array.from({length:hi-lo+1},(_,i)=>i+lo)
const colors=['#c2b9ff','#f1a986','#76d7bf','#ffc66c','#9bc7fa','#f5b4ce','#d3e485','#baccef','#91dfc8']
const groupBy=(list,key)=>list.reduce((all,item)=>{(all[key(item)]??=[]).push(item);return all},Object.create(null))
const mapBy=(list,key)=>new Map(list.map(v=>[v[key],v]))
const crew=mapBy(people,'id')
const items=mapBy(data.catalogue||[],'id')
const events=mapBy(visits,'visitId')
const patterns=groupBy(visits,v=>v.actor)
const attached=v=>v.evidence?.some(a=>media[a.file])
const failed=v=>v.status==='failed'
const missedStart=v=>failed(v)&&v.action==='play'&&Number.isFinite(v.from)&&Number.isFinite(v.first)&&
 v.checks.some(check=>check.kind==='comparison'&&check.name===(L.openingCheck??'opening')&&check.passed===false&&
  !check.missing&&check.expected===v.from&&check.actual===v.first)
const failureLabel=v=>missedStart(v)?'Missed start':'Failed action'
function device(v){
 const info=L.devices?.[v.device]
 const guess=/^(?:web|browser|desktop)$/i.test(v.device)?'web':'other'
 const glyph=info?.icon==='browser'?'web':info?.icon
 return {icon:['tv','phone','web','admin','other'].includes(glyph)?glyph:guess,label:info?.label||(guess==='web'?'Web':v.device)}
}
const devices=p=>p.devices.map(id=>device({device:id}))
const sourceLabel=p=>L.terms?.route?.[p.route]||p.route||(p.role==='editor'?'Server only':'')
const peopleLabel=p=>[sourceLabel(p),L.terms?.cadence?.[p.cadence]||p.cadence,...p.interests||[]].filter(Boolean)
const rowsFor=(p,d)=>p.days[d]||[]
const files=(v,key='')=>v.evidence?.filter(a=>media[a.file]?.startsWith('data:'+key))||[]
const mediaVisits=visits.filter(attached)
const lateEvents=(data.log||[]).filter(v=>v.late)
const playback=groupBy(data.log||[],v=>v.visitId)
const receipts=groupBy(data.responses||[],v=>v.visitId)
const mark=v=>v.role==='editor'?'admin':device(v).icon
const title=v=>v.programme||items.get(v.item)?.title||(failed(v)||!v.attempted?v.action:L.actions?.[v.action]||v.action)
const src=v=>v.source==='server'?'Server only':v.source==='device'?'App + server':v.source==='fixture'?'Fixture':'Unobserved'
const shortTime=seconds=>Number.isFinite(seconds)?Math.floor(Math.round(seconds)/60)+':'+String(Math.round(seconds)%60).padStart(2,'0'):'—'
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
const days=Math.max(...visits.map(v=>v.day))
const byDay=groupBy(visits,v=>v.day)
const months=[]
for(const d of range(1,days)){
 const name=date(d,{month:'short'})
 if(months.at(-1)?.name!==name)months.push({name,start:d,count:0})
 months.at(-1).count++
}
for(const [index,p] of people.entries()){
 p.index=index;p.color=colors[index%colors.length]
 p.visits=patterns[p.id]||[]
 p.days=groupBy(p.visits,v=>v.day)
}
const stories=(L.stories||[]).filter(s=>s.steps.length&&s.steps.every(([id])=>events.has(id)))
let selected=events.get(L.first)||visits[0], day=selected.day, current=crew.get(selected.actor)
let story=stories.find(s=>s.steps.some(([id])=>id===selected.visitId))
let speed=1, timer=0, mode='rest', filter='all', panel=story?'story':'person'
const legends={phone:'Phone',tv:'TV',web:'Web',other:'Other',mix:'Multi',admin:'Editor',fault:visits.some(v=>failed(v)&&!missedStart(v))?'Failed':'Missed start'}
const marksSeen=new Set(visits.map(mark))
const mediaWidth=matchMedia('(max-width: 900px)')
function classify(rows){
 if(rows.some(failed))return 'fault'
 if(rows.some(v=>v.role==='editor'))return 'admin'
 return new Set(rows.map(v=>v.device)).size>1?'mix':mark(rows[0])
}
function phrase(v) {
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
const proofIcons=v=>failed(v)?icon('warn'):attached(v)?icon(v.evidence.some(e=>e.end)?'scene':'photo'):''
function drawBoard(){
 const peak=Math.max(...Object.values(byDay).map(a=>a.length))
 document.documentElement.style.setProperty('--days',days)
 el('scrubber').max=days
 html('months',months.map(m=>`<button data-day="${m.start}" style="width:${100*m.count/days}%">${m.name}</button>`).join(''))
 html('bars',range(1,days).map(d=>`<i style="height:${Math.max(9,(byDay[d]?.length||0)/peak*100)}%"></i>`).join(''))
 html('rows',people.map(p=>{
  const activity=range(1,days).map(d=>{
   const rows=p.days[d]
   const kind=rows?classify(rows):''
   const n=rows?.length||0
   return `<i class="${kind} ${n>1?'many':''} ${rows?.some(attached)?'proof':''}" data-day="${d}"></i>`
  }).join('')
  return `<div class="line ${p.role==='editor'?'editor':''}" data-actor="${x(p.id)}">
    <button class="name" data-person="${x(p.id)}" title="Follow ${x(p.name)}">${nod(p)}<b>${x(p.name)}</b><span class="devices">${devices(p).map(d=>icon(d.icon)).join('')}</span></button>
    <div class="track">${activity}</div></div>`
 }).join('')+'<div class="needle"></div>')
 for(const m of months.slice(1)){
  el('rows').insertAdjacentHTML('beforeend',`<div class="division" style="--at:${(m.start-1)/days}"></div>`)
 }
 html('cast',icon('visits')+'<span>Everyone</span>'+icon('down'))
 html('legend',Object.entries(legends).filter(([key])=>marksSeen.has(key)||key==='mix'&&el('rows').querySelector('.mix')||key==='fault'&&visits.some(failed)).map(([key,label])=>`<button data-filter="${key}" aria-pressed="false" title="${key==='mix'?'Multiple devices on one day':'Highlight '+label}"><i class="${key}"></i>${label}</button>`).join('')+'<span class="tip">Select a person or day</span>')
}
function drawTime(){
 const rows=byDay[day]||[]
 document.documentElement.classList.toggle('running',mode==='all')
 el('scrubber').value=day
 el('scrubber').setAttribute('aria-valuetext',date(day))
 document.documentElement.style.setProperty('--pos',(day-.5)/days)
 html('play',icon(mode!=='rest'?'pause':'play')+`<span>${mode!=='rest'?'Pause':'Play'}</span>`)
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
 for(const cell of el('rows').querySelectorAll('.track i:nth-child('+day+')'))cell.classList.add('today')
 for(const [i,bar] of [...el('bars').children].entries())bar.className=i+1===day?'now':i+1<day?'past':''
 el('prev').disabled=day<=1;el('next').disabled=day===days
 el('speed').textContent=speed+'×'
 const active=Object.keys(groupBy(rows,v=>v.actor)).length
 html('note',`<b>${active} active</b> · ${rows.length} actions on ${date(day)} · All times UTC`)
}
function rowButton(v,named=false,withDate=false){
 const p=crew.get(v.actor)
 const extras=failed(v)?'risk':v.role==='editor'?'edit':''
 return `<button data-visit="${x(v.visitId)}" class="event ${extras} ${selected===v?'picked':''}">
  ${named?nod(p):`<span class="device ${mark(v)}">${icon(mark(v))}</span>`}
  <div><div class="mini">${named?x(p.name)+' · '+(withDate?time(v):clock(v)):time(v)+' · '+x(device(v).label)} · ${x(src(v))}</div>
  <strong>${x(phrase(v))}</strong>${phrase(v)!==title(v)?`<small>${x(title(v))}</small>`:''}</div>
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
 const picture=v.evidence?.find(a=>media[a.file]?.startsWith('data:image/'))
 const clip=v.evidence?.find(a=>media[a.file]?.startsWith('data:video/'))
 let description=v.programme||items.get(v.item)?.title||phrase(v)
 const result=missedStart(v)?'First '+shortTime(v.first)+' · Expected '+shortTime(v.from):failed(v)||!v.completed?phrase(v):Number.isFinite(v.resumed)?'Resumed at '+shortTime(v.resumed)+' · Played to '+shortTime(v.screenStop):v.pending?v.pending+' uploads queued · '+shortTime(v.after)+' online':v.action==='play'&&v.format!=='live'?'Saved at '+shortTime(v.after):src(v)
 return `<button class="moment" data-visit="${x(v.visitId)}">
  ${picture?`<img alt="" src="${media[picture.file]}">`:`<span class="round">${icon(mark(v))}</span>`}
  <span class="copy"><small>${clip?'Watch clip':picture?'View screen':'See action'} · #${x(v.visitId)}</small>
  <strong>${x(description)}</strong><span>${x(result)}</span></span>${icon(clip?'play':'expand')}</button>`
}
function drawSide(){
 const dayVisits=byDay[day]||[]
 el('aside').dataset.view=panel
 let content=''
 if(panel==='story')content=profile(current)+`<div class="pane">${storyPanel()}</div>`
 else if(panel==='day'){
  const who=new Set(dayVisits.map(v=>v.actor)).size
  content=`<div class="daycap"><div class="eyebrow">Day ${day} · ${who} people</div><h2>${date(day,{weekday:'long',month:'long',day:'numeric'})}</h2><p>${dayVisits.length} actions · ${dayVisits.filter(v=>v.source==='device').length} in apps</p></div>
  <div class="feed">${daySpotlight(dayVisits)}${dayVisits.map(v=>rowButton(v,true)).join('')||'<p>Nothing recorded today.</p>'}</div>`
 }else{
   const p=current,today=p.days[day]||[]
   const other=p.visits.filter(v=>v.day!==day)
   const count=p.visits.filter(v=>v.day<=day).length
   const before=other.filter(v=>v.day<day).reverse(),after=other.filter(v=>v.day>day)
   const block=(title,rows)=>rows.length?`<div class="bucket">${title}</div>${rows.map(v=>rowButton(v)).join('')}`:''
   content=profile(p)+`<div class="traits">${peopleLabel(p).map(t=>`<span>${x(t)}</span>`).join('')}</div><div class="stats"><span><b>${count}</b> so far</span><span><b>${p.visits.length}</b> total</span><span><b>${Object.keys(p.days).length}</b> days active</span></div>
   <div class="feed">${block('Today · '+date(day),today)}
   ${!today.length?`<div class="rest">No visit on ${date(day)}</div>`:''}
   ${block('Coming up',after.slice(0,2))}${block('Earlier',before)}${block('Later in the season',after.slice(2))}</div>`
 }
 html('aside',`<div class="mobileTools"><button id="toCalendar">${icon('up')} Calendar</button><span class="spacer"></span><button data-step="-1" aria-label="Previous day" ${day===1?'disabled':''}>${icon('back')}</button><b>${date(day)}</b><button data-step="1" aria-label="Next day" ${day===days?'disabled':''}>${icon('forward')}</button><button id="asidePlay" aria-label="${mode==='all'?'Pause':'Play'}">${icon(mode==='all'?'pause':'play')}</button></div><nav><button data-panel="story" ${!stories.length?'hidden':''}>Stories</button><button data-panel="person">Following</button><button data-panel="day">Today <em>${dayVisits.length}</em></button></nav>${content}`)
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
}
function stop(){
 clearTimeout(timer);mode='rest'
}
function jump(d,follow=false){
 day=Math.max(1,Math.min(days,d))
 if(panel==='story')panel=follow?'person':'day'
 selected=current.days[day]?.[0]||(panel==='day'?byDay[day]?.[0]:null)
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
 if(day===days||panel==='person'&&day>=current.visits.at(-1).day)day=panel==='person'?current.visits[0].day:1
 if(panel==='story')panel='day'
 mode='all';render()
 function advance(){
   if(day>=days){stop();render();return}
   const next=panel==='person'?current.visits.find(v=>v.day>day)?.day:day+1
   if(!next){stop();render();return}
   jump(next)
   timer=setTimeout(advance,1800/speed)
 }
 timer=setTimeout(advance,1200/speed)
}
function pickPerson(p,d){
 stop();current=p;panel='person'
 if(d)day=d
 selected=p.days[day]?.[0]||null
 render()
 revealSide()
}
function init(){
 document.title=L.caption+' · Scenario Lab'
 el('title').textContent=L.caption;el('project').textContent=L.title
 html('intro',`<i></i> ${x(L.label)} <span>·</span> ${date(1,{month:'short'})} – ${date(days,{month:'short',year:'numeric'})}`)
 const counts=Object.entries(groupBy(people,p=>p.role))
 html('headline',counts.map(([role,list])=>`<span><b>${list.length}</b> ${x(L.groups[role]||role)}</span>`).join('')+`<span><b>${fmt(visits.length)}</b> actions</span>`)
 html('prev',icon('prev'));html('next',icon('next'));html('restart',icon('restart'))
 html('stories',icon('scene')+'Highlights')
 el('stories').hidden=!stories.length&&!mediaVisits.length
 html('numbers',icon('stats')+'Run details')
 drawBoard();render()
 el('scrubber').oninput=e=>{stop();jump(+e.target.value)}
 el('play').onclick=playDay
 el('prev').onclick=()=>{stop();jump(day-1)}
 el('next').onclick=()=>{stop();jump(day+1)}
 el('restart').onclick=()=>{stop();jump(1)}
 el('speed').onclick=()=>{speed=({1:2,2:4,4:8,8:1})[speed];drawTime()}
 bindControls()
 document.onclick=e=>{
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
   if(p)pickPerson(crew.get(p.dataset.actor),+b.dataset.day)
   else{stop();jump(+b.dataset.day)}
  }
 }
}
