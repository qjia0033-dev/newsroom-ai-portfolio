import React, {useEffect, useState, useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight, ArrowUpRight, CircleAlert, RotateCcw, LogOut, Plus, Activity, History} from 'lucide-react'
import {api,projects,roles,states,scenarios,pending,date,duration,money} from './domain'
import {Task, Trace, nodes} from './task'
import './style.css'

function readRoute(){
  const p=new URLSearchParams(location.search)
  const project=Object.hasOwn(projects,p.get('project')) ? p.get('project') : 'newsroom'
  return {project,view:p.get('view')||'new',id:p.get('task'),query:p.get('query'),context:p.get('context')}
}
function Notice({msg}){return msg && <p role="alert" className="error"><CircleAlert size={17}/>{msg}</p>}
function Logo(){return <strong className="logo"><img src="./mark.svg" width="28" height="28" alt=""/>FieldKit</strong>}

function Switcher({project,go}){
  return <nav className="projects" aria-label="项目菜单">{Object.entries(projects).map(([key,p])=>
    <button key={key} aria-label={p.name} onClick={()=>go({project:key})} aria-pressed={project===key}><small>{p.n}</small>{p.name}</button>)}</nav>
}

function Login({project,go,login,expired}){
  const [error,setError]=useState(''), [busy,setBusy]=useState(false)
  const p=projects[project]
  async function enter(e){
    e.preventDefault()
    const creds=Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    try {login(await api('login',creds))}
    catch(err){setError(err.status===401?'账号或密码不正确。':err.message)}
    finally{setBusy(false)}
  }
  return <main className="login">
    <div className="login-head"><Logo/><span className="mono">QIAN JIANG　 / 　WORKSPACE</span></div>
    <div className="gate">
      <div className="cover">
        <img src={'./'+p.image+'-s.webp'} alt=""/>
        <div><span className="mono">{p.n} / {String(Object.keys(projects).length).padStart(2, "0")}　·　{p.title}</span><h1>{p.name}</h1></div>
      </div>
      <Switcher {...{project,go}}/>
      <form onSubmit={enter}>
        <h2>登录工作台</h2>
        <p className="muted">{p.intro}</p>
        <label>账号<input name="username" autoComplete="username" defaultValue="lead" required/></label>
        <label>密码<input name="password" type="password" autoComplete="current-password" required/></label>
        <Notice msg={error || (expired?'登录已过期，请重新登录。':'')}/>
        <button className="primary wide" disabled={busy}>{busy?'登录中…':'进入工作台'} <ArrowRight/></button>
        <div className="hint">lead 负责人　/　editor 编辑　/　reviewer 审核员</div>
      </form>
    </div>
  </main>
}

