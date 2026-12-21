from __future__ import annotations

import hashlib
import json

from fastapi.testclient import TestClient
import pytest

from .app import app
from .engine import (DATA, PROJECTS, REVIEW_THRESHOLD, Document, Index, chunks,
                     compare, load_docs)
from .evaluate import BASE, classification, measures, review


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as service:
        yield service


def test_health(client):
    check = client.get("/health")
    assert check.status_code == 200
    assert check.json()["documents"] == {p: len(load_docs(p)) for p in PROJECTS}


@pytest.mark.parametrize("project", PROJECTS)
def test_service_isolation_and_live_trace(client, project):
    sample = json.loads((DATA / f"{project}.json").read_text())["queries"][0]
    request = {"project": project, "query": sample["query"], "group": sample["group"], "k": 1}
    result = client.post("/search", json=request).json()
    assert not result["low_confidence"]
    assert len(result["hits"]) == 1
    hit = result["hits"][0]
    assert hit["id"] in sample["expected"] and hit["text"] and hit["source"]
    assert hit["score"] >= REVIEW_THRESHOLD
    assert hit["rank"] == 1
    valid = {doc.id for doc in load_docs(project) if not sample["group"] or doc.group == sample["group"]}
    assert {row["id"] for row in result["candidates"]} == valid
    assert {"bm25", "tfidf", "lsa", "rrf", "rerank"} <= hit.keys()


@pytest.mark.parametrize("value", ["", " \t", "！？＄。", "😶###", "——", "_()_"])
def test_reject_non_content(client, value):
    assert client.post("/search", json={"project": "newsroom", "query": value}).status_code == 422
    for a, b in [(value, "新闻"), ("新闻", value)]:
        assert client.post("/duplicate", json={"project": "newsroom", "a": a, "b": b}).status_code == 422


@pytest.mark.parametrize("change", [{"k": 0}, {"k": 21}, {"k": True}, {"project": "unknown"},
                                    {"query": "q"*8193}, {"expected": ["n01"]}])
def test_reject_invalid_fields(client, change):
    assert client.post("/search", json={"project": "newsroom", "query": "新闻", **change}).status_code == 422


def test_empty_search_does_not_return_irrelevant_sources(client):
    for extra in ({"group": "不存在的栏目"}, {"query": "xyzqxyzqxyzq"}):
        response = client.post("/search", json={"project": "newsroom", "query": "投资", **extra}).json()
        assert response["low_confidence"] is True
        assert response["hits"] == []


def test_duplicates_reordered_and_changed(client):
    def check(a, b):
        out = client.post("/duplicate", json={"project": "newsroom", "a": a, "b": b})
        assert out.status_code == 200
        return out.json()
    a = "远山家具第三季度在槟城新开十二家店"
    b = "第三季度，远山家具在槟城新增十二间门店"
    assert check(a, a)["score"] == 1
    assert check(a, b) == check(b, a) and check(a, b)["duplicate"]
    change = check(a, a.replace("第三", "第四"))
    assert change["quantity_conflict"] and not change["duplicate"] and change["needs_review"]
    assert not compare("analysis A10", "analysis A11")["duplicate"]


def test_empty_terms_and_oov_are_not_confident():
    index = Index(load_docs("jobatlas"))
    assert index.search("的").low_confidence
    assert index.search("SQL " + " ".join(f"unseen{i}" for i in range(100))).low_confidence


def test_window_coverage_and_single_vote():
    docs = [Document(id=str(i), title=f"栏目{i}", group="文章", text="正文资料"*20 + str(i),
                     source="样例") for i in range(4)]
    split = list(chunks(docs[0], "window"))
    assert len(split) > 1 and split[-1].endswith(docs[0].text[-8:])
    result = Index(docs, "window").search("正文资料", k=10)
    assert len(result.hits) == len({h["id"] for h in result.hits}) == 4


def test_metrics_have_distinct_denominators():
    rows = [{"expected": ["x", "y"], "ids": ["z", "y"], "score": 0.25},
            {"expected": [], "ids": [], "score": None}]
    m = measures(rows)
    assert m["recall@1"] == 0 and m["recall@3"] == m["mrr@5"] == 0.5
    assert review(rows, 0.2)["held_negative"] == 1
    assert review(rows, 0.2)["wrong"] == 1
    check = classification([{"expected": True, "score": 0.5, "quantity_conflict": True}], 0.4, True)
    assert check["precision"] is None and check["fn"] == 1


def test_saved_dataset_hashes_and_all_live_predictions(client):
    saved = json.loads((BASE / "results.json").read_text())
    assert len(saved) == len(PROJECTS)
    for report in saved:
        project = report["project"]
        assert hashlib.sha256((DATA / f"{project}.json").read_bytes()).hexdigest() == report["dataset_sha256"]
        live = next(r for r in report["ranking"] if r["mode"] == "rerank" and r["scoped"] and r["split"] == "whole")
        for row in live["cases"]:
            response = client.post("/search", json={"project": project, "query": row["query"],
                                                      "group": row["group"], "k": 3}).json()
            assert [h["id"] for h in response["hits"]] == row["ids"][:3]
            assert response["low_confidence"] != row["accepted"]
        for row in report["pairs"]:
            response = client.post("/duplicate", json={"project": project, "a": row["a"], "b": row["b"]})
            assert response.json()["duplicate"] == row["duplicate"]
