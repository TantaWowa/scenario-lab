const sheet=el('sheet')
let returnTo,sceneIndex=0,sceneActive=false,sceneStarted=0,sceneElapsed=0,sceneTimer,clipFrame
const sceneLength=6200
const inStory=v=>story?.steps.findIndex(([id])=>id===v.visitId)??-1
const safeMedia=file=>/^data:(?:image\/(?:png|jpeg|webp)|video\/(?:mp4|webm));base64,/i.test(media[file])?media[file]:''
const closeButton='<button class="close" id="close" aria-label="Close">'+icon('close')+'</button>'
const breadcrumb=(title,slug='')=>`<div class="bar"><button id="back" ${!returnTo?'hidden':''} aria-label="Go back">${icon('back')}</button><strong>${x(title)}</strong><div class="spacer"></div>${linkButton(slug)}${closeButton}</div>`
const slugOf=v=>'visit-'+encodeURIComponent(v.visitId)
const storySlug=()=>'story-'+(stories.indexOf(story)+1)
const linkButton=slug=>slug&&location.protocol==='https:'&&navigator.clipboard?`<button data-copy="${x(slug)}" class="copylink" title="Copy a link" aria-label="Copy a link">${icon('link')}<span>Copy link</span></button>`:''
async function copyLink(button){
 const link=new URL(location.href)
 link.hash=button.dataset.copy;link.search=''
 try{
  await navigator.clipboard.writeText(link.href)
  button.innerHTML=icon('check')+'<span>Copied</span>'
 }catch{
  const input=document.createElement('input')
  input.className='copytext';input.readOnly=true;input.value=link.href
  button.replaceWith(input);input.select()
 }
}
function clearFrame(){
 clearTimeout(sceneTimer)
 cancelAnimationFrame(clipFrame)
 el('body').querySelector('video')?.pause()
 sceneActive=false
}
function present(kind,view,label){
 clearFrame()
 stop()
 drawTime()
 el('hint').hidden=true
 sheet.classList.remove('expanded')
 sheet.dataset.kind=kind
 sheet.setAttribute('aria-label',label)
 html('body',view)
 if(!sheet.open)sheet.showModal()
 sheet.scrollTop=0
 if(kind!=='scene')el('close')?.focus({preventScroll:true})
}
function hideSheet(){
 clearFrame()
 returnTo=undefined
 sheet.classList.remove('expanded')
 if(sheet.open)sheet.close()
 html('body','')
}
function revealSide(){
 if(mediaWidth.matches)el('aside').scrollIntoView({block:'start',behavior:'instant'})
}
function openHighlights(tab='stories'){
 if(!stories.length)tab='media'
 returnTo=undefined
 const switcher=`<div class="tabs">${stories.length?`<button data-high="stories" aria-pressed="${tab==='stories'}">Stories <small>${stories.length}</small></button>`:''}${mediaVisits.length?`<button data-high="media" aria-pressed="${tab==='media'}">Screens & clips <small>${Object.values(media).filter(Boolean).length}</small></button>`:''}</div>`
 const contents=tab==='stories'?`<div class="collection">${stories.map((s,i)=>{
  const cast=[...new Set(s.steps.map(([id])=>crew.get(events.get(id).actor)))]
  const a=events.get(s.steps[0][0]),b=events.get(s.steps.at(-1)[0])
  return `<button class="storytile" data-story="${i}">
    <span class="members">${cast.map(p=>nod(p)).join('')}</span>
    <span><small>${date(a.day)}${a.day!==b.day?' – '+date(b.day):''} &nbsp; · &nbsp; ${cast.map(p=>x(firstName(p))).join(' + ')}</small><strong>${x(s.title)}</strong><span>${x(s.sub)}</span></span>
    <span class="go">${icon('play')}</span></button>`
 }).join('')}</div>`:`<div class="gallery">${mediaVisits.flatMap(v=>files(v).map(a=>{
   const clip=media[a.file].startsWith('data:video/')
   const image=files(v,'image/')[0]
   return `<button data-visit="${x(v.visitId)}" data-asset="${clip?'clip':'still'}">
    <span class="shot">${image?`<img alt="" src="${safeMedia(image.file)}">`:`<video muted playsinline preload="metadata" src="${safeMedia(a.file)}"></video>`}${clip?`<span class="go">${icon('play')}</span>`:''}</span>
    <span><small>${date(v.day)} · ${x(device(v).label)} · ${clip?'Clip':'Still'}</small><strong>${x(crew.get(v.actor).name)}</strong></span></button>`
 })).join('')}</div>`
 present('highlights',breadcrumb('Highlights')+switcher+contents,'Highlights')
}
function mediaFrame(v,kind='clip',cinema=false){
 const clip=files(v,'video/')[0],still=files(v,'image/')[0]
 if(!clip&&!still)return illustration(v,cinema)
 const playing=clip&&(kind!=='still'||!still)
 const a=playing?clip:still
 const desc=x(crew.get(v.actor).name+' · '+device(v).label+' · '+date(v.day))
 const tag=playing?`<video id="footage" aria-label="${desc}" muted playsinline preload="auto" src="${safeMedia(a.file)}"${still?' poster="'+safeMedia(still.file)+'"':''}></video>`:`<img alt="${desc}" src="${safeMedia(a.file)}">`
 const toggle=clip&&still?`<button id="toggleStill" data-asset="${playing?'still':'clip'}">${icon(playing?'photo':'scene')}${playing?'Still':'Clip'}</button>`:''
 return `<div class="stage captured ${mark(v)}">
   <div class="stageTitle">${icon(mark(v))} ${x(device(v).label)} · ${playing?'Recorded clip':'Captured screen'}${a.redacted?' · Redacted':''}</div>
   <div class="asset">${tag}</div>
   <div class="mediaControls">${playing?`<button id="toggleVideo" title="Replay clip">${icon('play')} Replay</button><span class="clipTime">${Number.isFinite(a.end)?(a.end-(a.start||0)).toFixed(1)+'s':''}</span>`:''}
   <div class="spacer"></div>${cinema?'':toggle} <button id="expandAsset" data-asset="${playing?'clip':'still'}" aria-label="Enlarge capture">${icon('expand')}</button></div>
 </div>`
}
function attachVideo(v,autoplay=true){
 const video=el('footage')
 if(!video)return
 const file=files(v,'video/')[0]
 const start=file.start||0,end=file.end??Infinity
 const button=el('toggleVideo')
 const setLabel=()=>{
  const done=video.ended||video.currentTime>=end-.025
  button.innerHTML=icon(video.paused?done?'restart':'play':'pause')+(video.paused?done?'Replay':'Play':'Pause')
 }
 function tick(){
  if(!video.isConnected||video.paused)return
  if(video.currentTime>=end){video.pause();video.currentTime=end}
  else clipFrame=requestAnimationFrame(tick)
 }
 function play(){
  if(video.ended||video.currentTime>=end-.025||video.currentTime<start)video.currentTime=start
  video.play().catch(setLabel)
 }
 video.onplay=()=>{setLabel();cancelAnimationFrame(clipFrame);tick()}
 video.onpause=video.onended=setLabel
 video.ontimeupdate=()=>{if(video.currentTime>=end&&!video.paused)video.pause()}
 button.onclick=video.onclick=()=>video.paused?play():video.pause()
 if(autoplay)play()
 else setLabel()
}
function illustration(v,cinema){
 const p=crew.get(v.actor)
 const stamp=v.action==='play'&&v.format!=='live'?(missedStart(v)?v.first:v.screenStop??v.after):null
 const badge=failed(v)?'warn':v.action==='play'?mark(v):v.thread?'social':mark(v)
 const sidekick=v.viewer&&crew.get(v.viewer)!==p?crew.get(v.viewer):v.sender&&crew.get(v.sender)!==p?crew.get(v.sender):null
 const subject=sidekick?`${nod(p,true)}${icon('social')}${nod(sidekick,true)}`:nod(p,true)
 return `<div class="stage drawing ${failed(v)?'warning':''}">
  <div class="stageTitle">${icon(badge)}${x(device(v).label)} · ${x(src(v))}</div>
  <div class="art"><div class="ripple"></div><div class="duet">${subject}</div>
    ${Number.isFinite(stamp)?`<strong>${shortTime(stamp)}</strong><div>${missedStart(v)?'First position':v.source==='device'?'On the device':'Saved online'}</div>`:`<strong class="words">${x(phrase(v))}</strong>`}</div>
  <div class="sceneKey">${cinema?'Illustration from the activity log':'Activity log'} · ${v.source==='server'?'No app opened':'No capture saved'}</div>
 </div>`
}
function factCards(v){
 if(v.action!=='play'){
  const r=receipts[v.visitId]?.[0]
  const chip=label=>`<span>${icon('check')}${x(label)}</span>`
  if(!r)return ''
  return `<div class="outcomes">${[r.observed&&'Seen in app',r.sent&&'Sent',r.stored&&'Stored',r.read&&'Read',r.resolved&&'Resolved',!r.tried&&!r.stored&&r.matched&&'Expected outcome'].filter(Boolean).map(chip).join('')}</div>`
 }
 const values=missedStart(v)?[['Requested',v.from],['First start',v.first],['Retry',v.retries?v.playing:null]]:
 v.format==='live'?[['First sample',v.first],['Last sample',v.screenStop]]:
 Number.isFinite(v.resumed)?[['Resumed',v.resumed],[v.from<v.resumed?'Rewound to':'Started at',v.from],['Saved',v.after]]:
 v.pending?[['On server',v.after],['On device',v.screenStop],['Waiting',v.pending+' updates']]:
 v.source==='device'?[['Opened',v.first],['Played to',v.screenStop],['Saved',v.after]]:[['Before',v.before],['Saved',v.after]]
 return `<div class="figures ${missedStart(v)?'warn':''}">${values.filter(([,n])=>n!=null).map(([k,n])=>`<div><small>${k}</small><b>${typeof n==='number'?shortTime(n):x(n)}</b></div>`).join('')}</div>`
}
function playStory(i=0,active=true,fromList=false){
 stop()
 if(fromList)returnTo=()=>openHighlights()
 sceneIndex=i
 beat(i)
 const v=selected,step=story.steps[i],p=current
 const chain=story.steps.map(([,label],j)=>`<button data-scene="${j}" class="${j<i?'done':j===i?'on':''}" title="${x(label)}" aria-label="${x(label)}"><i></i></button>`).join('')
 const label=`${i+1} of ${story.steps.length}`
 present('scene',breadcrumb(story.title,storySlug())+`<div class="chain">${chain}</div>
  <div class="theatre">
    ${mediaFrame(v,'clip',true)}
    <div class="script">
     <div class="scast">${nod(p)}<div><strong>${x(p.name)}</strong><small>${x(p.persona)}</small></div><div class="spacer"></div><button id="followScene">Follow ${icon('arrow')}</button></div>
     <div class="eyebrow">${date(v.day,{month:'long',day:'numeric'})} · ${clock(v)} UTC &nbsp; / &nbsp; Day ${v.day}</div>
     <h2>${x(step[1])}</h2>
     <p>${x(step[2])}</p>
     <div class="program">${icon(mark(v))}${x(title(v))}</div>
     ${factCards(v)}
     <div class="source">${x(src(v))} · ${x(device(v).label)}${failed(v)?' · '+failureLabel(v):''}</div>
     <button data-visit="${x(v.visitId)}" class="detailLink">Explore action #${x(v.visitId)}${icon('arrow')}</button>
    </div></div>
  <div class="stepper"><button id="scenePrev" ${i?'':'disabled'}>${icon('back')}Previous</button>
    <button id="scenePlay"></button><span>${label}</span>
    <button id="sceneNext">${i===story.steps.length-1?'Next story':'Next'}${icon('forward')}</button></div>`,story.title)
 attachVideo(v,active)
 sceneElapsed=0
 runScene(active)
}
function runScene(play){
 clearTimeout(sceneTimer)
 const slider=sheet.querySelector('.chain .on i')
 if(!slider)return
 if(sceneActive)sceneElapsed+=performance.now()-sceneStarted
 sceneActive=play
 const done=sceneElapsed>=sceneLength
 slider.style.transition='none'
 slider.style.width=100*Math.min(1,sceneElapsed/sceneLength)+'%'
 html('scenePlay',icon(play?'pause':done?'restart':'play')+(play?'Pause':done?'Replay story':'Play'))
 if(!play){el('footage')?.pause();return}
 if(done){playStory(0);return}
 if(el('footage')?.paused)el('toggleVideo').click()
 sceneStarted=performance.now()
 slider.getBoundingClientRect()
 slider.style.transition='width '+(sceneLength-sceneElapsed)+'ms linear'
 slider.style.width='100%'
 sceneTimer=setTimeout(()=>{
  if(sceneIndex<story.steps.length-1){playStory(sceneIndex+1);return}
  sceneElapsed=sceneLength;sceneActive=false;runScene(false)
 },sceneLength-sceneElapsed)
}
function nextScene(d){
 if(sceneIndex+d<0)return
 if(sceneIndex+d===story.steps.length){
   story=stories[(stories.indexOf(story)+1)%stories.length]
   playStory(0)
 }else playStory(sceneIndex+d,sceneActive)
}
