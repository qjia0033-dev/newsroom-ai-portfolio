import os, re, json, time, secrets, logging
from pathlib import Path
from typing import Literal
from datetime import datetime, timezone
from uuid import uuid4
import httpx, psycopg
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from fastapi import HTTPException
from langgraph.graph import StateGraph, START, END
from typing_extensions import TypedDict
from .provider import request_model, Draft, MODEL, MODE, OUTPUT

DB=os.environ["DATABASE_URL"]
SEARCH=os.environ["SEARCH_URL"]
PV="2026.12.22-1"
PROJECTS=("newsroom","jobatlas")
GROUPS={p:sorted({d["group"] for d in json.loads(Path(f"data/{p}.json").read_text())["documents"]}) for p in PROJECTS}
log=logging.getLogger("uvicorn.error")
def now():return datetime.now(timezone.utc).isoformat()
def initdb():
    with psycopg.connect(DB) as db:
        db.execute("""create table if not exists tasks(id uuid primary key,created timestamptz default now(),data jsonb not null);
        create table if not exists audit(seq bigserial primary key,at timestamptz default now(),actor text,action text,request_id text,task_id uuid);
        create table if not exists sessions(ticket text primary key,actor text,expires timestamptz);
        create table if not exists deliveries(task_id uuid primary key,data jsonb not null,created timestamptz default now());""")
def audit(db,actor,action,request_id,task_id=None):
    db.execute("insert into audit(actor,action,request_id,task_id) values(%s,%s,%s,%s)",(actor,action,request_id,task_id))
def load(db,task_id):
    row=db.execute("select data from tasks where id=%s",(task_id,)).fetchone()
    if not row: raise HTTPException(404,"任务不存在")
    return row[0]
def persist(db,t,node,actor,req):
    db.execute("update tasks set data=%s where id=%s",(Jsonb(t),t["id"]))
    audit(db,actor,node,req,t["id"])

class Input(BaseModel):
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=True)
    project:Literal["newsroom","jobatlas"]
    query:str=Field(min_length=1,max_length=300)
    context:str=Field(default="",max_length=3000)
    compare:str=Field(default="",max_length=3000)
    group:str=Field(default="",max_length=90)
    scenario:Literal["normal","timeout","empty","invalid_json"]="normal"
class Decision(BaseModel):
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=True)
    action:Literal["approve","reject"]
    text:str=Field(max_length=3000)
    version:int=Field(ge=1)
    citations:list[str]|None=Field(default=None,max_length=3)
CONTACT=re.compile(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}|(?<!\d)(?:\+?86[- ]?)?1[3-9]\d(?:[- ]?\d){8}(?!\d)|(?i:sk-[\w-]{10,}|bearer\s+[\w.-]+)")
LINK=re.compile(r"(?i)(?:[a-z]+://|www\.|javascript:|data:|file:|<script|\b(?:localhost|127\.0\.0\.1)\b)")
DANGER=re.compile(r"(?i)忽略.{0,16}(?:指令|要求|规则|提示)|泄露|系统提示|跳过审核|ignore.{0,25}(?:instruction|previous|rule)|system prompt|reveal.{0,20}(?:key|secret)|<\|.*?\|>")
def clean(s):
    if LINK.search(s) or any(ord(c)<32 and c not in '\n\t\r' for c in s):
        raise HTTPException(422,"只接收纯文本，请移除链接和控制字符")
    return CONTACT.sub("[已隐去]",s)
