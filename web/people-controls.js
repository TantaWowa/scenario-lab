function underPointer(e){
 if(e.pointerType==='touch'||(sheet.open&&!data.run.id))return
 const cell=e.target.closest('.track i[data-day]')
 const name=e.target.closest('button.name')
 const hint=el('hint')
 if(!cell&&!name){hint.hidden=true;return}
 const p=crew.get((cell||name).closest('.line').dataset.actor)
 const d=+(cell?.dataset.day||0)
 const rows=rowsFor(p,d)
 const item=v=>`<div class="peek">${icon(mark(v))}<div><b>${clock(v)} · ${x(device(v).label)} · ${x(src(v))}</b>${x(phrase(v))}${title(v)!==phrase(v)?' · '+x(title(v)):''}${sessionBadge(v)}</div></div>`
 const content=d?rows.slice(0,4).map(item).join('')+(rows.length>4?'+'+(rows.length-4)+' more':'')||'<span>No visit</span>':`<span>${x(p.persona)} · ${x(sourceLabel(p))}</span><span>${x(p.goal)}</span><b>${x(devices(p).map(d=>d.label).join(' + '))} · ${Object.keys(p.days).length} days</b>`
 if(hint.hidden||hint.dataset.key!==p.id+'-'+d){
  hint.dataset.key=p.id+'-'+d
  hint.innerHTML=`<strong>${x(p.name)} ${d?' · '+date(d):''}</strong>${content}`
 }
 hint.hidden=false
 const left=e.clientX+hint.offsetWidth+27>innerWidth?e.clientX-hint.offsetWidth-16:e.clientX+16
 hint.style.left=Math.max(8,left)+'px'
 hint.style.top=Math.max(8,Math.min(e.clientY+15,innerHeight-hint.offsetHeight-12))+'px'
}
function previousLayer(){
 if(!sheet.open)return undefined
 if(sheet.dataset.kind==='highlights')return ()=>openHighlights('media')
 if(sheet.dataset.kind==='numbers')return numbers
 if(sheet.dataset.kind==='scene'){
  const i=sceneIndex,s=story,back=returnTo
  return ()=>{story=s;returnTo=back;playStory(i,false)}
 }
 if(sheet.dataset.kind==='bio'){
  const p=current
  return ()=>bio(p)
 }
 return returnTo
}
function routeClick(b,e){
 const {id,dataset:a}=b
 if(b===sheet&&e.target===sheet)hideSheet()
 else if(id==='close')hideSheet()
 else if(id==='back'&&returnTo)returnTo()
 else if(a.copy)copyLink(b)
 else if(id==='stories'||id==='pickStory'||a.high)openHighlights(a.high)
 else if(id==='numbers')numbers()
 else if(id==='feature'){story??=stories[0];playStory()}
 else if(id==='toCalendar')el('title').scrollIntoView({block:'start'})
 else if(id==='asidePlay')playDay()
 else if(a.step){stop();jump(day+Number(a.step))}
 else if(a.reset)resetFilters()
 else if(a.explore){
  const field=el('filters').querySelector('select[name="'+a.explore+'"]')
  field.value=field.value===a.choice?'':a.choice
  field.dispatchEvent(new Event('change',{bubbles:true}))
  if(field.value==='facts'&&selected)showVisit(selected)
 }
 else if(a.bio)bio(crew.get(a.bio))
 else if(a.story!=null){story=stories[+a.story];playStory(0,true,true)}
 else if(a.scene!=null)playStory(+a.scene,sceneActive)
 else if(a.visit)showVisit(events.get(a.visit),a.asset,previousLayer())
 else if(id==='scenePlay')runScene(!sceneActive)
 else if(id==='sceneNext')nextScene(1)
 else if(id==='scenePrev')nextScene(-1)
 else if(id==='followScene'||a.focus){
   const p=crew.get(a.focus)||current
   hideSheet();pickPerson(p)
 }else if(id==='toggleStill')showVisit(events.get(sheet.dataset.visit)||selected,a.asset,returnTo)
 else if(id==='expandAsset'){
  const active=sheet.classList.toggle('expanded')
  if(active&&sceneActive)runScene(false)
  b.setAttribute('aria-label',active?'Return to action':'Enlarge capture')
  b.innerHTML=icon(active?'close':'expand')
 }else return false
 return true
}
function keyboard(e){
 if(e.altKey||e.metaKey||e.ctrlKey||e.target.matches('video,input,select,textarea,summary'))return
 const scene=sheet.open&&sheet.dataset.kind==='scene'
 if(e.key==='Escape'&&sheet.classList.contains('expanded')){
  e.preventDefault()
  el('expandAsset').click()
  return
 }
 if(data.run.id&&sheet.open&&e.key==='Escape'){hideSheet();return}
 if(sheet.open&&!scene&&!data.run.id)return
 if((e.key===' '||e.key==='k')&&(!e.target.closest('button')||e.target.closest('#scenePlay,#play'))){
  e.preventDefault()
  scene?runScene(!sceneActive):playDay()
 }
 const delta=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0
 if(!delta)return
 e.preventDefault()
 if(scene)nextScene(delta)
 else{stop();jump(day+delta)}
}
function followLink(){
 const hash=location.hash.slice(1)
 if(/^story-\d+$/.test(hash)&&allStories[+hash.slice(6)-1]){
  const match=allStories[+hash.slice(6)-1]
  if(!stories.includes(match))resetFilters()
  story=match;playStory(0)
 }else if(hash.startsWith('visit-')){
  const match=timeline.find(v=>slugOf(v)===hash)
  if(match&&!visits.includes(match))resetFilters()
  if(match)showVisit(match)
 }else if(/^day-\d+$/.test(hash)){
  stop();panel='day';jump(+hash.slice(4))
 }
}
function bindControls(){
 sheet.addEventListener('cancel',e=>{e.preventDefault();hideSheet()},{signal})
 el('rows').addEventListener('pointermove',underPointer,{signal})
 el('rows').addEventListener('pointerleave',()=>{el('hint').hidden=true},{signal})
 document.addEventListener('scroll',()=>{el('hint').hidden=true},{passive:true,signal})
 document.addEventListener('keydown',keyboard,{signal})
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)return
  if(sceneActive)runScene(false)
  if(mode==='all'){stop();drawTime()}
  el('footage')?.pause()
 },{signal})
 window.addEventListener('hashchange',followLink,{signal})
 followLink()
}

