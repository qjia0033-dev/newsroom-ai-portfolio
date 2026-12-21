"""Standalone, loopback-only BGE-M3 experiment. Never loaded by the search API."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
from http.client import HTTPConnection
import json
from pathlib import Path
import time

import numpy as np
from sklearn.metrics import roc_auc_score

from .engine import DATA, PROJECTS, Index, load_docs, scalar
from .evaluate import Question, measures, review

ROOT = Path(__file__).parent
MODEL = "bge-m3:latest"
OUTPUT = ROOT / "embedding-results.json"
METHODS = ("tfidf", "lsa", "bge-m3")
LEVELS = (0.5, 0.6, 0.7, 0.8)
BATCH = 4


def local_api(route, body=None):
    # Direct loopback socket. No redirect handling, external URL, model pull or shutdown.
    conn = HTTPConnection("127.0.0.1", 11434, timeout=90)
    try:
        payload = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
        conn.request("POST" if payload is not None else "GET", route, body=payload,
                     headers={"Content-Type": "application/json"})
        resp = conn.getresponse()
        if resp.status != 200:
            raise RuntimeError(f"local Ollama {route} returned HTTP {resp.status}")
        return json.loads(resp.read())
    finally:
        conn.close()


def model_digest():
    for m in local_api("/api/tags")["models"]:
        if m["name"] == MODEL:
            return m["digest"]
    raise RuntimeError(f"{MODEL} is not installed locally. No download attempted.")


def encode(texts):
    rows = []
    for offset in range(0, len(texts), BATCH):
        batch = texts[offset:offset+BATCH]
        response = local_api("/api/embed", {"model": MODEL, "input": batch, "truncate": False})
        if response["model"] != MODEL or len(response["embeddings"]) != len(batch):
            raise RuntimeError("unexpected model or incomplete embedding batch")
        rows.extend(response["embeddings"])
        time.sleep(0.4)
    arr = np.asarray(rows, dtype=np.float64)
    if arr.ndim != 2 or not np.isfinite(arr).all() or np.any(np.linalg.norm(arr, axis=1) == 0):
        raise ValueError("invalid model output")
    return arr / np.linalg.norm(arr, axis=1, keepdims=True)


def fetch_project(name):
    file = DATA / f"{name}.json"
    payload = file.read_bytes()
    docs = load_docs(name)
    questions = [Question.model_validate(q) for q in json.loads(payload)["queries"]]
    digest = hashlib.sha256(payload).hexdigest()
    return docs, questions, digest


def run_project(name):
    docs, questions, digest = fetch_project(name)
    index = Index(docs)
    vectors = encode([d.title + "\n" + d.text for d in docs] + [q.query for q in questions])
    scores = vectors[len(docs):] @ vectors[:len(docs)].T
    queries = []
    for q, values in zip(questions, scores, strict=True):
        predictions = {}
        for mode in ("tfidf", "lsa"):
            hits = index.search(q.query, q.group, k=5, mode=mode).hits
            predictions[mode] = [{"id": h["id"], "score": h["score"]} for h in hits]
        ranked = sorted(((d.id, x) for d, x in zip(docs, values, strict=True)
                         if (not q.group or q.group == d.group) and x > 1e-12),
                        key=lambda pair: (-pair[1], pair[0]))
        predictions["bge-m3"] = [{"id": i, "score": scalar(s)} for i, s in ranked[:5]]
        queries.append({**q.model_dump(), "predictions": predictions})
    return {"project": name, "dataset_sha256": digest, "documents": len(docs),
            "dimension": vectors.shape[1], "queries": queries}


def summary(queries):
    out = {}
    for method in METHODS:
        rows = []
        for q in queries:
            hits = q["predictions"][method]
            rows.append({"expected": q["expected"], "ids": [x["id"] for x in hits],
                         "score": hits[0]["score"] if hits else 0.0})
        metrics = measures(rows)
        metrics["first_correct"] = sum(bool(r["ids"]) and r["ids"][0] in r["expected"] for r in rows)
        metrics["answerability_auc"] = scalar(roc_auc_score(
            [bool(r["expected"]) for r in rows], [r["score"] for r in rows]))
        if method == "bge-m3":
            metrics["thresholds"] = [review(rows, level) for level in LEVELS]
        out[method] = metrics
    return out


def validate(result):
    original = json.loads((ROOT / "results.json").read_text())
    assert [p["project"] for p in result["projects"]] == list(PROJECTS)
    for p in result["projects"]:
        docs, questions, digest = fetch_project(p["project"])
        baseline = next(b for b in original if b["project"] == p["project"])
        assert p["dataset_sha256"] == digest == baseline["dataset_sha256"]
        assert len(docs) == p["documents"]
        assert p["summary"] == summary(p["queries"])
        for q, row in zip(questions, p["queries"], strict=True):
            assert all(row[key] == val for key, val in q.model_dump().items())
            eligible = {d.id for d in docs if not q.group or q.group == d.group}
            for method in METHODS:
                pred = row["predictions"][method]
                assert len(pred) <= 5 and len({h["id"] for h in pred}) == len(pred)
                assert all(h["id"] in eligible and 0 <= h["score"] <= 1 for h in pred)
                assert all(a["score"] >= b["score"] for a, b in zip(pred, pred[1:]))
        for method in METHODS[:2]:
            comparison = next(r for r in baseline["ranking"] if r["split"] == "whole"
                              and r["mode"] == method and r["scoped"])
            for actual, case in zip(p["queries"], comparison["cases"], strict=True):
                assert case["query"] == actual["query"]
                assert case["ids"] == [h["id"] for h in actual["predictions"][method]]
    all_questions = [q for p in result["projects"] for q in p["queries"]]
    assert len(all_questions) == 77 and sum(p["documents"] for p in result["projects"]) == 49
    assert result["summary"] == summary(all_questions)


def render(result):
    lines = ["# 实测三种向量检索", "",
             "固定 [49 份资料](../data/README.md) 与 77 个问题。三种方法都用完整标题和正文，只在指定项目和分组内按余弦相似度排序。"
             "本次单独评估向量模型，不叠加关键词、融合、重排或线上拦截规则。",
             "", "|项目|方法|首项正确|前三召回|前五召回|MRR@5|无答案却有候选|",
             "|---|---|---:|---:|---:|---:|---:|"]
    for group in [{"project": "合计", "summary": result["summary"]}] + result["projects"]:
        for mode, m in group["summary"].items():
            lines.append(f"|{group['project']}|{mode}|{m['first_correct']}/{m['positive']}|"
                         f"{m['recall@3']:.3f}|{m['recall@5']:.3f}|{m['mrr@5']:.3f}|"
                         f"{m['negative_with_hits']}/{m['negative']}|")
    jobs = next(p for p in result["projects"] if p["project"] == "jobatlas")
    job_docs = load_docs("jobatlas")
    counts = {sum(not q["group"] or q["group"] == d.group for d in job_docs)
              for q in jobs["queries"]}
    pool_sizes = "、".join(str(n) for n in sorted(counts))
    jm = jobs["summary"]["bge-m3"]
    lines += ["", f"求职项目在同一份模拟简历内检索，候选池大小为 {pool_sizes} 段。"
              f"BGE‑M3 首位选对 {jm['first_correct']}/{jm['positive']} 条，"
              f"同时给 {jm['negative_with_hits']}/{jm['negative']} 条没有对应经历的要求返回了候选。",
              "", "### 没有依据时能否停下", "",
              "58 条有依据的问题计算召回与首个正确答案的倒数排名。另 19 条没有依据。"
              "返回候选不代表答对。下面只调整 BGE‑M3 的首项相似度下限，分数低于下限转人工。", "",
              "|下限|正确放行|有答案但首项错|有答案转人工|无答案转人工|无答案误放|",
              "|---|---:|---:|---:|---:|---:|"]
    for r in result["summary"]["bge-m3"]["thresholds"]:
        lines.append(f"|{r['threshold']}|{r['correct']}|{r['wrong']}|{r['held_positive']}|"
                     f"{r['held_negative']}|{r['wrong_negative']}|")
    lines.extend(["", "### 逐条回看", ""])
    questions = [q for p in result["projects"] for q in p["queries"]]
    def first(row, method):
        hits = row["predictions"][method]
        return hits[0]["id"] if hits else "无结果"
    improved = [q for q in questions if first(q, "lsa") not in q["expected"]
                and first(q, "bge-m3") in q["expected"]]
    worse = [q for q in questions if first(q, "lsa") in q["expected"]
             and first(q, "bge-m3") not in q["expected"]]
    lines.append(f"在有依据的问题里，相对 LSA，BGE‑M3 将 {len(improved)} 条首项改对，"
                 f"同时有 {len(worse)} 条原先正确的首项变错。")
    for label, cases in (("改对", improved), ("变错", worse)):
        for q in cases[:1]:
            lines.append(f"- {label}的例子是「{q['query']}」。预期 {', '.join(q['expected'])}，"
                         f"LSA 的结果为「{first(q,'lsa')}」，BGE‑M3 排名首位为 {first(q,'bge-m3')}。")
    top = max((q for q in questions if not q["expected"] and q["predictions"]["bge-m3"]),
              key=lambda q: q["predictions"]["bge-m3"][0]["score"])
    hit = top["predictions"]["bge-m3"][0]
    lines += [f"- 「{top['query']}」缺少回答依据，BGE‑M3 仍把 {hit['id']} 排在第一位，得分 {hit['score']:.3f}。"
              + ("n03 只解释了写作时要标明利润口径和年份，没有给出金额。" if hit["id"] == "n03" else ""), "",
              f"本机 Ollama {result['ollama']}，模型 {MODEL}，{result['projects'][0]['dimension']} 维。"
              "开发样本只用于离线复查，不代表业务成效，未改运行中的检索服务。",
              "", "[逐条排名、分数和模型摘要](embedding-results.json)。运行 "
              "`python -m retrieval.evaluate_embeddings --verify` 可在不调用模型的情况下检查数据、两组基线和统计。"
              "移除 `--verify` 需本机 Ollama 已加载或安装该模型，脚本不下载模型。"]
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true")
    if parser.parse_args().verify:
        result = json.loads(OUTPUT.read_text())
        validate(result)
        assert (ROOT / "EMBEDDINGS.md").read_text() == render(result)
        print("Verified 2 datasets, 77 queries, 231 ranked lists.")
        return
    digest = model_digest()
    result = {"model": MODEL, "digest": digest, "ollama": local_api("/api/version")["version"],
              "started": datetime.now(timezone.utc).isoformat(), "projects": []}
    for p in PROJECTS:
        record = run_project(p)
        record["summary"] = summary(record["queries"])
        result["projects"].append(record)
        print(p, record["summary"]["bge-m3"]["first_correct"], flush=True)
    if digest != model_digest():
        raise RuntimeError("model changed during experiment")
    result["summary"] = summary([q for p in result["projects"] for q in p["queries"]])
    validate(result)
    markdown = render(result)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2) + "\n")
    (ROOT / "EMBEDDINGS.md").write_text(markdown)
    print(markdown)


if __name__ == "__main__":
    main()
