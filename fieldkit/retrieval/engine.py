"""Offline index. Fitting reads documents only, never queries or reference labels."""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
import json
import math
from pathlib import Path
import re
import unicodedata
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer
from sklearn.preprocessing import normalize

DATA = Path(__file__).resolve().parents[1] / "data"
PROJECTS = ("newsroom", "jobatlas")
Mode = Literal["bm25", "tfidf", "lsa", "rrf", "rerank"]
Split = Literal["whole", "window"]
REVIEW_THRESHOLD = 0.18
DUP_THRESHOLD = 0.45
RRF_CONSTANT = 60


class Document(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, frozen=True)
    id: str = Field(min_length=1)
    group: str
    title: str = Field(min_length=1)
    text: str = Field(min_length=1)
    source: str = Field(min_length=1)


def load_docs(project: str) -> list[Document]:
    if project not in PROJECTS:
        raise ValueError("unknown project")
    raw = json.loads((DATA / f"{project}.json").read_text(encoding="utf8"))
    docs = [Document.model_validate(d) for d in raw["documents"]]
    if len(docs) < 2 or len({d.id for d in docs}) != len(docs):
        raise ValueError(f"{project}: at least two documents with unique IDs required")
    return docs


def clean(s: str) -> str:
    return unicodedata.normalize("NFKC", s).casefold().strip()


def tokens(s: str) -> list[str]:
    """Chinese character bigrams and separate Latin words / numbers."""
    out = []
    for part in re.findall(r"[\u3400-\u9fff]+|[a-z0-9]+", clean(s)):
        if "\u3400" <= part[0] <= "\u9fff":
            out.extend(part[i:i+2] for i in range(len(part)-1))
        else:
            out.append(part)
    return out


def chunks(doc: Document, split: Split):
    if split == "whole":
        yield f"{doc.title}\n{doc.text}"
        return
    # 32-character windows with 8-character overlap. Do not duplicate a short tail.
    for start in range(0, len(doc.text), 24):
        yield doc.title + "\n" + doc.text[start:start+32]
        if start + 32 >= len(doc.text):
            break


def dot_rows(matrix, q):
    return (matrix @ q.T).toarray().ravel()


def scalar(v):
    return round(float(v), 7)


@dataclass
class SearchResult:
    hits: list[dict]
    low_confidence: bool
    candidates: list[dict]


