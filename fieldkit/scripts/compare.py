"""Reproducible paired run against the local model. Input cases are synthetic."""
import json, os, pathlib, time
from fastapi.testclient import TestClient
from api import core,provider
from api.main import app
assert os.getenv("VALIDATION")=="yes" and core.MODE=="live" and core.MODEL=="qwen2.5:1.5b"
assert provider.BASE=="http://host.docker.internal:11434/v1"
samples={
    'newsroom':["本季度，园区数据中心项目获批投资 12 亿元，投运前仍需完成供电接入评估。","园区银行推出小企业顾问热线。周五起在两个网点提供免费咨询，未公布贷款额度。","金融集团负责人表示，2025 年税前利润为 420 万元，去年同期为 400 万元。"],
    'jobatlas':["请结合对账经验设计面试问题。","准备讲解区域销售看板。","面试需要说明如何定位注册流失的原因。"],
}
def run(client,project):
    qs=[i for i in json.loads(pathlib.Path("data",project+".json").read_text())['queries'] if i['expected']][:3]
    cases=[]
    for q,ctx in zip(qs,samples[project],strict=True):
        payload=dict(project=project,query=q["query"],context=ctx,group=q["group"])
        start=time.monotonic()
        r=client.post("/api/tasks",json=payload)
        r.raise_for_status()
        t=r.json()
        ms=round(1000*(time.monotonic()-start))
        cases.append({"payload":payload,"ms":ms,"target":q["expected"],"trace":{k:t[k] for k in ("model","mode","output_format","prompt_version","status","reason","generation_valid","citations","input_tokens","output_tokens","cost_usd","draft","hits","events","attempts")}})
    return cases
assert set(core.PROJECTS) == set(samples)
with TestClient(app, base_url="https://testserver") as client:
    client.post('/api/login',json={"username":"lead","password":os.environ["LEAD_PASSWORD"]}).raise_for_status()
    out={p:run(client,p) for p in samples}
    print(json.dumps(out,ensure_ascii=False))
