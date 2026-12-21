(()=>{
  const page = {'pm-news':'newsroom','pm-job':'jobatlas','pm-radar':'radar-pantai','fde-news':'newsroom','fde-job':'jobatlas','fde-radar':'radar-pantai'}
  const names = {work:'news', pm:'news', fde:'news', artwork:'about'}
  window.readRoute = () => {
    const [id, part] = location.hash.slice(1).split(':')
    if (id==='check') return {url:'case/jobatlas.html#lab'}
    if (Object.hasOwn(page,id)) return {url:'case/'+page[id]+'.html#'+id.split('-')[0]+(part?'-'+part:'')}
    const scene = id==='work'&&part ? part : id.startsWith('work-')?id.slice(5):Object.hasOwn(names,id)?names[id]:id
    return {scene, lens:['pm','fde'].includes(id)?id:null}
  }
  const first = readRoute()
  if(first.url)location.replace(first.url)
})()