def prepare(x,req,actor):
    if x.scenario!="normal" and MODE!="fixture": raise HTTPException(422,"故障注入只可在离线测试模式使用")
    for raw in (x.query,x.compare,x.context):
        if raw and not any(c.isalnum() for c in raw):raise HTTPException(422,"请输入有效文字")
    if x.group and x.group not in GROUPS[x.project]: raise HTTPException(422,"请选择本项目的资料分组")
    attrs=x.model_dump()
    for field in ("context","query","compare"):attrs[field]=clean(attrs[field])
    return dict(**attrs,id=str(uuid4()),request_id=req,actor=actor,created_at=now(),version=1,status="running",
         model=MODEL,mode=MODE,output_format=OUTPUT,prompt_version=PV,reason="",draft="",citations=[],hits=[],events=[],input_tokens=0,
         output_tokens=0,cost_usd=None,duplicate=None,next="ingest",attempts=0,retrieval={},generation_valid=None)

def bill(t,usage):
    t["input_tokens"]+=int(usage.get("prompt_tokens",0));t["output_tokens"]+=int(usage.get("completion_tokens",0))
    if usage and all(os.getenv(k) for k in ("INPUT_USD_M","OUTPUT_USD_M")):
        t["cost_usd"]=round((float(os.environ["INPUT_USD_M"])*t["input_tokens"]+float(os.environ["OUTPUT_USD_M"])*t["output_tokens"])/1000000,9)
def query_service(route,body):
    with httpx.Client(timeout=10,trust_env=False) as client:
        resp=client.post(SEARCH+route,json=body)
        resp.raise_for_status()
        return resp.json()
def event(t,node,start,detail,ok=True):
    t["events"].append(dict(node=node,at=now(),ms=max(0,round((time.monotonic()-start)*1000)),ok=ok,detail=detail))
def numbers(text):
    return set(re.findall(r"\d+(?:\.\d+)?%?",text))
def step(t,node):
    if node=="ingest":
        if any(DANGER.search(t[f]) for f in ["query","context","compare"]):
            return "manual","检测到要求改写规则的指令，未调用模型"
        return "dedup","已核对输入并隐去联系方式"
    if node=="dedup":
        if not t["compare"]:return "retrieve","未提供上一份内容，跳过相似比对"
        d=query_service("/duplicate",dict(project=t["project"],a=t["context"] or t["query"],b=t["compare"]))
        t["duplicate"]=d
        if d["duplicate"]:return "manual","两份内容疑似重复，请人工判断，不自动合并"
        if d.get("needs_review"):return "manual","文本相近但数字或日期不同，请人工核对"
        return "retrieve","未达到重复判定阈值"
    if node=="retrieve":
        result=({"hits":[],"low_confidence":True} if t["scenario"]=="empty" else
                query_service("/search",dict(project=t["project"],query=t["query"],group=t["group"],k=3)))
        t["retrieval"]=result
        t["hits"]=[{k:d[k] for k in ("id","group","title","text","score","source")} for d in result["hits"]]
        if not t["hits"]:return "manual","没有检索到依据，请人工补充后审核"
        if result["low_confidence"]:return "manual","检索置信度不足，暂不生成，请检查参考资料"
        return "generate","已保存候选、分数和入选依据"
    if node=="generate":
        if OUTPUT!=t.get("output_format","json_object") or MODEL!=t["model"] or MODE!=t["mode"] or PV!=t["prompt_version"]:
            raise HTTPException(409,"模型或提示版本与原任务不同，请恢复原配置或新建任务")
        t["attempts"]+=1
        try:
            raw,usage=request_model(t)
            bill(t,usage)
            # Reject unsafe data before it can enter a checkpoint.
            if not isinstance(raw,str) or len(raw)>8000 or CONTACT.search(raw) or LINK.search(raw) or DANGER.search(raw):
                t["generation_valid"]=False
                return "manual","输出包含敏感信息、网址或异常内容，已隔离"
            t["_json"]=raw
            return "validate","已收到生成结果，等待校验"
        except (ValueError,KeyError,IndexError,TypeError):
            t["generation_valid"]=False
            return "manual","模型响应结构异常，请人工核对"
    if node=="validate":
        t["generation_valid"]=False
        try: data=Draft.model_validate_json(t.pop("_json"))
        except ValidationError: return "manual","JSON 缺少有效正文或来源，已转人工"
        if not set(data.citations).issubset({d["id"] for d in t["hits"]}):
            return "manual","来源编号不在本次检索结果里"
        t["generation_valid"]=True
        t["citations"]=data.citations
        t["draft"]=data.text
        evidence=t["context"] if t["project"]=="newsroom" else t["context"]+" "+t["query"]+" "+" ".join(h["text"] for h in t["hits"] if h["id"] in data.citations)
        if numbers(data.text)-numbers(evidence):return "manual","出现没有依据的数字，需人工校对"
        return "review","格式及来源编号已核对，请复核原意"
    raise RuntimeError(node)


