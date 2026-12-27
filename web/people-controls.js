function setFilter(kind){
 filter=filter===kind?'all':kind
 for(const button of el('legend').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.filter===filter))
 for(const row of el('rows').querySelectorAll('.line')){
  const p=crew.get(row.dataset.actor)
  const cells=row.querySelectorAll('.track i')
  let matches=0
  for(const cell of cells){
   const match=filter==='all'||cell.classList.contains(filter)
   cell.classList.toggle('dim',!match)
   if(match)matches++
  }
  row.classList.toggle('faint',!matches)
 }
 if(filter==='fault'){
  const first=visits.find(failed)
  if(first)pickPerson(crew.get(first.actor),first.day)
 }
}
function underPointer(e){
 if(e.pointerType==='touch'||sheet.open)return
 const cell=e.target.closest('.track i')
 const name=e.target.closest('button.name')
 const hint=el('hint')
 if(!cell&&!name){hint.hidden=true;return}
 const p=crew.get((cell||name).closest('.line').dataset.actor)
 const d=+(cell?.dataset.day||0)
 const rows=rowsFor(p,d)
 const item=v=>`<div class="peek">${icon(mark(v))}<div><b>${clock(v)} · ${x(device(v).label)} · ${x(src(v))}</b>${x(phrase(v))}${title(v)!==phrase(v)?' · '+x(title(v)):''}</div></div>`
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
 else if(id==='cast')showCast()
 else if(a.filter)setFilter(a.filter)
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
 }else if(id==='toggleStill')showVisit(selected,a.asset,returnTo)
 else if(id==='expandAsset'){
  const active=sheet.classList.toggle('expanded')
  if(active&&sceneActive)runScene(false)
  b.setAttribute('aria-label',active?'Return to action':'Enlarge capture')
  b.innerHTML=icon(active?'close':'expand')
 }else return false
 return true
}
function keyboard(e){
 if(e.altKey||e.metaKey||e.ctrlKey||e.target.matches('input,select,textarea'))return
 const scene=sheet.open&&sheet.dataset.kind==='scene'
 if(e.key==='Escape'&&sheet.classList.contains('expanded')){
  e.preventDefault()
  el('expandAsset').click()
  return
 }
 if(sheet.open&&!scene)return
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
 if(/^story-\d+$/.test(hash)&&stories[+hash.slice(6)-1]){
  story=stories[+hash.slice(6)-1];playStory(0)
 }else if(hash.startsWith('visit-')){
  const match=visits.find(v=>slugOf(v)===hash)
  if(match)showVisit(match)
 }else if(/^day-\d+$/.test(hash)){
  stop();panel='day';jump(+hash.slice(4))
 }
}
function bindControls(){
 sheet.addEventListener('cancel',e=>{e.preventDefault();hideSheet()})
 el('rows').addEventListener('pointermove',underPointer)
 el('rows').addEventListener('pointerleave',()=>{el('hint').hidden=true})
 document.addEventListener('scroll',()=>{el('hint').hidden=true},{passive:true})
 document.addEventListener('keydown',keyboard)
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)return
  if(sceneActive)runScene(false)
  if(mode==='all'){stop();drawTime()}
  el('footage')?.pause()
 })
 window.addEventListener('hashchange',followLink)
 followLink()
}
