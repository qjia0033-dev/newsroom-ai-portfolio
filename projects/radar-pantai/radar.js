const movie=document.getElementById('radarFilm')
const chapters=[...document.querySelectorAll('button[data-start]')]
if(new URLSearchParams(location.search).get('from')==='try'){
  document.querySelector('#mapCase').href='../try/#pm-radar'
  for(const id of ['portfolioBack','home']) document.getElementById(id).href='../try/'
}
function update(){
  const current=chapters.filter(button=>Number(button.dataset.start)<=movie.currentTime).pop()
  for(const button of chapters){
    if(button===current) button.setAttribute('aria-current','true')
    else button.removeAttribute('aria-current')
  }
}
function cue(time,play){
  movie.currentTime=time
  if(play)movie.play().catch(()=>movie.focus())
  document.querySelector('#film').scrollIntoView({block:'start'})
}
function check(){
  if(location.hash==='#confirm'){
    movie.preload='metadata'
    if(movie.readyState<1)movie.addEventListener('loadedmetadata',()=>{if(location.hash==='#confirm')cue(75,false)},{once:true})
    else cue(75,false)
    document.getElementById('film').scrollIntoView({block:'start'})
  }
}
for(const button of chapters)button.addEventListener('click',()=>cue(Number(button.dataset.start),true))
for(const a of document.querySelectorAll('a[href="#confirm"]'))a.addEventListener('click',event=>{
  event.preventDefault()
  if(location.hash!=='#confirm') history.pushState(null,'','#confirm')
  cue(75,true)
})
movie.addEventListener('timeupdate',update)
window.addEventListener('hashchange',check)
update()
check()

const stages=document.querySelectorAll('[data-sprint]')
const descriptions=['第一轮　从首页进入地图，查看各处海滩的垃圾等级。','第二轮　核对垃圾识别结果，查看附近的净滩活动和详情。','第三轮　选中海滩，查看附近的生物，点开物种介绍继续提问。']
for(const button of stages)button.addEventListener('click',()=>{
  for(const item of stages)item.setAttribute('aria-pressed',String(item===button))
  document.querySelector('.slice').dataset.current=button.dataset.sprint
  document.querySelector('#sprintText').textContent=descriptions[Number(button.dataset.sprint)-1]
})
