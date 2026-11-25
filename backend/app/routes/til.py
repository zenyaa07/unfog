from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app import prepared
from app.llm import complete_json
from app.prompts import til_prompt

router = APIRouter()

LINE_MAX = 120
MAX_LINES = 5


class GreenPiece(BaseModel):
    label: str = Field(min_length=1, max_length=60)
    sourceId: str = Field(min_length=1, max_length=64)
    sourceText: str = Field(min_length=1, max_length=600)
    url: str = Field(default="", max_length=2000, pattern=r"^(https?://.*)?$")
    transcript: str = Field(default="", max_length=2000)


class Goal(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=200)


class TilRequest(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    greenPieces: list[GreenPiece] = Field(max_length=20)
    redPieces: list[Annotated[str, Field(max_length=60)]] = Field(default=[], max_length=20)
    goals: list[Goal] = Field(default=[], max_length=3)


class LlmLine(BaseModel):
    text: str = Field(min_length=1, max_length=400)
    sourceId: str = Field(min_length=1, max_length=64)
    goalId: str = Field(default="", max_length=64)


class LlmCard(BaseModel):
    lines: list[LlmLine] = Field(max_length=20)


class Line(BaseModel):
    text: str
    sourceId: str
    goalId: str = ""


class TilResponse(BaseModel):
    lines: list[Line]
    stillRed: list[str]
    provider: str


def clip(text: str, n: int = LINE_MAX) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


def rules_lines(req: TilRequest) -> list[Line]:
    return [Line(text=clip(f"{p.label}: {p.sourceText}"), sourceId=p.sourceId) for p in req.greenPieces[:MAX_LINES]]


def prepared_lines(req: TilRequest) -> list[Line]:
    parts = [(prepared.part_for(p.label, p.sourceText), p) for p in req.greenPieces]
    if not all(part for part, _ in parts):
        return []
    return [Line(text=clip(part["til"]), sourceId=p.sourceId) for part, p in parts[:MAX_LINES]]


def traced_lines(req: TilRequest, card: LlmCard) -> list[Line]:
    known = {p.sourceId for p in req.greenPieces}
    goal_ids = {g.id for g in req.goals}
    kept = [
        Line(text=clip(l.text), sourceId=l.sourceId, goalId=l.goalId if l.goalId in goal_ids else "")
        for l in card.lines
        if l.sourceId in known
    ]
    return kept[:MAX_LINES]


@router.post("/til", response_model=TilResponse)
async def til(req: TilRequest) -> TilResponse:
    if not req.greenPieces:
        return TilResponse(lines=[], stillRed=req.redPieces, provider="rules")
    card, provider = await complete_json(til_prompt(req), LlmCard, lambda: LlmCard(lines=[]))
    lines = traced_lines(req, card)
    if not lines and (packed := prepared_lines(req)):
        lines, provider = packed, prepared.PROVIDER
    if not lines:
        lines, provider = rules_lines(req), "rules"
    return TilResponse(lines=lines, stillRed=req.redPieces, provider=provider)
