(()=>{
 const $=s=>document.querySelector(s)
 const desk=$('#press-pm'), digit=$('#twelve'), source=$('#original'), fix=$('#fix-time'), status=$('#rewrite-status'), redo=desk.querySelector('.again')
 digit.addEventListener('click',()=>{
   source.hidden=false
   digit.setAttribute('aria-expanded','true')
   desk.querySelector('.nudge').hidden=true
   fix.focus({preventScroll:true})
 })
 fix.addEventListener('click',()=>{
   $('#copy-label').textContent='核对后的标题'
   $('#which-time').textContent='第三季度新开'
   fix.hidden=true
   status.textContent='标题已改。第三季度开了 12 家，明年只说要扩张，没说开几家。'
   redo.hidden=false
   redo.focus({preventScroll:true})
 })
 redo.addEventListener('click',()=>{
   source.hidden=true
   digit.setAttribute('aria-expanded','false')
   desk.querySelector('.nudge').hidden=false
   fix.hidden=false;redo.hidden=true
   $('#copy-label').textContent='AI 初稿'
   $('#which-time').textContent='明年再开'
   status.textContent=''
   digit.focus({preventScroll:true})
 })
 let current,review,phase
 const edit=$('#revise'),approve=$('#approve'),msg=$('#revision-status')
 function render(){
   $('#editor-v').textContent='V'+current.v
   $('#editor-n').textContent=current.n
   $('#reader-v').textContent='V'+review.v
   $('#reader-n').textContent=review.n
   edit.disabled=phase!=='ready'
   approve.disabled=phase==='ready'||phase==='done'
   approve.textContent=phase==='conflict'?'重新载入新版':phase==='done'?'已模拟批准':('模拟批准第 '+review.v+' 版')
   msg.dataset.state=phase
 }
 function reset(){
   current={v:1,n:12};review={...current};phase='ready'
   msg.textContent='先保存修改，看看审稿人读到的是哪一版。'
   render()
 }
 edit.onclick=()=>{
   current={v:current.v+1,n:120};phase='saved'
   msg.textContent='编辑已保存第 2 版。试着批准第 1 版。'
   render()
 }
 approve.onclick=()=>{
   if(phase==='conflict'){
     review={...current};phase='refresh'
     msg.textContent='已载入第 2 版。两个窗口现在都显示 120 家。核对新版后可模拟批准。'
   }else if(review.v!==current.v){
     phase='conflict'
     msg.textContent='你读的是第 1 版，系统已拦下这次批准。第 2 版仍在待审，请先读新版。'
   }else{
     phase='done';msg.textContent='第 2 版已通过模拟审核。只验证版本一致性，稿件事实仍需编辑核对。'
   }
   render()
 }
 $('#press-fde .again').onclick=reset;reset()
})()
