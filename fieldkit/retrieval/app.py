from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, Request
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from .engine import PROJECTS, Index, load_docs, compare, REVIEW_THRESHOLD

def require_content(value: str) -> str:
    if not any(c.isalnum() for c in value):
        raise ValueError("请至少输入一个汉字、字母或数字")
    return value


Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8192),
                 AfterValidator(require_content)]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    project: Literal["newsroom", "jobatlas"]


class Search(Payload):
    query: Text
    group: str = Field(default="", max_length=128)
    k: int = Field(default=3, ge=1, le=20, strict=True)


class Pair(Payload):
    a: Text
    b: Text


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.indexes = {p: Index(load_docs(p)) for p in PROJECTS}
    yield


app = FastAPI(title="Fieldkit Retrieval", version="1.0", lifespan=lifespan)


@app.get("/health")
def health(request: Request):
    return {"status": "ok", "documents": {p: len(i.docs) for p, i in request.app.state.indexes.items()}}


@app.post("/search")
def search(payload: Search, request: Request):
    index = request.app.state.indexes[payload.project]
    result = index.search(payload.query, payload.group, payload.k)
    return {"hits": result.hits, "low_confidence": result.low_confidence,
            "review_threshold": REVIEW_THRESHOLD, "candidates": result.candidates}


@app.post("/duplicate")
def duplicate(payload: Pair):
    return compare(payload.a, payload.b)
