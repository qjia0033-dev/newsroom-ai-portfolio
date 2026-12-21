"""Launched twice by scripts/restart.sh. PostgreSQL is the only task store."""
import hashlib
import json
import os
from pathlib import Path
import socket
import sys
from datetime import datetime, timezone

from fastapi.testclient import TestClient
import psycopg

from api import core
from api.main import app

if (not __debug__ or core.MODE != "fixture" or os.environ["VALIDATION"] != "yes"
        or os.getenv("MODEL_KEY") or core.SEARCH != "http://retrieval:8001"):
    raise RuntimeError("requires isolated Compose validation with fixture mode and assertions")

SOURCE_HASH = hashlib.sha256(b"".join(
    Path("api", n).read_bytes() for n in ["main.py", "core.py", "provider.py"]
)).hexdigest()
if SOURCE_HASH != os.environ["LOCAL_API_HASH"]:
    raise RuntimeError("API image differs from the checkout. Build a matching API image first.")

HOST = socket.gethostname()
CASES = {
    "newsroom": ("数据中心获批投资额和电力条件怎么写", "行业报道", "园区本季度获批 12 亿元，投运待供电评估。", "n01"),
    "jobatlas": ("掌握 SQL 并能统计各渠道成交金额", "数据分析师", "面试前准备自我介绍。", "j01"),
}
START = ["ingest", "dedup", "retrieve"]
PAUSED = START + ["generate"] * 3


def fingerprint(row):
    return hashlib.sha256(json.dumps(row, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def fetch_pg(task_id):
    # A fresh connection observes committed results only.
    with psycopg.connect(core.DB) as db:
        saved = core.load(db, task_id)
        actions = db.execute(
            "SELECT action,request_id FROM audit WHERE task_id=%s ORDER BY seq",
            (task_id,)).fetchall()
        assert not db.execute("SELECT 1 FROM deliveries WHERE task_id=%s", (task_id,)).fetchone()
    return saved, actions


def check_checkpoint(project, task, actions):
    assert task["project"] == project and task["mode"] == "fixture"
    assert (task["status"], task["next"], task["attempts"]) == ("paused", "generate", 3)
    assert task["duplicate"] and not task["duplicate"]["needs_review"]
    assert task["retrieval"]["candidates"] and task["hits"][0]["id"] == CASES[project][3]
    assert not task["draft"] and not task["citations"]
    assert [e["node"] for e in task["events"]] == PAUSED
    assert [e["ok"] for e in task["events"]] == [True]*3 + [False]*3
    assert all(e["detail"] == "请求超时" for e in task["events"][-3:])
    assert [a for a, _ in actions] == ["create", *START, "generate"]
    assert {request for _, request in actions} == {task["request_id"]}


def pause(client):
    proof = {"container": HOST, "checks": {}}
    for project, (query, group, context, _) in CASES.items():
        answer = client.post("/api/tasks", json={
            "project": project, "query": query, "group": group, "context": context,
            "compare": "城市图书馆发布下月读书会安排。", "scenario": "timeout"})
        assert answer.status_code == 200, (project, answer.status_code)
        task = answer.json()
        stored, actions = fetch_pg(task["id"])
        assert stored == task
        check_checkpoint(project, stored, actions)
        # The next process receives only identifiers and integrity digests, never task data.
        proof["checks"][project] = [task["id"], fingerprint([stored, actions])]
    return json.dumps(proof)


def resume(client):
    proof = json.loads(os.environ["RESTART_PROOF"])
    assert HOST != proof["container"]
    assert set(proof["checks"]) == set(CASES)
    assert set(core.PROJECTS) == set(CASES)
    rows = []
    for project in CASES:
        task_id, prior_digest = proof["checks"][project]
        before, audit = fetch_pg(task_id)
        assert fingerprint([before, audit]) == prior_digest
        check_checkpoint(project, before, audit)
        path = "/api/tasks/" + task_id
        assert client.get(path).json() == before
        answer = client.post(path + "/resume", json={})
        assert answer.status_code == 200, (project, answer.status_code)
        after, records = fetch_pg(task_id)
        assert after == answer.json()
        assert (after["status"], after["next"], after["attempts"]) == ("review", "review", 4)
        assert after["generation_valid"] and after["draft"] and after["citations"] == [CASES[project][3]]
        assert after["events"][:-2] == before["events"]
        assert [e["node"] for e in after["events"]] == PAUSED + ["generate", "validate"]
        assert all(e["ok"] for e in after["events"][-2:])
        for key in ("id", "project", "request_id", "duplicate", "retrieval", "hits"):
            assert after[key] == before[key]
        req = answer.headers["X-Request-ID"]
        assert req != before["request_id"]
        assert records == audit + [("generate", req), ("validate", req)]
        assert client.post(path + "/resume", json={}).status_code == 409
        assert client.get(path + "/export").status_code == 409
        assert fetch_pg(task_id) == (after, records)
        rows.append(f"|{project}|暂停，3 次|待审核，4 次|0|")
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    return "\n".join([
        "# 换进程后能否接着工作", "",
        f"{now}，{len(rows)} 项通过，0 项失败。", "",
        f"独立项目 `qj-desk-restart` 使用 PostgreSQL 16 和本地检索。第一个容器"
        "完成输入检查、查重和检索后，模拟连续三次模型超时，保存暂停任务并退出。"
        f"停止该项目的检索服务后，新容器从数据库读回任务。"
        "两次运行之间只传递容器编号、任务编号和校验摘要。", "",
        "|项目|退出前|恢复后|前面步骤重跑次数|",
        "|---|---|---|---:|", *rows, "",
        "新进程只增加一次生成和一次结果检查。核对了两次运行的数据库记录和操作日志，原来的检索结果保持不变。"
        "重复点恢复被拒绝，尚未审核的结果不能导出。", "",
        "测试使用真实数据库、检索服务和应用进程，模型超时与第四次返回由测试程序模拟。"
        "测试覆盖已保存暂停任务的恢复，未测试数据库断电或写入中途崩溃。", "",
        "在 FieldKit 根目录准备好本地镜像和配置后，运行 `sh scripts/restart.sh`。"
        "脚本更新本报告并停止独立测试服务，保留专用数据库卷。", "",
        f"测试时的 API 源码摘要为 `{SOURCE_HASH}`。"
    ])


if __name__ == "__main__":
    with TestClient(app, base_url="https://testserver") as client:
        login = client.post("/api/login", json={"username": "editor",
                                                 "password": os.environ["EDITOR_PASSWORD"]})
        assert login.status_code == 200
        output = {"pause": pause, "resume": resume}[sys.argv[1]](client)
        assert client.post("/api/logout", json={}).status_code == 200
    print(output)
