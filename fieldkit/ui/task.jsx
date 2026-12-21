import React, {useEffect,useState} from 'react'
import {Check, X, RotateCcw, Download, ExternalLink, ArrowLeft, Play} from 'lucide-react'
import {api,projects,states,scenarios,pending,date,duration,money} from './domain'

export const nodes={ingest:'检查输入',dedup:'比对重复内容',retrieve:'查找资料',generate:'生成草稿',validate:'核对格式与来源',review:'人工审核',write:'保存结果'}

export function Trace({task:t}){
  return <div className="trace">
    <div className="metadata">
      <div>任务编号　{t.id}</div><div>请求编号　{t.request_id}</div>
      <div>模型　{t.model}　·　提示版本 {t.prompt_version}</div>
      <div>输入 / 输出　{t.input_tokens} / {t.output_tokens} tokens　·　{money(t.cost_usd)}</div>
    </div>
    <ol>{t.events.map((event,i)=><li key={i}>
      <span className={event.ok?'ok':'bad'}>{event.ok?<Check/>:<X/>}</span>
      <div><b>{nodes[event.node]||event.node}</b> <small>{event.node} · {date(event.at)}</small><p>{event.detail}</p></div>
      <small>{duration(event.ms)}</small>
    </li>)}</ol>
  </div>
}

