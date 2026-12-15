const labels = {work:'产品设计与开发', pm:'AI 产品经理', fde:'Forward Deployed Engineer',check:'JobAtlas 匹配练习'}
const dialog = document.querySelector('#film')
const player = dialog.querySelector('video')
const printBtn = document.querySelector('#print')
function navigate(){
  const text=location.hash.slice(1)
  const key=Object.hasOwn(labels,text)?text:'work'
  if(dialog.open) dialog.close()
  document.documentElement.dataset.view=key
  document.title='江倩 Qian Jiang · '+labels[key]
  document.querySelector('#label').textContent=labels[key]
  printBtn.hidden=!['pm','fde'].includes(key)
  for(const a of document.querySelectorAll('.mast nav a')){
    if(a.hash==='#'+key) a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  }
  for(const page of document.querySelectorAll('[data-page]')) page.hidden=page.dataset.page!==key
  for (const a of document.querySelectorAll('.role .files a')) {
    if(a.closest('.role').hidden) a.removeAttribute('id')
    else a.id='savePDF'
  }
  window.scrollTo(0,0)
}
window.addEventListener('hashchange',navigate)
printBtn.addEventListener('click',()=>window.print())
for(const a of document.querySelectorAll('[data-film]')){
  a.addEventListener('click',event=>{
    if(event.metaKey||event.ctrlKey||event.altKey||event.shiftKey) return
    event.preventDefault()
    document.querySelector('#filmName').textContent=a.dataset.film+' · 操作视频'
    player.src=a.href
    dialog.showModal()
    player.play().catch(()=>{if(dialog.open)player.focus()})
  })
}
dialog.addEventListener('close',()=>{player.pause();player.removeAttribute('src');player.load()})
navigate()
