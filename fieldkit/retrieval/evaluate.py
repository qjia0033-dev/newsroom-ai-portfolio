"""Run from the Fieldkit root: python -m retrieval.evaluate."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from statistics import mean

from pydantic import BaseModel, ConfigDict, Field

from .engine import (DATA, PROJECTS, DUP_THRESHOLD, REVIEW_THRESHOLD, Index, compare,
                     load_docs, scalar)

BASE = Path(__file__).parent
MODES = ("bm25", "tfidf", "lsa", "rrf", "rerank")


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=1)
    group: str
    expected: list[str]


class Pair(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    a: str = Field(min_length=1)
    b: str = Field(min_length=1)
    duplicate: bool


def measures(rows):
    """Macro recall and reciprocal rank for answerable queries. Negatives reported separately."""
    yes = [r for r in rows if r["expected"]]
    no = [r for r in rows if not r["expected"]]
    if not yes or not no:
        raise ValueError("Both answerable and unanswerable queries are required")
    result = {"positive": len(yes), "negative": len(no),
              "negative_with_hits": sum(bool(r["ids"]) for r in no)}
    for k in (1, 3, 5):
        result[f"recall@{k}"] = scalar(mean(
            len(set(r["ids"][:k]) & set(r["expected"])) / len(r["expected"]) for r in yes))
    result["mrr@5"] = scalar(mean(
        next((1 / n for n, x in enumerate(r["ids"][:5], 1) if x in r["expected"]), 0.0)
        for r in yes))
    return result


def review(rows, level):
    stats = {name: 0 for name in ("correct", "wrong", "held_positive", "held_negative",
                                  "wrong_negative")}
    for r in rows:
        if not r["ids"] or r["score"] < level:
            key = "held_positive" if r["expected"] else "held_negative"
        elif not r["expected"]:
            key = "wrong_negative"
        else:
            key = "correct" if r["ids"][0] in r["expected"] else "wrong"
        stats[key] += 1
    return {"threshold": level, **stats}


def classification(rows, threshold, check_quantities):
    stats = {k: 0 for k in ("tp", "fp", "fn", "tn")}
    for row in rows:
        predict = row["score"] >= threshold and not (check_quantities and row["quantity_conflict"])
        stats[("t" if predict == row["expected"] else "f") + ("p" if predict else "n")] += 1
    tp, fp, fn = stats["tp"], stats["fp"], stats["fn"]
    return {"threshold": threshold, "compare_numbers": check_quantities, **stats,
            "precision": scalar(tp/(tp+fp)) if tp+fp else None,
            "recall": scalar(tp/(tp+fn)) if tp+fn else None,
            "f1": scalar(2*tp / (2*tp + fp + fn)) if 2*tp+fp+fn else None}


def evaluate(project):
    payload = (DATA / f"{project}.json").read_bytes()
    raw = json.loads(payload)
    docs = load_docs(project)
    questions = [Question.model_validate(q) for q in raw["queries"]]
    pairs = [Pair.model_validate(p) for p in raw["pairs"]]
    ids = {doc.id: doc.group for doc in docs}
    if len({(q.group, q.query) for q in questions}) != len(questions):
        raise ValueError(f"{project}: repeated query")
    for q in questions:
        if len(set(q.expected)) != len(q.expected) or any(
                i not in ids or (q.group and ids[i] != q.group) for i in q.expected):
            raise ValueError(f"{project}: invalid judgment {q}")
    results = []
    for split in ("whole", "window"):
        index = Index(docs, split)
        for scoped in (False, True):
            for mode in MODES:
                rows = []
                for q in questions:
                    found = index.search(q.query, q.group if scoped else "", k=5, mode=mode)
                    row = {**q.model_dump(), "ids": [doc["id"] for doc in found.hits],
                           "score": found.hits[0]["score"] if found.hits else None}
                    rows.append(row)
                    # The live configuration has full candidate traces. Every variant keeps
                    # its top five, including method-specific scores and original IDs.
                    if mode == "rerank" and split == "whole" and scoped:
                        row["candidates"] = found.candidates
                        row["accepted"] = not found.low_confidence
                    else:
                        row["scores"] = [doc["score"] for doc in found.hits]
                results.append({"split": split, "chunks": len(index.parts), "scoped": scoped,
                                "mode": mode, **measures(rows), "cases": rows})
    live = next(r for r in results if r["mode"] == "rerank" and r["scoped"] and r["split"] == "whole")
    gate = [review(live["cases"], t) for t in (0.1, REVIEW_THRESHOLD, 0.25, 0.35)]
    dupes = [{"a": p.a, "b": p.b, "expected": p.duplicate, **compare(p.a, p.b)} for p in pairs]
    bounds = [classification(dupes, t, guard) for guard in (False, True)
              for t in (0.35, DUP_THRESHOLD, 0.55, 0.65, 0.75)]
    return {"project": project, "dataset_sha256": hashlib.sha256(payload).hexdigest(),
            "documents": len(docs), "queries": len(questions), "ranking": results, "review": gate,
            "classification": bounds, "pairs": dupes}


def report(data):
    lines = ["# 检索与查重复测", "",
             "本地离线运行。文档用于建索引，问题与人工预期只用于评分。当前样本用于开发和回归，不能推算实际编辑或求职者的使用效果。",
             "",
             "第一张表只统计有答案的问题。召回率按每条问题的预期文档集合分别计算再取平均。MRR@5 只看前五项中首个正确答案的倒数排名，没找到记 0。"
             "无答案问题单独检查。每种方法都比较全库和按分组检索，空分组表示不限。窗口按正文每 32 字切一段，重叠 8 字。",
             "", "服务使用整篇、按分组、RRF 融合再重排。分数为相似度，不是正确概率。"
             "多个阈值在同一批样本上比较，不能作为独立盲测。查重只提示人工复核，数字字符串不一致时不判为重复。",
             "", "实验选择、失败原因与适用范围见 [复盘](README.md)。完整候选、逐题得分和预期答案见 [results.json](results.json)。", ""]
    lines.extend(["## 改变同一个条件后，结果如何变化", "",
                  "每列使用相同问题。前三命中只统计有答案的题目，数字是前三条中至少找到一份预期资料的问题数。"
                  "按分组列只改变检索范围。重排列再按原文核对共同词，剔除没有共同词的候选。", "",
                  "|项目|全库融合|按分组融合|按分组再重排|有答案的问题|",
                  "|---|---:|---:|---:|---:|"])
    for d in data:
        comparisons = []
        for scoped, mode in ((False, "rrf"), (True, "rrf"), (True, "rerank")):
            variant = next(r for r in d["ranking"] if r["split"] == "whole"
                           and r["scoped"] == scoped and r["mode"] == mode)
            comparisons.append(sum(bool(set(q["ids"][:3]) & set(q["expected"])) for q in variant["cases"]))
        lines.append(f"|{d['project']}|{comparisons[0]}|{comparisons[1]}|{comparisons[2]}|{variant['positive']}|")
    lines.extend(["", "查重用相同配对，固定核对数字，只改变相似度下限。"
                  "这批样本参与了阈值选择。降低下限可以让更多相似写法进入人工复核，不能保证地点、编号或对象正确。",
                  "", "|项目|0.55 找回|0.45 找回|0.55 误报|0.45 误报|", "|---|---:|---:|---:|---:|"])
    for d in data:
        before, after = [next(v for v in d["classification"]
                              if v["compare_numbers"] and v["threshold"] == t) for t in (0.55, DUP_THRESHOLD)]
        pos = before["tp"] + before["fn"]
        neg = before["fp"] + before["tn"]
        lines.append(f"|{d['project']}|{before['tp']}/{pos}|{after['tp']}/{pos}|"
                     f"{before['fp']}/{neg}|{after['fp']}/{neg}|")
    lines.append("")
    for d in data:
        lines += [f"## {d['project']}", "",
                  f"{d['documents']} 份资料，{d['ranking'][0]['positive']} 条有答案，"
                  f"{d['ranking'][0]['negative']} 条无答案，{len(d['pairs'])} 对查重样本。", "",
                  "|切分|分组|排序|R@1|R@3|R@5|MRR@5|", "|---|---|---|---:|---:|---:|---:|"]
        for r in d["ranking"]:
            lines.append(f"|{r['split']}|{'是' if r['scoped'] else '否'}|{r['mode']}|"
                         f"{r['recall@1']:.3f}|{r['recall@3']:.3f}|{r['recall@5']:.3f}|{r['mrr@5']:.3f}|")
        lines += ["", "### 首项能否交给下一步", "",
                  "|最低分|首项正确|首项错误|有答案但拦下|无答案且拦下|无答案却放行|",
                  "|---|---:|---:|---:|---:|---:|"]
        for r in d["review"]:
            lines.append(f"|{r['threshold']}{'（当前）' if r['threshold']==REVIEW_THRESHOLD else ''}"
                         f"|{r['correct']}|{r['wrong']}|{r['held_positive']}|{r['held_negative']}|{r['wrong_negative']}|")
        lines += ["", "### 查重", "", "|最低分|核对数字|正确标记|误报|漏报|正确排除|精确率|召回率|F1|",
                  "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
        for r in d["classification"]:
            current = r["compare_numbers"] and r["threshold"] == DUP_THRESHOLD
            lines.append(f"|{r['threshold']}{'（当前）' if current else ''}|{'是' if r['compare_numbers'] else '否'}"
                         f"|{r['tp']}|{r['fp']}|{r['fn']}|{r['tn']}|" +
                         "|".join(f"{r[key]:.3f}" if r[key] is not None else "无分母"
                                  for key in ("precision", "recall", "f1")) + "|")
        lines += ["", "### 当前配置的逐项偏差", ""]
        live = next(r for r in d["ranking"] if r["mode"] == "rerank" and r["scoped"] and r["split"] == "whole")
        for q in live["cases"]:
            if q["accepted"] and q["ids"][0] not in q["expected"]:
                issue = "首项不符" if q["expected"] else "无答案却放行"
            elif not q["accepted"] and q["expected"]:
                issue = "低分拦下" if q["ids"] else "无候选"
            else:
                continue
            lines.append(f"- {issue}，{q['query']}。预期 {', '.join(q['expected']) or '无'}，"
                         f"首项 {q['ids'][0] if q['ids'] else '无'}，得分 {q['score'] if q['ids'] else '无'}。")
        for p in d["pairs"]:
            if p["duplicate"] != p["expected"]:
                reason = "相似度过高" if p["duplicate"] else (
                    "数字表达不同" if p["quantity_conflict"] and p["score"] >= DUP_THRESHOLD else "相似度过低")
                lines.append(f"- 查重{'误报' if p['duplicate'] else '漏报'}，{reason}（{p['score']}）。"
                             f"「{p['a']}」与「{p['b']}」。")
        lines.append("")
    return "\n".join(lines)


if __name__ == "__main__":
    data = [evaluate(p) for p in PROJECTS]
    (BASE / "results.json").write_text(json.dumps(data, ensure_ascii=False, allow_nan=False,
                                                 separators=(",", ":")) + "\n", encoding="utf8")
    (BASE / "REPORT.md").write_text(report(data), encoding="utf8")
    for d in data:
        print(d["project"], d["review"][1], d["classification"][6])
