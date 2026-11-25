import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app import prepared
from app.llm import complete_json
from app.prompts import goals_prompt

router = APIRouter()

GOAL_COUNT = 3
TEXT_MAX = 90
IDS = ["g1", "g2", "g3"]


class GoalsRequest(BaseModel):
    brief: str = Field(min_length=1, max_length=2000)


class LlmGoal(BaseModel):
    text: str = Field(min_length=1, max_length=400)


class LlmGoals(BaseModel):
    goals: list[LlmGoal]


class Goal(BaseModel):
    id: str
    text: str


class GoalsResponse(BaseModel):
    goals: list[Goal]
    provider: str


def clip(text: str, n: int = TEXT_MAX) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


def split_parts(brief: str) -> list[str]:
    parts = [p.strip(" \t.;:") for p in re.split(r"(?<=[.!?])\s+|\n+", brief)]
    parts = [p for p in parts if p]
    if len(parts) < GOAL_COUNT:
        parts = [q.strip(" \t.;:") for p in parts for q in re.split(r",\s*(?:and\s+)?|\s+and\s+", p)]
        parts = [p for p in parts if p]
    return parts


def rules_goals(brief: str) -> list[Goal]:
    parts = split_parts(brief)[:GOAL_COUNT]
    while len(parts) < GOAL_COUNT:
        parts.append(f"Find a source for: {clip(brief, 60)}")
    return [Goal(id=IDS[i], text=clip(text)) for i, text in enumerate(parts)]


@router.post("/goals", response_model=GoalsResponse)
async def goals(req: GoalsRequest) -> GoalsResponse:
    card, provider = await complete_json(
        goals_prompt(req.brief), LlmGoals, lambda: LlmGoals(goals=[])
    )
    if len(card.goals) != GOAL_COUNT:
        pack = prepared.find_pack(req.brief)
        if pack and len(pack.get("goals", [])) == GOAL_COUNT:
            return GoalsResponse(goals=[Goal(id=IDS[i], text=t) for i, t in enumerate(pack["goals"])], provider=prepared.PROVIDER)
        return GoalsResponse(goals=rules_goals(req.brief), provider="rules")
    return GoalsResponse(
        goals=[Goal(id=IDS[i], text=clip(g.text)) for i, g in enumerate(card.goals)],
        provider=provider,
    )