function NewTask({route,config,go,role}){
  const {project,query,context}=route, p=projects[project]
  const sample={group:p.group,query:p.query,context:p.context,compare:p.compare,scenario:'normal'}
  const empty={query:'',context:'',group:'',compare:'',scenario:'normal'}
  const request=useRef(null)
  const [form,setForm]=useState(query!==null||context!==null?{...empty,query:query??p.query,context:context??''}:sample)
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const props=name=>({name,value:form[name],onChange:e=>setForm({...form,[name]:e.target.value})})
  async function submit(e){
    e.preventDefault()
    if(!form.query.trim()) return setError('请填写'+p.queryLabel)
    setBusy(true);setError('')
    try{
      const body={...form,query:form.query.trim(),project}
      const key=JSON.stringify(body)
      if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()}
      const t=await api('tasks',body,false,request.current.id)
      go({task:t.id})
    }catch(e){setError(e.message)}
    finally{setBusy(false)}
  }
  if(role==='reviewer')return <section><h2>请选择待审核的任务</h2><p>当前账号可以修改、通过或拒绝已有任务。新建任务由编辑或负责人操作。</p><button className="primary" onClick={()=>go({view:'history'})}>查看任务记录 <ArrowRight/></button></section>
  return <form onSubmit={submit} className="form">
    <div className="bar"><h2>{p.title}</h2><div className="tools"><button type="button" disabled={busy} onClick={()=>setForm(empty)}>清空</button><button type="button" disabled={busy} onClick={()=>setForm(sample)}><RotateCcw/>填入示例</button></div></div>
    <p className="hint">{config.mode==='fixture'?'示例可直接运行。离线演示按预设规则生成草稿，不调用付费模型。':'输入将发送给当前模型处理，请勿填写个人隐私或机密信息。'}</p>
    <fieldset disabled={busy}>
      <label>{p.queryLabel}<input required maxLength="300" {...props('query')} placeholder={p.query}/></label>
      <label>{p.contextLabel}<textarea rows={4} {...props('context')} maxLength="3000" placeholder="可选，粘贴需要处理的材料"/></label>
      <details open={!!p.compare}><summary>{p.compareLabel} · 可选查重</summary>
        <textarea aria-label={p.compareLabel} rows={2} {...props('compare')} maxLength="3000" placeholder="贴入要对比的上一份内容"/></details>
      <div className="options">
        <label>资料范围<select {...props('group')}><option value="">全部资料</option>{config.groups[project].map(g=><option key={g}>{g}</option>)}</select></label>
        {config.mode==='fixture'&&<label>运行场景<select {...props('scenario')}>{Object.entries(scenarios).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      </div>
      <Notice msg={error}/>
      <div className="actions"><button className="primary" aria-label={p.action}>{busy?'处理中…':p.action}<ArrowRight/></button>
      <span className="hint" aria-live="polite">{busy?'任务已提交，等待处理结果。':'人工审核通过后才能导出。'}</span></div>
    </fieldset>
  </form>
}

function List({tasks,go,monitor}){
  const [filter,setFilter]=useState('')
  const shown=tasks.filter(t=>!filter || t.status===filter)
  return <section>
    <div className="bar"><h3>{monitor?'单次运行详情':'任务记录'} · {shown.length}</h3>
      <select className="filter" aria-label="按状态筛选" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">全部状态</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></div>
    {!shown.length&&<p className="muted">此范围内还没有任务。</p>}
    {shown.map(t=><div key={t.id} className="record"><button onClick={()=>go({task:t.id})}>
      <span className={'state '+t.status}>{states[t.status]}</span>
      <div><b>{t.query}</b><small>{date(t.created_at)}　·　{scenarios[t.scenario]}　·　v{t.version}</small></div>
      <ArrowUpRight/></button>
      {monitor&&<details><summary>节点耗时与审核记录</summary><Trace task={t}/></details>}
    </div>)}
  </section>
}

function Audit({tick}){
  const [entries,update]=useState(null),[error,setError]=useState('')
  const actions={...nodes,login:'登录',logout:'退出',login_failed:'登录失败',create:'创建任务',export:'导出结果'}
  useEffect(()=>{
    let active=true
    api('audit').then(rows=>{if(active)update(rows)}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[tick])
  return <details className="audit"><summary>全部项目的操作审计 · 最近 200 条</summary>
    <Notice msg={error}/>
    {entries?.map((row,i)=><div className="audit-row" key={i}><b>{row.actor}　·　{actions[row.action]||row.action}</b>
      <small>{date(row.at)}　/　请求 {row.request_id}</small>
      {row.id&&<small>任务 {row.id}</small>}</div>)}
  </details>
}

function Dashboard({route,go,config,role}){
  const {project,view,id}=route,p=projects[project],monitor=view==='monitor'
  const [tasks,setTasks]=useState(null),[metrics,setMetrics]=useState(null)
  const [error,setError]=useState(''),[tick,refresh]=useState(0)
  useEffect(()=>{
    if(id)return
    let active=true, timer
    async function fetchTasks(){
      try{
        const [list,stats]=await Promise.all([api('tasks?project='+project),monitor?api('metrics?project='+project):null])
        if(!active)return
        setTasks(list);setError('');setMetrics(stats)
        if(list.some(t=>t.status==='running')||monitor) timer=setTimeout(fetchTasks,monitor?6000:2200)
      }catch(e){if(active)setError(e.message)}
    }
    fetchTasks()
    return ()=>{active=false;clearTimeout(timer)}
  },[tick,project,monitor,id])
  if(id)return <Task {...{id,project,role,go}}/>
  const queue=tasks?.filter(t=>pending(t.status)||t.status==='paused')
  return <div className="desk">
    <aside className="side">
      <div className="photo"><img src={'./'+p.image+'-s.webp'} alt=""/></div>
      <span className="mono">{p.n} / {String(Object.keys(projects).length).padStart(2, "0")}　·　{config.mode==='fixture'?'离线演示':'模型运行'}</span>
      <h1>{p.name}</h1><p>{p.intro}</p>
      <div className="hint">当前模型　{config.model}</div>
      <div className="shortcuts">
        <button onClick={()=>go({view:'history'})}>待处理 <b>{queue?.length??'—'}</b><ArrowUpRight/></button>
        {queue?.slice(0,3).map(t=><button key={t.id} onClick={()=>go({task:t.id})}><span className={'state '+t.status}>{states[t.status]}</span><span className="truncate">{t.query}</span></button>)}
      </div>
    </aside>
    <div className="primary-pane">
      {error&&<><Notice msg={error}/><button onClick={()=>refresh(tick+1)}>重新加载</button></>}
      {view==='new'?<NewTask {...{route,config,go,role}}/>:<>
        <div className="bar"><h2>{monitor?'运行监控':'历史任务'}</h2><button onClick={()=>refresh(tick+1)}><RotateCcw/>刷新</button></div>
        {metrics&&<Metrics data={metrics}/>}
        {monitor&&role==='lead'&&<Audit tick={tick}/>}
        {tasks ? <List {...{tasks,go,monitor}}/> : !error&&<p>读取中…</p>}
      </>}
    </div>
  </div>
}

function Metrics({data:m}){
  return <>
    <div className="stats">{[
      ['任务总数',m.total],['审核通过',m.approved],['待人工接管',m.manual],
      ['任务错误率',(100*m.error_rate).toFixed(1)+'%'],['P95 延迟',duration(m.p95_ms)],['模型用量',m.tokens+' tokens'],['模型费用',money(m.cost_usd)]
    ].map(([label,value])=><div key={label}><small>{label}</small><b>{value}</b></div>)}</div>
    <p className="hint">按当前项目汇总，每 6 秒更新。任一步骤出错的任务计入错误率。95% 的任务处理用时在 P95 以内，不含人工审核和保存。</p>
  </>
}

function App(){
  const [route,setRoute]=useState(readRoute),[user,setUser]=useState(),[config,setConfig]=useState(null)
  const [error,setError]=useState(''),[expired,setExpired]=useState(false)
  function go(target){
    const params=new URLSearchParams({project:route.project,...target})
    history.pushState({},'',location.pathname+'?'+params)
    setRoute(readRoute());window.scrollTo(0,0)
  }
  useEffect(()=>{
    const pop=()=>setRoute(readRoute())
    const end=()=>{setUser(null);setConfig(null);setExpired(true)}
    window.addEventListener('popstate',pop);window.addEventListener('sessionExpired',end)
    api('me').then(setUser).catch(e=>e.status===401?setUser(null):setError(e.message))
    return ()=>{window.removeEventListener('popstate',pop);window.removeEventListener('sessionExpired',end)}
  },[])
  useEffect(()=>{if(user)api('config').then(setConfig).catch(e=>{if(e.status!==401)setError(e.message)})},[user])
  async function logout(){
    try{await api('logout',{});setExpired(false);setUser(null);setConfig(null)}
    catch(e){if(e.status!==401)setError(e.message)}
  }
  if(error)return <main className="loading"><Notice msg={error}/><button onClick={()=>location.reload()}>重新加载</button></main>
  if(user===null)return <Login project={route.project} {...{go,expired}} login={setUser}/>
  if(!config||!user)return <main className="loading">加载工作台…</main>
  return <>
    <header><div className="wrap"><Logo/>
      <nav aria-label="导航">{[['new','新建任务',Plus],['history','任务记录',History],['monitor','运行监控',Activity]].map(([v,title,Icon])=>
        <button key={v} aria-pressed={(route.id?'history':route.view)===v} onClick={()=>go({view:v})}><Icon/>{title}</button>)}</nav>
      <button onClick={logout} aria-label="退出登录">{user.username} · {roles[user.role]}<LogOut/></button>
    </div></header>
    <main className="wrap">
      <Switcher project={route.project} go={go}/>
      <Dashboard key={JSON.stringify(route)} {...{route,go,config}} role={user.role}/>
    </main>
  </>
}

createRoot(document.getElementById('root')).render(<App/>)
