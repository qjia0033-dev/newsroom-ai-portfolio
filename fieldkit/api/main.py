from contextlib import asynccontextmanager
from uuid import UUID
from hashlib import sha256
from fastapi import FastAPI, Request, Response, Depends
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from .core import *
from pydantic import BaseModel

users={u:os.environ[u.upper()+"_PASSWORD"] for u in ("lead","editor","reviewer")}
if min(map(len,users.values()))<14 or len(set(users.values()))!=3:raise RuntimeError("请为角色分别设置随机密码")

@asynccontextmanager
async def lifespan(app):
    initdb()
    yield
app=FastAPI(lifespan=lifespan,docs_url=None,redoc_url=None,openapi_url=None)

@app.middleware("http")
async def trace(request,call_next):
    req=request.state.req=uuid4().hex
    if request.method=="POST" and request.headers.get("content-type","").split(";")[0]!="application/json":
        return JSONResponse({"detail":"只接受 JSON"},415)
    response=await call_next(request)
    response.headers["X-Request-ID"]=req
    response.headers["Cache-Control"]="no-store"
    log.info("rid=%s status=%s",req,response.status_code)
    return response
@app.exception_handler(RequestValidationError)
async def invalid(request,error):return JSONResponse({"detail":"字段无效或输入过长，请检查内容"},422)
class Login(BaseModel):
    username:str=Field(max_length=32)
    password:str=Field(max_length=256)
def tag(s):return sha256(s.encode()).hexdigest()
def actor(request:Request):
    ticket=tag(request.cookies.get("qj_access",""))
    with psycopg.connect(DB) as db:
        row=db.execute("select actor from sessions where ticket=%s and expires>now()",(ticket,)).fetchone()
    if not row:raise HTTPException(401,"请先登录")
    return row[0]
def allow(user,*roles):
    if user not in roles and user!="lead":raise HTTPException(403,"当前角色无权操作")
def userinfo(u):return {"username":u,"role":u}
@app.get("/api/health")
def health():
    with psycopg.connect(DB) as db:db.execute("select 1")
    return {"ok":True}
@app.post("/api/login")
def login(x:Login,request:Request,response:Response):
    ok=x.username in users and secrets.compare_digest(users[x.username].encode(),x.password.encode())
    with psycopg.connect(DB) as db:
        db.execute("delete from sessions where expires<=now()")
        audit(db,x.username if ok else "anonymous","login" if ok else "login_failed",request.state.req)
        if ok:
            ticket=secrets.token_urlsafe(32)
            db.execute("insert into sessions values(%s,%s,now()+interval '8 hours')",(tag(ticket),x.username))
    if not ok:raise HTTPException(401,"登录信息不匹配")
    response.set_cookie("qj_access",ticket,httponly=True,samesite="strict",max_age=28800,secure=os.environ.get("HTTPS_ONLY")=="1",path="/api")
    return userinfo(x.username)
@app.get("/api/me")
def me(user=Depends(actor)):return userinfo(user)
@app.post("/api/logout")
def logout(request:Request,response:Response,user=Depends(actor)):
    with psycopg.connect(DB) as db:
        db.execute("delete from sessions where ticket=%s",(tag(request.cookies["qj_access"]),))
        audit(db,user,"logout",request.state.req)
    response.delete_cookie("qj_access",path="/api")
    return {"ok":True}
@app.get("/api/config")
def config(user=Depends(actor)):return {"mode":MODE,"model":MODEL,"groups":GROUPS}
def visible(t):return {k:v for k,v in t.items() if k!="_json"}
def lock(db,tid):
    if not db.execute("select pg_try_advisory_lock(hashtextextended(%s,0))",(str(tid),)).fetchone()[0]:
        raise HTTPException(409,"已有操作正在执行，请稍后重新打开")