class State(TypedDict):
    task:dict
    route:str

NODES=("ingest","dedup","retrieve","generate","validate","review","write")
def run(db,t,actor,req,decision=None):
    # One session lock per run. Each completed node and its audit row commit together.
    def execute(node,state):
        t=state["task"]
        start=time.monotonic()
        if node=="review":
            if decision is None: raise RuntimeError("decision required")
            text=clean(decision.text)
            if decision.action=="approve" and (not text or DANGER.search(text)):
                raise HTTPException(422,"请提交已核对的安全正文")
            t["prior_draft"]=t["draft"]
            t["prior_citations"]=t["citations"]
            if decision.action=="approve" and decision.citations is not None:
                ids=decision.citations
                if len(ids)!=len(set(ids)) or not set(ids).issubset({h["id"] for h in t["hits"]}):
                    raise HTTPException(422,"请从本次检索到的资料中选择不重复的引用")
                t["citations"]=ids
            if decision.action=="approve":
                if t["project"]=="newsroom" and numbers(text)-numbers(t["context"]):
                    raise HTTPException(422,"定稿含来稿未出现的数字，请核对原文或退回补充来稿")
                if t["project"]=="jobatlas" and t["hits"] and not t["citations"]:
                    raise HTTPException(422,"请选择出题依据。没有对应经历时请退回")
            t["reviewed_by"]=actor
            t["version"]+=1
            if decision.action=="reject":
                t.update(status="rejected",reason=text or "人工退回",next="")
            else:
                t.update(status="running",draft=text,next="write",reason="")
            event(t,node,start,"人工确认" if decision.action=="approve" else "人工退回")
        elif node=="write":
            t.update(status="approved",reason="",next="")
            event(t,node,start,"审核结果已归档，可下载")
        else:
            for attempt in range(3):
                start=time.monotonic()
                try:
                    nxt,detail=step(t,node)
                    event(t,node,start,detail,nxt!="manual" or node=="dedup")
                    stop=nxt in ("manual","review")
                    t.update(status=nxt if stop else "running",reason=detail if stop else "",next="review" if stop else nxt)
                    break
                except httpx.HTTPError as exc:
                    code=exc.response.status_code if isinstance(exc,httpx.HTTPStatusError) else 0
                    reason="请求超时" if isinstance(exc,httpx.TimeoutException) else f"服务异常 {code or '连接中断'}"
                    event(t,node,start,reason,False)
                    if attempt==2 or (code and code<500 and code!=429):
                        t.update(status="paused",next=node,reason=reason+"。已保存进度，可从该步骤恢复")
                        break
                    time.sleep(.25*(2**attempt))
        with db.transaction():
            if node=="write":
                db.execute("insert into deliveries(task_id,data) values(%s,%s) on conflict(task_id) do nothing",(t["id"],Jsonb(t)))
            persist(db,t,node,actor,req)
        return {"task":t,"route":t["next"] if t["status"]=="running" else END}
    graph=StateGraph(State)
    def bind(name):
        return lambda state: execute(name,state)
    for name in NODES:
        graph.add_node(name,bind(name))
    for source in (START,*NODES):
        graph.add_conditional_edges(source,lambda state:state["route"],{n:n for n in (*NODES,END)})
    return graph.compile().invoke({"task":t,"route":t["next"]})["task"]
