import asyncio
import os
import re
from urllib.parse import quote_plus

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app import prepared
from app.log import log_ai
from app.routes.resolve import PieceIn

router = APIRouter()

TAVILY_URL = "https://api.tavily.com/search"
WIKI_URL = "https://en.wikipedia.org/w/index.php?search="
TIMEOUT = 15.0
KINDS = ("deeper", "connect", "real_world")


class DirectionsRequest(BaseModel):
    question: str = Field(default="", max_length=300)
    pieces: list[PieceIn] = Field(min_length=1, max_length=20)
    reddestPieceId: str | None = Field(default=None, max_length=80)


class Direction(BaseModel):
    kind: str
    title: str
    url: str
    snippet: str
    targetPieceId: str


class DirectionsResponse(BaseModel):
    directions: list[Direction]


def query_for(kind: str, label: str, question: str) -> str:
    if kind == "deeper":
        return f"{label} explained in depth"
    if kind == "connect":
        return f"how {label} connects to {question}" if question else f"{label} connections"
    return f"{label} real world example"


def wiki_fallback(label: str) -> tuple[str, str, str]:
    term = re.sub(r"^what (is|are) ", "", label.strip(), flags=re.I).rstrip("?").strip()
    # go=Go jumps straight to the article when the term matches one, instead of a results list
    return f"Wikipedia: {term}", f"{WIKI_URL}{quote_plus(term)}&go=Go", ""


def prepared_link(kind: str, label: str) -> tuple[str, str, str] | None:
    part = prepared.part_for(label=label)
    if not part:
        return None
    link = part["links"][KINDS.index(kind) % len(part["links"])]
    return link["title"], link["url"], link["summary"]


async def tavily(query: str) -> tuple[str, str, str] | None:
    key = os.getenv("TAVILY_API_KEY")
    if not key:
        return None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.post(
                TAVILY_URL,
                headers={"Authorization": f"Bearer {key}"},
                json={"query": query, "max_results": 3},
            )
        resp.raise_for_status()
        top = resp.json()["results"][0]
        return top["title"], top["url"], top.get("content", "")[:200]
    except Exception as exc:
        log_ai("tavily_failed", "tavily", len(query), {"error": type(exc).__name__})
        return None


@router.post("/directions", response_model=DirectionsResponse)
async def directions(req: DirectionsRequest) -> DirectionsResponse:
    ids = [p.id for p in req.pieces]
    reddest = req.reddestPieceId if req.reddestPieceId in ids else ids[0]
    others = [p for p in req.pieces if p.id != reddest]
    by_id = {p.id: p for p in req.pieces}
    targets = [reddest] + [p.id for p in others]
    chosen = [(kind, by_id[targets[i % len(targets)]]) for i, kind in enumerate(KINDS)]
    queries = [query_for(kind, t.label, req.question) for kind, t in chosen]
    hits = await asyncio.gather(*(tavily(q) for q in queries))
    out: list[Direction] = []
    for (kind, target), query, hit in zip(chosen, queries, hits):
        title, url, snippet = hit or prepared_link(kind, target.label) or wiki_fallback(target.label)
        out.append(Direction(kind=kind, title=title, url=url, snippet=snippet, targetPieceId=target.id))
    return DirectionsResponse(directions=out)
