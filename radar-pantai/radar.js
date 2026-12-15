const movie=document.getElementById('radarFilm')
const chapters=[...document.querySelectorAll('button[data-start]')]
if(new URLSearchParams(location.search).get('from')==='try'){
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