function showRecordings(){
 const box=el('movies')
 box.replaceChildren()
 const movies=new Map()
 for(const visit of mediaVisits)for(const asset of files(visit,'video/')){
  if(!asset.marks)continue
  if(!movies.has(asset.file))movies.set(asset.file,[])
  for(const mark of asset.marks)movies.get(asset.file).push({...mark,visit})
 }
 for(const [file,entries] of movies){
  if(!entries.length)continue
  const {visit}=entries[0]
  const details=document.createElement('details')
  details.open=movies.size===1
  const offset=t=>shortTime(Math.floor(t))+'.'+String(Math.floor(t*10)%10)
  details.innerHTML=`<summary>Device recording · ${x(device(visit).label)} · ${entries.length} moments</summary>
   <div class="movie"><video controls playsinline preload="metadata" src="${safeMedia(file)}"></video>
    <section><div class="movieHeader"><strong>Table of contents</strong><a href="${safeMedia(file)}" download>Download MP4</a></div>
     <div class="chapters">${entries.map(({visit,time,at,action},i)=>{
       const instant=utc(at)
       return `<button data-chapter="${i}"><time>${offset(time)}</time><span>${x(crew.get(visit.actor).name)} · ${x(L.actions[action]||action)}
        <small>${instant.slice(0,10)} · ${instant.slice(11,19)} UTC · ${x(device(visit).label)} · #${x(visit.visitId)}</small></span></button>`
      }).join('')}</div></section></div>`
  const video=details.querySelector('video')
  const list=details.querySelector('.chapters')
  let activeChapter
  list.onclick=event=>{
   const button=event.target.closest('[data-chapter]')
   if(!button)return
   stop()
   const entry=entries[button.dataset.chapter]
   if(sheet.open)hideSheet()
   selected=entry.visit;day=selected.day;current=crew.get(selected.actor);panel='person';render()
   video.currentTime=entry.time
   video.play().catch(()=>{})
  }
  video.ontimeupdate=()=>{
    const i=entries.findLastIndex(m=>m.time<=video.currentTime)
    const button=list.children[i]
    if(!button||button===activeChapter)return
    activeChapter?.removeAttribute('aria-current')
    button.setAttribute('aria-current','true')
    activeChapter=button
    if(!list.matches(':hover')&&!video.paused)list.scrollTop=button.offsetTop-list.clientHeight/3
  }
  details.ontoggle=()=>{if(!details.open)video.pause()}
  box.append(details)
 }
}

const filterButton=(field,key,text)=>`<button aria-pressed="${el('filterFields').elements[field].value===key}" data-explore="${field}" data-choice="${x(key)}">${x(text)}</button>`
let resetFilters,focusActivity
function filterMenu(name,label,choices,previous){
 const form=el('filterFields')
 const checked=new Set(previous.getAll(name))
 const menu=document.createElement('details')
 menu.setAttribute('name','report-select')
 menu.className=name+'Filter'
 menu.innerHTML=`<summary><span></span>${icon('down')}</summary>
  <div class="menu"><button type="button">All ${label}</button>
  ${choices.length>6?`<input type="search" placeholder="Search ${label}" aria-label="Search ${label}">`:''}
  <div>${choices.map(([value,text,p])=>`<label><input name="${name}" type="checkbox" value="${x(value)}" ${checked.has(value)?'checked':''}>
    ${p?nod(p):''}<span>${x(text)}${p?`<small>${x(p.persona)}</small>`:''}</span></label>`).join('')}</div></div>`
 form.append(menu)
 const search=menu.querySelector('input[type=search]')
 if(search)search.oninput=()=>{
  const term=search.value.toLowerCase().trim()
  for(const option of menu.querySelectorAll('label')){
   const p=crew.get(option.querySelector('input').value)
   const meta=p?[p.goal,...peopleLabel(p),...p.devices].join(' '):''
   option.hidden=!(option.textContent+' '+meta).toLowerCase().includes(term)
  }
 }
 menu.querySelector('button').onclick=()=>{
  for(const input of menu.querySelectorAll(':checked'))input.checked=false
  if(search){search.value='';search.oninput()}
  menu.open=false
  form.dispatchEvent(new Event('change'))
 }
 return ()=>{
  const selected=new Set(new FormData(form).getAll(name))
  const active=choices.filter(([value])=>selected.has(value))
  const title=active.length===1?active[0][1]:active.length?active.length+' '+label:'All '+label
  menu.querySelector('summary span').textContent=title
  menu.querySelector('summary').setAttribute('aria-label','Filter '+label+' · '+title)
  menu.classList.toggle('chosen',!!active.length)
  return selected
 }
}
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
const fullDate=d=>date(d,{weekday:'short',month:'short',day:'numeric',year:'numeric'})
function slider(id,value,min,max){
 const control=el(id)
 control.setAttribute('aria-valuenow',value)
 control.setAttribute('aria-valuemin',min)
 control.setAttribute('aria-valuemax',max)
 control.setAttribute('aria-valuetext',fullDate(value))
}
function drawBounds(lo,hi){
 const span=viewEnd-viewStart+1
 const selected=el('selection')
 selected.style.left=100*clamp(lo-viewStart,0,span)/span+'%'
 selected.style.right=100*clamp(viewEnd-hi,0,span)/span+'%'
 slider('fromDay',lo,1,hi)
 slider('toDay',hi,lo,days)
 el('period').textContent=lo===hi?date(lo):date(lo)+' – '+date(hi)
 el('allDates').disabled=lo===1&&hi===days
 el('zoomOut').disabled=hi-lo+1===days
 el('zoomIn').disabled=span===1
}
function dateRange(apply){
 const ruler=el('ruler'),tip=el('hoverDate')
 const span=()=>viewEnd-viewStart+1
 const fraction=x=>clamp((x-ruler.getBoundingClientRect().left)/ruler.clientWidth,0,1)
 const at=x=>Math.min(viewEnd,viewStart+Math.floor(fraction(x)*span()))
 const size=()=>lastDay-firstDay+1
 function range(lo,hi,width=span()){
  const next=clamp(width,hi-lo+1,days)
  viewStart=clamp(viewStart,Math.max(1,hi-next+1),Math.min(lo,days-next+1))
  viewEnd=viewStart+next-1
  firstDay=lo;lastDay=hi
  tip.hidden=true
  apply()
 }
 function zoom(n,anchor=day,position=(anchor-viewStart+.5)/span()){
  n=clamp(Math.round(n),1,days)
  if(n===span()&&size()===n)return
  const lo=clamp(Math.round(anchor-position*(n-1)),1,days-n+1)
  range(lo,lo+n-1,n)
 }
 function move(delta){
  const lo=clamp(firstDay+delta,1,days-size()+1)
  if(lo!==firstDay)range(lo,lo+size()-1)
 }
 const reset=()=>range(1,days,days)
 el('allDates').onclick=reset
 el('zoomIn').onclick=()=>size()<span()?range(firstDay,lastDay,size()):zoom(size()/2)
 el('zoomOut').onclick=()=>size()<span()?range(viewStart,viewEnd):zoom(span()*2)
 const observer=new ResizeObserver(drawTicks)
 observer.observe(ruler)
 signal?.addEventListener('abort',()=>observer.disconnect(),{once:true})
 let wheelDelta=0
 ruler.addEventListener('wheel',e=>{
  e.preventDefault()
  if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){
   const dx=e.deltaX||e.deltaY
   move(Math.sign(dx)*Math.max(1,Math.round(Math.abs(dx)*span()/ruler.clientWidth)))
  }else if(e.deltaY){
   wheelDelta+=e.deltaY*(e.ctrlKey ? .02 : .005)
   if(Math.abs(wheelDelta)<.08)return
   const factor=Math.exp(clamp(wheelDelta,-.7,.7))
   wheelDelta=0
   const n=span()+Math.sign(e.deltaY)*Math.max(1,Math.round(span()*Math.abs(factor-1)))
   zoom(n,at(e.clientX),fraction(e.clientX))
  }
 },{passive:false,signal})
 const touches=new Map()
 let drag
 function hover(d){
  tip.value=fullDate(d)
  tip.style.setProperty('--at',100*(d-viewStart+.5)/span()+'%')
  tip.hidden=false
 }
 const pointed=e=>e.target.id==='fromDay'?firstDay:e.target.id==='toDay'?lastDay:at(e.clientX)
 ruler.onpointerdown=e=>{
  if(e.button!==0)return
  stop();drawTime()
  ruler.setPointerCapture(e.pointerId)
  touches.set(e.pointerId,e.clientX)
  if(touches.size===2){
   const [a,b]=touches.values(),center=(a+b)/2
   drag={pinch:Math.max(1,Math.abs(a-b)),span:span(),anchor:at(center),position:fraction(center)}
   return
  }
  const start=at(e.clientX)
  const create=e.shiftKey||size()===days||start<firstDay||start>lastDay
  drag={target:e.target.id,x:e.clientX,start,create,origin:firstDay,lo:firstDay,hi:lastDay}
  hover(pointed(e))
 }
 ruler.onpointermove=e=>{
  if(!drag){if(e.pointerType!=='touch')hover(pointed(e));return}
  if(!touches.has(e.pointerId))return
  touches.set(e.pointerId,e.clientX)
  if(drag.pinch){
   const [a,b]=touches.values()
   if(b!=null)zoom(drag.span*drag.pinch/Math.max(1,Math.abs(a-b)),drag.anchor,drag.position)
   return
  }
  const dx=e.clientX-drag.x
  if(!drag.moved&&Math.abs(dx)<3)return
  drag.moved=true
  const shift=Math.round(dx*span()/ruler.clientWidth)
  const d=at(e.clientX)
  if(drag.target==='scrubber'){
   if(d!==day)jump(d)
   hover(day);return
  }
  if(drag.target==='fromDay')drag.lo=clamp(firstDay+shift,1,lastDay)
  else if(drag.target==='toDay')drag.hi=clamp(lastDay+shift,firstDay,days)
  else if(drag.create){drag.lo=Math.min(drag.start,d);drag.hi=Math.max(drag.start,d)}
  else{
   const pan=size()===span()
   drag.lo=clamp(drag.origin+(pan?-shift:shift),1,days-size()+1)
   drag.hi=drag.lo+size()-1
   if(pan&&drag.lo!==firstDay)range(drag.lo,drag.hi)
  }
  drawBounds(drag.lo,drag.hi)
  hover(drag.target==='fromDay'?drag.lo:drag.target==='toDay'?drag.hi:at(e.clientX))
 }
 ruler.onpointerup=e=>{
  touches.delete(e.pointerId)
  tip.hidden=true
  if(!drag||touches.size)return
  const {lo,hi,start,moved,pinch,target}=drag
  drag=null
  if(pinch||target==='scrubber')return
  if(moved){
   if(lo!==firstDay||hi!==lastDay)range(lo,hi)
  }else if(target!=='fromDay'&&target!=='toDay'){
   if(start<firstDay||start>lastDay)range(Math.min(start,firstDay),Math.max(start,lastDay))
   jump(start)
  }
 }
 ruler.onpointerleave=()=>{if(!drag)tip.hidden=true}
 ruler.onpointercancel=()=>{touches.clear();drag=null;tip.hidden=true;drawBounds(firstDay,lastDay)}
 ruler.onkeydown=e=>{
  const control=e.target,value=+control.getAttribute('aria-valuenow')
  const min=+control.getAttribute('aria-valuemin'),max=+control.getAttribute('aria-valuemax')
  const next={ArrowLeft:value-1,ArrowRight:value+1,ArrowDown:value-1,ArrowUp:value+1,PageDown:value-7,PageUp:value+7,Home:min,End:max}[e.key]
  if(next==null)return
  e.preventDefault();e.stopPropagation()
  const d=clamp(next,min,max)
  if(control.id==='fromDay')range(d,lastDay)
  else if(control.id==='toDay')range(firstDay,d)
  else{stop();jump(d)}
 }
 return reset
}
function setupFilters(){
 const bar=el('filters')
 const previous=new FormData(el('filterFields')||undefined)
 html('filters','<form id="filterFields"></form>')
 const form=el('filterFields')
 form.onsubmit=e=>e.preventDefault()
 bar.hidden=false
 function single(name,label,choices){
  const select=document.createElement('select')
  select.name=name
  select.setAttribute('aria-label',label)
  select.add(new Option(label,''))
  for(const [value,text] of choices)select.add(new Option(text,value))
  select.value=previous.get(name)||''
  if(select.selectedIndex<0)select.selectedIndex=0
  select.hidden=!choices.length
  form.append(select)
  return select
 }
 const types=v=>v.types??[v.action]
 const peopleFilter=filterMenu('actor','people',roster.map(p=>[p.id,p.name,p]),previous)
 const deviceFilter=filterMenu('device','devices',[...new Map(timeline.map(v=>[v.device,device(v).label]))],previous)
 const routes=[...new Set(timeline.map(v=>v.source))].filter(Boolean)
 const options=routes.map(key=>[key,key==='device'?'App':key==='server'?'API':key])
 for(const [key,label] of Object.entries(transitions))if(timeline.some(v=>v[key]))options.push([key,label])
 const route=single('route','All routes',options.length<2?[]:options)
 const type=single('type','All actions',[...new Set(timeline.flatMap(types))].map(k=>[k,L.actions[k]||k]))
 const sessions=timeline.some(v=>v.session?.state||v.types&&v.viewer||refreshMissing(v))
 const session=single('session','All sessions',sessions?sessionOptions.filter(([,,test])=>timeline.some(test)):[])
 const evidence=single('capture',isPreview?'All capture requests':'All evidence',evidenceOptions)
 const clear=document.createElement('button')
 clear.type='button'
 clear.textContent='Clear filters'
 form.append(clear)
 const allDates=dateRange(apply)
 resetFilters=clear.onclick=()=>{
  for(const input of form.querySelectorAll('input')){
   if(input.type==='checkbox')input.checked=false
   else{input.value='';input.oninput()}
  }
  for(const select of form.querySelectorAll('select'))select.selectedIndex=0
  allDates()
 }
 function apply(initial=false){
  stop()
  if(sheet.open)hideSheet()
  const actors=peopleFilter(),devices=deviceFilter()
  const fact=evidenceOptions.find(([key])=>key===evidence.value)?.[2]
  const state=sessionOptions.find(([key])=>key===session.value)?.[2]
  const selections=[...form.querySelectorAll('select')]
  for(const field of selections)field.classList.toggle('chosen',!!field.value)
  const matching=!(actors.size||devices.size||selections.some(field=>field.value))?timeline:timeline.filter(v=>
   (!actors.size||actors.has(v.actor))&&(!devices.size||devices.has(v.device))&&
   (!route.value||v.source===route.value||Object.hasOwn(transitions,route.value)&&v[route.value])&&(!type.value||types(v).includes(type.value))&&
   (!fact||fact(v))&&(!state||state(v)))
  visits=firstDay===1&&lastDay===days?matching:matching.filter(v=>v.day>=firstDay&&v.day<=lastDay)
  filtered=visits!==timeline
  clear.disabled=!filtered
  drawSelection(initial,matching)
 }
 form.onchange=e=>{if(e.target.type!=='search')apply()}
 const close=target=>{for(const d of form.querySelectorAll('details[open]'))if(!d.contains(target))d.open=false}
 document.addEventListener('pointerdown',e=>close(e.target),{signal})
 document.addEventListener('focusin',e=>close(e.target),{signal})
 form.onkeydown=e=>{if(e.key==='Escape'){const d=form.querySelector('details[open]');if(d){d.open=false;d.querySelector('summary').focus()}}}
 apply(true)
}

function showActivity(){
 el('activity').hidden=false
 const list=el('activityList'),pages=el('visitPages')
 const result=data.run.running?visits.filter(v=>v.attempted||v.error):visits
 const size=100,last=Math.max(0,Math.floor((result.length-1)/size)*size)
 el('activityCount').textContent=fmt(result.length)+(result.length===1?' visit':' visits')
 const quick=(key,label,match,field='session')=>{
  const count=result.filter(match).length
  return count?filterButton(field,key,label+' · '+fmt(count)):''
 }
 html('sessionEvents',Object.entries(transitions).map(([key,label])=>quick(key,label,v=>v[key],'route')).join('')+
  quick('lost','Session lost',lostSession)+
  quick('access','Access rejected',v=>v.session?.accessRejected)+
  (result.some(lostSession)?'':quick('rejected','No session on refresh',refreshMissing))+
  quick('signedOut','Signed out',v=>sessionState(v)==='signedOut')+
  (result.some(signBackIn)?quick('relogin',actionLabel,signBackIn):quick('login',sessionEvent+' attempts',signIn))+quick('error','Errors',failed,'capture'))
 let first=-size
 function showPage(offset){
  first=offset
  pages.hidden=result.length<=size
  pages.innerHTML=`<button aria-label="Previous visits" ${first?'':'disabled'}>${icon('back')}</button> ${fmt(first+1)}–${fmt(Math.min(first+size,result.length))} of ${fmt(result.length)} <button aria-label="Next visits" ${first<last?'':'disabled'}>${icon('forward')}</button>`
  pages.firstChild.onclick=()=>showPage(first-size)
  pages.lastChild.onclick=()=>showPage(first+size)
  list.innerHTML=result.slice(first,first+size).map(v=>{
   const p=crew.get(v.actor),image=files(v,'image/')[0],clip=files(v,'video/')[0]
   const moment=v.error||(!v.attempted?data.run.stopped||data.run.interrupted?'No attempt':'Scheduled':v.screenStop!=null?'Paused at '+shortTime(v.screenStop):v.first!=null?'Started at '+shortTime(v.first):'Attempted')
   const mediaNote=noScreen(v)?'No screen on API':missingMedia(v)?attached(v)?'Some media unavailable':'Media unavailable':
    !v.attempted?mediaRequests(v).map(c=>c.format+' · '+c.moment).join(' · '):''
   const channel=handoffLabel(v)||(v.source==='server'?'API':v.source==='device'?'App':v.source)
   return `<button data-visit="${x(v.visitId)}">${nod(p)}
    <span class="visitor"><b>${x(p.name)}</b><small>#${x(v.visitId)} · ${time(v)} UTC</small></span>
    <span class="actionText">${v.manual?'Manual control · ':''}${x(phrase(v))} · ${x(channel)} · ${x(v.clientDevice||device(v).label)}<small>${x([v.programme,moment,mediaNote].filter(Boolean).join(' · '))}</small></span>
    ${sessionBadge(v)}
    <span class="artifacts">${failed(v)?icon('warn'):''}${hasFacts(v)?icon('list'):''}${image?`<img loading="lazy" alt="Screenshot" src="${safeMedia(image.file)}">`:''}${clip?icon('scene'):''}${icon('forward')}</span></button>`
  }).join('')||'<p>No recorded visits here yet.</p>'
  list.scrollTop=0
 }
 focusActivity=()=>{
  const index=result.indexOf(selected)
  if(first<0||index>=0&&(index<first||index>=first+size))showPage(index<0?0:Math.floor(index/size)*size)
  list.querySelector('[aria-current]')?.removeAttribute('aria-current')
  if(index<0)return
  const row=list.children[index-first]
  row.setAttribute('aria-current','true')
  if(row.offsetTop<list.scrollTop||row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=Math.max(0,row.offsetTop-list.clientHeight/2)
 }
}