@app.post("/api/tasks")
def create(x:Input,request:Request,user=Depends(actor)):
    allow(user,"editor")
    req=request.state.req
    t=prepare(x,req,user)
    key=request.headers.get("Idempotency-Key")
    with psycopg.connect(DB,autocommit=True) as db:
        if key:
            if len(key)>128:raise HTTPException(422,"请求编号过长")
            t["id"]=str(UUID(hex=tag(user+"|"+key)[:32]))
        lock(db,t["id"])
        with db.transaction():
            row=db.execute("insert into tasks (id,data) values(%s,%s) on conflict(id) do nothing returning id",(t["id"],Jsonb(t))).fetchone()
            if not row:
                current=load(db,t["id"])
                if any(current[k]!=t[k] for k in x.model_dump()):raise HTTPException(409,"请求编号已用于另一份内容")
                return visible(current)
            audit(db,user,"create",req,t["id"])
        return visible(run(db,t,user,req))

@app.get("/api/tasks")
def history(project:Literal["newsroom","jobatlas"],user=Depends(actor)):
    with psycopg.connect(DB) as db:
        return [visible(r[0]) for r in db.execute("select data from tasks where data->>'project'=%s order by created desc limit 100",(project,))]
@app.get("/api/tasks/{tid}")
def read(tid:UUID,user=Depends(actor)):
    with psycopg.connect(DB) as db:return visible(load(db,tid))
@app.post("/api/tasks/{tid}/resume")
def resume(tid:UUID,request:Request,user=Depends(actor)):
    allow(user,"editor")
    with psycopg.connect(DB,autocommit=True) as db:
        lock(db,tid)
        t=load(db,tid)
        if t["status"] not in ("paused","running"):raise HTTPException(409,"该任务无需恢复")
        if t["next"]=="write" and user!="lead":raise HTTPException(403,"需负责人恢复已批准的写入")
        t.update(status="running",reason="")
        return visible(run(db,t,user,request.state.req))
@app.post("/api/tasks/{tid}/review")
def review(tid:UUID,d:Decision,request:Request,user=Depends(actor)):
    allow(user,"reviewer")
    with psycopg.connect(DB,autocommit=True) as db:
        lock(db,tid)
        t=load(db,tid)
        if t["status"] not in ("manual","review") or d.version!=t["version"]:
            raise HTTPException(409,"审核版本已变化，请重新打开")
        return visible(run(db,t,user,request.state.req,d))
@app.get("/api/tasks/{tid}/export")
def export(tid:UUID,request:Request,user=Depends(actor)):
    with psycopg.connect(DB) as db:
        delivery=db.execute("select data from deliveries where task_id=%s",(tid,)).fetchone()
        if not delivery:raise HTTPException(409,"尚未批准")
        audit(db,user,"export",request.state.req,tid)
        return JSONResponse(delivery[0],headers={"Content-Disposition":f'attachment; filename="{tid}.json"'})
@app.get("/api/audit")
def audit_log(user=Depends(actor)):
    allow(user)
    with psycopg.connect(DB) as db:
        return [dict(zip(["at","actor","action","request_id","id"],row)) for row in db.execute("select at,actor,action,request_id,task_id from audit order by seq desc limit 200")]
@app.get("/api/metrics")
def metrics(project:Literal["newsroom","jobatlas"],user=Depends(actor)):
    with psycopg.connect(DB) as db:
        rows=db.execute("""with m as (select data, (select sum((v->>'ms')::int) from jsonb_array_elements(data->'events') v where v->>'node' not in ('review','write')) ms from tasks where data->>'project'=%s)
            select count(*),count(*) filter(where data->>'status'='approved'),
            count(*) filter(where data->>'status'='manual'),
            count(*) filter(where data->'events' @> '[{"ok":false}]'),
            coalesce(sum((data->>'input_tokens')::int+(data->>'output_tokens')::int),0),sum((data->>'cost_usd')::float),
            coalesce(percentile_disc(0.95) within group(order by ms),0) from m""",(project,)).fetchone()
    total,approved,manual,errors,tokens,cost,ms=rows
    return dict(total=total,approved=approved,manual=manual,error_rate=errors/total if total else 0,tokens=tokens,cost_usd=cost,p95_ms=ms)
