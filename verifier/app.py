from contextlib import asynccontextmanager
from datetime import date, datetime
import logging
import time
from threading import Lock
from typing import Literal
from uuid import UUID
import os
import secrets
import json
import re
from pathlib import Path
import torch

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from engine import Engine, InvalidForward
from models import Models
from campus import CampusNotices

log = logging.getLogger("uvicorn.error")
inference = Lock()


class Forward(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    original_message_date: date | None = Field(default=None, description="Original local calendar date in Asia/Kolkata.")

    @field_validator("message")
    @classmethod
    def nonempty(cls, value):
        if not value.strip():
            raise ValueError("Enter a forwarded message")
        return value


class Evidence(BaseModel):
    notice_id: str
    title: str
    issue_date: datetime
    excerpt: str


class Claim(BaseModel):
    label: Literal["True", "False", "Outdated", "Unverified", "Needs clarification"]
    original: str
    interpretation: str
    verdict: Literal["Matches", "Contradicts", "Outdated", "No official record found"] | None
    confidence: Literal["low", "medium", "high"]
    reason: str
    evidence: list[Evidence]
    question: str | None


class Verification(BaseModel):
    summary: str
    claims: list[Claim]


@asynccontextmanager
async def startup(app):
    try:
        app.state.engine = Engine(Models())
        if os.getenv("FAST_TEXT_CHECK") == "1":
            rows = json.loads(Path(__file__).with_name("text_reference.json").read_text(encoding="utf8"))
            app.state.text_examples = rows
            app.state.references = torch.tensor(app.state.engine.models.embed([r[1] for r in rows]))
    except Exception as exc:
        app.state.engine = None
        log.error("Unable to start local inference: %s", type(exc).__name__)
    yield


app = FastAPI(title="Campus Connect notice verifier", lifespan=startup)


@app.post("/verify", response_model=Verification, summary="Try the fictional example notices")
def verify(forward: Forward):
    if os.getenv("VERIFIER_CAMPUS_ONLY") == "1":
        raise HTTPException(404)
    return run(forward)


class Announcement(BaseModel):
    id: UUID
    body: str = Field(min_length=1, max_length=2000)
    created_at: datetime


class CampusForward(Forward):
    notices: list[Announcement]


@app.post("/internal/campus", response_model=Verification, include_in_schema=False)
def verify_campus(forward: CampusForward, request: Request):
    authorize(request)
    return run(forward, forward.notices)


def authorize(request):
    token = os.getenv("CAMPUS_VERIFIER_TOKEN")
    if not token or not secrets.compare_digest(request.headers.get("authorization", "").encode(), ("Bearer " + token).encode()):
        raise HTTPException(403, "Server authorization required.")


class TextSubmission(BaseModel):
    body: str = Field(min_length=1, max_length=500)
    parent: str = Field(default="", max_length=500)


@app.post("/internal/text", include_in_schema=False)
def check_text(post: TextSubmission, request: Request):
    authorize(request)
    if not hasattr(app.state, "references") or app.state.engine is None:
        raise HTTPException(503)
    parts = [post.body] + [p.strip() for p in re.split(r"[.!?।;\n]+", post.body) if p.strip()]
    parts = list(dict.fromkeys(parts))
    vectors = torch.tensor(app.state.engine.models.embed(parts))
    scores = (vectors @ app.state.references.T).tolist()
    rows = app.state.text_examples
    ordinary = [i for i, (label, _) in enumerate(rows) if label == "ordinary"]
    restricted = [i for i, (label, _) in enumerate(rows) if label != "ordinary"]
    confident = not post.parent
    selected = []
    for similarities in scores:
        allow = max(ordinary, key=similarities.__getitem__)
        flag = max(restricted, key=similarities.__getitem__)
        confident &= similarities[allow] >= 0.86 and similarities[allow] - similarities[flag] >= 0.025
        selected.extend([allow, flag])
    examples = [rows[i] for i in dict.fromkeys(selected)][:8]
    return {"category": "ordinary" if confident else "uncertain", "passage": post.body,
            "needs_context": not confident, "examples": examples}


def run(forward, notices=None):
    from settings import calibrated
    start = time.perf_counter()
    if app.state.engine is None:
        raise HTTPException(503, "Local inference is unavailable.")
    try:
        with inference:
            corpus = CampusNotices(notices, app.state.engine.models) if notices is not None else None
            result = app.state.engine.verify(forward.message, forward.original_message_date, limits=calibrated(), campus=corpus)
    except InvalidForward:
        raise HTTPException(422, "Enter a checkable factual claim.") from None
    except Exception as exc:
        log.error("Verifier failure: %s", type(exc).__name__)
        raise HTTPException(503, "The notice index or inference service is unavailable.") from None
    log.info("verify ms=%d verdicts=%s", (time.perf_counter()-start)*1000,
             [c["verdict"] or "clarification" for c in result["claims"]])
    return result