function Evidence({t,p,choices,change,locked}){
  return <aside className="evidence">
    <h3>{p.contextLabel}</h3><p className="material">{t.context||'未提供额外内容'}</p>
    {t.compare&&<><h3>{p.compareLabel}</h3><p className="material">{t.compare}</p>
      {t.duplicate&&<p className="note">{t.duplicate.duplicate?'疑似重复，请比对两段原文':'未判定为重复'}　·　相似度 {t.duplicate.score.toFixed(3)}</p>}</>}
    <h3>{p.evidence} · {t.hits.length}</h3>
    {change&&t.hits.length>0&&<p className="hint">勾选定稿实际采用的资料。审核时会同时保存正文和来源。</p>}
    {!t.hits.length&&<p className="hint">本次没有可用的参考资料，请人工核实。</p>}
    {t.hits.map(h=>{
      const [url,...ref]=h.source.split(' ')
      return <div className="source" key={h.id}>
        <div className="bar"><small>{h.id}　/　{h.group}　·　相关度 {h.score.toFixed(3)}</small>
          {t.citations.includes(h.id)&&<span className="ok">{t.status==='approved'?'定稿引用':'草稿引用'}</span>}</div>
        {change?<label className="source-check">
          <input type="checkbox" name="citations" value={h.id} checked={choices.includes(h.id)} disabled={locked}
            onChange={e=>change(e.target.checked?[...choices,h.id]:choices.filter(id=>id!==h.id))}/>
          {h.title}
        </label>:<b>{h.title}</b>}<p>{h.text}</p>
        {/^https?:\/\//i.test(url)?<a target="_blank" rel="noopener noreferrer" href={url}>查看来源 {ref.join(' ')} <ExternalLink/></a>:<small>{h.source}</small>}
      </div>
    })}
  </aside>
}

function Progress({t}){
  const phases=['提交任务','检索与生成','人工审核','保存结果']
  const current=['rejected','approved'].includes(t.status)?3:pending(t.status)?2:1
  return <ol className="progress">{phases.map((name,i)=><li key={i} className={i<=current?'active':''}>
    <small>0{i+1}</small> {i===3&&t.status==='rejected'?'已拒绝':name}
  </li>)}</ol>
}

export function Task({id,go,role,project}){
  const [rejecting,setRejecting]=useState(false),[reason,setReason]=useState('')
  const [choices,setChoices]=useState([])
  const [t,setTask]=useState(null),[text,setText]=useState(''),[error,setError]=useState('')
  const [busy,setBusy]=useState(''),[tick,reload]=useState(0),[conflict,setConflict]=useState(false)
  const path='tasks/'+encodeURIComponent(id)
  const p=projects[project]
  const canReview=role!=='editor', canResume=role==='lead'||(role==='editor'&&t?.next!=='write')
  function display(task){
    if(task.project!==project)throw Error('当前项目与任务不符，请从任务记录中打开。')
    setTask(task);setText(task.draft);setChoices(task.citations);setRejecting(false);setConflict(false);setError('')
  }
  useEffect(()=>{
    let active=true,timer
    async function load(){
      try{
        const task=await api(path)
        if(!active)return
        display(task)
        if(task.status==='running')timer=setTimeout(load,1200)
      }catch(e){if(active)setError(e.message)}
    }
    load()
    return ()=>{active=false;clearTimeout(timer)}
  },[id,tick])
  async function act(action){
    setBusy(action);setError('')
    try{
      if(action==='export'){
        const blob=await api(path+'/export',undefined,true)
        const a=document.createElement('a')
        a.download=project+'-'+t.id+'.json'
        a.href=URL.createObjectURL(blob)
        a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),5000)
      }
      else if(action==='resume') {
        const resumed=await api(path+'/resume',{})
        display(resumed)
        if(resumed.status==='running')reload(x=>x+1)
      }
      else {
        const result=await api(path+'/review',{action,text:action==='reject'?reason.trim():text.trim(),version:t.version,...(action==='approve'?{citations:choices}:{})})
        display(result)
      }
    }catch(e){
      setConflict(e.status===409 && action!=='resume')
      setError(e.message)
    } finally{setBusy('')}
  }
  const flash=error&&<div role="alert" className="error">{error}
    {(!t||conflict||t.status==='running')&&<button onClick={()=>reload(tick+1)}>重新读取最新版本</button>}</div>
  const decision=t&&pending(t.status)
  return <div className="detail">
    <div className="bar"><button onClick={()=>go({view:'history'})}><ArrowLeft/>任务记录</button>
      {t&&<span role="status" className={'state '+t.status}>{states[t.status]}</span>}</div>
    {!t?flash||<p>正在读取任务…</p>:<>
      <h2>{t.query}</h2><small>{p.name}　/　{date(t.created_at)}　/　{t.group||'全部资料'}　/　{scenarios[t.scenario]}　/　版本 {t.version}</small>
      <Progress t={t}/>
      <div className="review-body">
        <div>
          <h3>{t.status==='manual'?'人工接管 · ':''}{p.draft}</h3>
          {t.reason&&<p className="note">{t.reason}</p>}
          {t.status==='running'&&<p role="status">正在处理 · {nodes[t.next]}，进度将自动更新…</p>}
          {['running','paused'].includes(t.status)&&(canResume?<button className="primary" disabled={!!busy} onClick={()=>act('resume')}><Play/>{busy?'正在恢复…':t.status==='running'?'中断后恢复':'从暂停处继续'}</button>:<p>如任务中断，请联系负责人恢复。</p>)}
          {decision&&canReview?<><p className="hint">{p.review}</p>
            <label>审核正文 · 可直接修改<textarea maxLength="3000" rows="8" value={text} onChange={e=>setText(e.target.value)} readOnly={!!busy||conflict} placeholder="根据原始资料手动补充正文"/></label>
            {t.hits.length>0&&<p className="hint">定稿引用　{choices.join('、')||'不引用资料'}　<button type="button" onClick={()=>document.querySelector('.evidence').scrollIntoView({block:'start',behavior:'smooth'})}>核对来源 →</button></p>}
            <div className="actions">
              <button className="primary" onClick={()=>act('approve')} disabled={!!busy||conflict||!text.trim()||rejecting}><Check/>审核通过</button>
              <button className="danger" onClick={()=>setRejecting(!rejecting)} disabled={!!busy||conflict}><X/>{rejecting?'取消拒绝':'拒绝'}</button>
              {text!==t.draft&&<button onClick={()=>setText(t.draft)} disabled={!!busy||conflict}><RotateCcw/>恢复草稿</button>}
            </div>
            {rejecting&&<form onSubmit={e=>{e.preventDefault();act('reject')}}><label>拒绝原因<input required autoFocus maxLength="3000" value={reason} onChange={e=>setReason(e.target.value)} placeholder="写明哪一处需要补充或核实"/></label>
              <button className="danger" disabled={!!busy||conflict||!reason.trim()}>确认拒绝</button></form>}
          </>:<>
            {t.draft&&<p className="material final">{t.draft}</p>}
            {decision&&<p>请审核员或负责人登录后处理。</p>}
          </>}
          {t.status==='approved'&&<button className="primary" onClick={()=>act('export')} disabled={!!busy}><Download/>导出 JSON</button>}
          {t.status==='rejected'&&<p>该任务已结束，未交付。</p>}
          {t.status==='approved'&&t.prior_citations&&<p className="hint">草稿引用　{t.prior_citations.join('、')||'无'}　→　定稿引用　{t.citations.join('、')||'无'}</p>}
          {t.reviewed_by&&<p className="hint">审核人　{t.reviewed_by}</p>}
          {t.prior_draft&&t.prior_draft!==t.draft&&<details><summary>查看审核前的草稿</summary><p className="material">{t.prior_draft}</p></details>}
          {flash}
          <details className="audit" open={t.status==='paused'||t.status==='running'}>
            <summary>运行链路与审核记录 · {t.events.length}</summary>
            <Trace task={t}/>
          </details>
        </div>
        <Evidence {...{t,p,choices}} change={decision&&canReview?setChoices:null} locked={!!busy||conflict||rejecting}/>
      </div>
    </>}
  </div>
}
