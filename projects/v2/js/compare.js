(()=>{
 const get=id=>document.getElementById('bench-'+id)
 const rows=JSON.parse(get('data').textContent)
 const role=get('role'), text=get('text'), filter=get('filter'), list=get('list')
 for(const name of new Set(rows.map(r=>r.job)))role.add(new Option(name,name))
 const match=(r,c)=>{
   if(!r.expected)return c?'extra':'none'
   if(!c)return 'missing'
   return r.expected.id===c.id?'good':'wrong'
 }
 const names={good:'选对',wrong:'选错',missing:'留空',extra:'无依据推荐',none:'正确留空'}
 function el(tag,content,cls=''){const e=document.createElement(tag);e.textContent=content;e.className=cls;return e}
 function item(r){
   const line=el('div','','study-row')
   const label=el('div','')
   label.append(el('small',r.job+' · '+r.kind),el('b',r.text),el('small','标注 / '+(r.expected?.title??'无对应经历')))
   line.append(label)
   for(const c of [r.old,r.now]){
     const k=match(r,c)
     const part=el('div','')
     part.append(el('b',c?.title??'—'),el('small',names[k],['good','none'].includes(k)?'correct':'incorrect'))
     line.append(part)
   }
   const more=el('details','')
   more.append(el('summary','查看原句和匹配词'))
   more.append(el('div',r.expected?'原句 / '+r.expected.text:'这份模拟简历没有对应经历。'))
   for(const [version,c] of [['原分词',r.old],['连续双字',r.now]]){
    more.append(el('div',version+' / '+(c?c.text+'　匹配词「'+c.terms.join('、')+'」':'未返回首条结果')))
   }
   line.append(more)
   return line
 }
 let page=0
 function draw(){
   const q=text.value.trim().toLowerCase(),f=filter.value
   const matches=rows.filter(r=>(!role.value||role.value===r.job)&&r.text.toLowerCase().includes(q)&&(f==='all'||f===match(r,r.now)||(f==='changed'&&r.old?.id!==r.now?.id)))
   const start=page*5
   list.replaceChildren(...matches.slice(start,start+5).map(item))
   if(!matches.length)list.append(el('p','没有符合条件的记录。'))
   get('count').textContent=matches.length?(start+1)+'–'+Math.min(start+5,matches.length)+' / '+matches.length+' 条':'0 条'
   get('back').disabled=page===0
   get('next').disabled=start+5>=matches.length
 }
 for(const node of [role,filter,text])node.oninput=()=>{page=0;draw()}
 function turn(by){page+=by;draw();document.getElementById('benchmark').scrollIntoView({block:'start'})}
 get('back').onclick=()=>turn(-1)
 get('next').onclick=()=>turn(1)
 draw()
})()