class Index:
    """Exact BM25 and cosine retrieval for small, fixed document collections."""
    def __init__(self, docs: list[Document], split: Split = "whole"):
        self.docs = docs
        self.parts = [(i, text) for i, doc in enumerate(docs) for text in chunks(doc, split)]
        texts = [text for _, text in self.parts]
        self.terms = CountVectorizer(analyzer=tokens)
        tf = self.terms.fit_transform(texts).astype(float).tocsr()
        lengths = np.asarray(tf.sum(axis=1)).ravel()
        df = np.asarray((tf > 0).sum(axis=0)).ravel()
        idf = np.log1p((len(texts) - df + 0.5) / (df + 0.5))
        norm = 1.2 * (0.25 + 0.75 * lengths / lengths.mean())
        tf.data = tf.data * 2.2 / (tf.data + np.repeat(norm, np.diff(tf.indptr)))
        self.bm25 = tf.multiply(idf).tocsr()
        self.chars = TfidfVectorizer(analyzer="char", ngram_range=(2, 4),
                                     sublinear_tf=True, preprocessor=clean)
        self.vectors = self.chars.fit_transform(texts)
        self.svd = TruncatedSVD(n_components=min(32, max(1, len(texts)//2),
                                                self.vectors.shape[1]-1), random_state=17)
        self.dense = normalize(self.svd.fit_transform(self.vectors))
        # The second stage compares the full title and body, regardless of chunking.
        self.full = TfidfVectorizer(analyzer=tokens, sublinear_tf=True, norm=None)
        self.full_vectors = normalize(self.full.fit_transform([d.title + "\n" + d.text for d in docs]))

    def full_cosine(self, query: str):
        # Include out-of-vocabulary terms in the query norm with df=0. Otherwise
        # one matching phrase in a long unrelated request can score as a perfect fit.
        q = self.full.transform([query])
        unseen_idf = math.log1p(len(self.docs)) + 1
        missing = sum(((1 + math.log(count)) * unseen_idf) ** 2
                      for term, count in Counter(tokens(query)).items()
                      if term not in self.full.vocabulary_)
        norm = math.sqrt(q.multiply(q).sum() + missing)
        if not norm:
            return np.zeros(len(self.docs))
        return dot_rows(self.full_vectors, q) / norm

    def search(self, query: str, group: str = "", k: int = 3,
               mode: Mode = "rerank") -> SearchResult:
        q = self.chars.transform([query])
        scores = {
            "bm25": dot_rows(self.bm25, self.terms.transform([query]).sign()),
            "tfidf": dot_rows(self.vectors, q),
            "lsa": (self.dense @ normalize(self.svd.transform(q)).T).ravel(),
        }
        lexical = self.full_cosine(query)
        # Max pooling prevents a document gaining votes simply because it has more windows.
        pool = {}
        for ci, (i, _) in enumerate(self.parts):
            doc = self.docs[i]
            if group and doc.group != group:
                continue
            record = pool.setdefault(i, {"id": doc.id, "group": doc.group,
                                         "rerank": float(lexical[i]), "rrf": 0.0})
            for method, arr in scores.items():
                if method not in record or arr[ci] > record[method]:
                    record[method] = float(arr[ci])
        def ranked(ids, key):
            return sorted((i for i in ids if pool[i][key] > 1e-12),
                          key=lambda i: (-pool[i][key], pool[i]["id"]))

        # Fusion uses only positive scores, within the selected group.
        for channel in scores:
            for rank, i in enumerate(ranked(pool, channel), 1):
                pool[i]["rrf"] += 1.0 / (RRF_CONSTANT + rank)
        fused = ranked(pool, "rrf")
        for rank, i in enumerate(fused, 1):
            pool[i]["rrf_rank"] = rank
        if mode == "rerank":
            shortlist = fused[:max(10, k)]
            order = ranked(shortlist, "rerank")
        else:
            order = ranked(pool, mode)
        ranks = {i: pos for pos, i in enumerate(order, 1)}
        rows = []
        for i in sorted(pool, key=lambda i: (ranks.get(i, len(pool)+1), pool[i]["id"])):
            row = {name: scalar(value) if isinstance(value, float) else value
                   for name, value in pool[i].items()}
            rows.append({**row, "rank": ranks.get(i), "score": row[mode]})
        hits = [{**self.docs[i].model_dump(), **row} for i, row in zip(order[:k], rows)]
        low = not hits or hits[0]["rerank"] < REVIEW_THRESHOLD
        return SearchResult(hits, low, rows)


def signature(text: str) -> Counter:
    """Conservative identity constraint on explicit quantities, dates and mixed IDs."""
    return Counter(re.findall(r"[a-z]*\d+(?:[.,:/-]\d+)*[a-z%]*|[零〇一二三四五六七八九十百千万亿两]+",
                               clean(text)))


def compare(a: str, b: str, threshold: float = DUP_THRESHOLD) -> dict:
    # Fit on the two inputs so unseen names are represented. The operation is symmetric.
    analyzer = TfidfVectorizer(analyzer="char", ngram_range=(1, 2), preprocessor=clean,
                               sublinear_tf=True)
    vectors = analyzer.fit_transform([a, b])
    similarity = scalar((vectors[0] @ vectors[1].T).toarray()[0, 0])
    conflict = signature(a) != signature(b)
    return {"duplicate": similarity >= threshold and not conflict,
            "score": similarity, "threshold": threshold, "quantity_conflict": conflict,
            "needs_review": similarity >= threshold}
