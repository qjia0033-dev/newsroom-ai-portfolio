export const projects = {
  newsroom: {
    name: 'Newsroom AI', image: 'news', n: '01', title: '新闻初稿',
    intro: '从来稿提炼标题与导语。范文只供参考写法，事实以原稿为准。',
    queryLabel: '希望参考哪类报道', query: '数据中心获批投资额和电力条件怎么写',
    group: '行业报道', contextLabel: '编辑收到的来稿',
    context: '【模拟来稿】本季度，园区数据中心项目获批投资 12 亿元。园区表示，项目投运前还需完成供电接入评估。',
    compareLabel: '上一版报道', compare: '',
    action: '写初稿', draft: '标题与导语', review: '对照原文，检查获批投资与实际到位资金有没有被混淆。',
    evidence: '写作风格参考', result: '确认标题与导语'
  },
  jobatlas: {
    name: 'JobAtlas', image: 'job', n: '02', title: '面试准备',
    intro: '从简历找出对应经历，围绕岗位要求生成一道面试题和追问。',
    queryLabel: '岗位要求', query: '掌握 SQL 并能统计各渠道成交金额',
    group: '数据分析师', contextLabel: '面试练习方向',
    context: '希望练习如何解释按周、按渠道汇总成交金额的过程。请追问我如何核对统计结果。',
    compareLabel: '上一次练习内容', compare: '',
    action: '生成面试题', draft: '面试题与追问', review: '对照原句，检查问题是否围绕岗位要求，有没有把未做过的工作写进题目。',
    evidence: '可引用的经历', result: '确认面试题与追问'
  }
}
export const roles = {editor:'编辑', reviewer:'审核员', lead:'负责人'}
export const states = {running:'运行中',paused:'已暂停',manual:'待人工接管',review:'待审核',approved:'已通过',rejected:'已拒绝'}
export const scenarios = {normal:'正常运行', timeout:'模拟超时', invalid_json:'模拟输出格式错误', empty:'模拟无匹配资料'}
export const pending = s => ['manual','review'].includes(s)
export const duration = ms => ms >= 1000 ? (ms/1000).toFixed(2)+' 秒' : ms+' ms'
export const money = n => n == null ? '未计费' : '$'+Number(n).toFixed(6)
export const date = value => new Date(value).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
export async function api(path, body, download = false, key){
  const res=await fetch('/api/'+path, body === undefined ?
    {cache:'no-store'} : {method:'POST',headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)})
  if(!res.ok){
    if(res.status === 401 && path !== 'login' && path !== 'me') window.dispatchEvent(new Event('sessionExpired'))
    const error=await res.json().catch(()=>null)
    const detail=typeof error?.detail==='string' ? error.detail : '请求未完成，请检查输入后重试（'+res.status+'）'
    throw Object.assign(new Error(detail),{status:res.status})
  }
  return download ? res.blob() : res.status===204 ? null : res.json()
}
