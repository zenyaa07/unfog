from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, field_validator, model_validator

from app import prepared
from app.llm import complete_json
from app.prompts import explainer_prompt

router = APIRouter()

CAPTION_MAX = 90
MAX_ACTORS = 8
MAX_MOVE_MS = 1500
BOUND = 5

Position = Annotated[list[float], Field(min_length=3, max_length=3)]


class ExplainerRequest(BaseModel):
    pieceLabel: str = Field(min_length=1, max_length=120)
    sourceSentence: str = Field(min_length=1, max_length=600)
    missingPiece: str = Field(default="", max_length=300)


class Actor(BaseModel):
    id: str = Field(min_length=1, max_length=32)
    shape: Literal["box", "sphere", "chain_link", "arrow"]
    color: Literal["red", "amber", "green", "blue"]
    position: Position

    @field_validator("position")
    @classmethod
    def in_bounds(cls, v: list[float]) -> list[float]:
        if not all(-BOUND <= c <= BOUND for c in v):
            raise ValueError("position out of bounds")
        return v


class Move(BaseModel):
    actorId: str = Field(min_length=1, max_length=32)
    to: Position
    ms: int = Field(ge=0, le=MAX_MOVE_MS)

    @field_validator("to")
    @classmethod
    def in_bounds(cls, v: list[float]) -> list[float]:
        if not all(-BOUND <= c <= BOUND for c in v):
            raise ValueError("position out of bounds")
        return v


class Step(BaseModel):
    caption: str = Field(min_length=1, max_length=CAPTION_MAX)
    actors: list[Actor] = []
    moves: list[Move] = []


class Script(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    steps: list[Step]

    @model_validator(mode="after")
    def check_actors_and_moves(self) -> "Script":
        if self.steps and not self.steps[0].actors:
            raise ValueError("first step needs an actor")
        known: set[str] = set()
        for step in self.steps:
            for actor in step.actors:
                if actor.id in known:
                    raise ValueError("duplicate actor id")
                known.add(actor.id)
            if any(m.actorId not in known for m in step.moves):
                raise ValueError("move references unknown actor")
        if len(known) > MAX_ACTORS:
            raise ValueError("too many actors")
        return self


class LlmScript(Script):
    steps: list[Step] = Field(min_length=3, max_length=5)


class CardScript(Script):
    steps: list[Step] = Field(min_length=1, max_length=1)


class ExplainerResponse(Script):
    steps: list[Step] = Field(min_length=1, max_length=5)
    provider: str


def card(req: ExplainerRequest) -> CardScript:
    return CardScript(
        title=req.pieceLabel.strip()[:80] or "Explainer",
        steps=[
            Step(
                caption=req.sourceSentence.strip()[:CAPTION_MAX].rstrip(),
                actors=[Actor(id="card", shape="box", color="amber", position=[0, 0, 0])],
            )
        ],
    )


def prepared_script(req: ExplainerRequest) -> CardScript | None:
    part = prepared.part_for(req.pieceLabel, req.sourceSentence)
    if not part:
        return None
    xs = [-3 + 6 * i / max(len(part["explainer"]) - 1, 1) for i in range(len(part["explainer"]))]
    steps = [
        Step(
            caption=text,
            actors=[Actor(id="air", shape="sphere", color="blue", position=[xs[0], 0, 0])] if i == 0 else [],
            moves=[] if i == 0 else [Move(actorId="air", to=[xs[i], 0, 0], ms=1200)],
        )
        for i, text in enumerate(part["explainer"])
    ]
    return PreparedScript(title=part["label"], steps=steps)


class PreparedScript(Script):
    steps: list[Step] = Field(min_length=1, max_length=5)


@router.post("/explainer", response_model=ExplainerResponse)
async def explainer(req: ExplainerRequest) -> ExplainerResponse:
    result, provider = await complete_json(
        explainer_prompt(req.pieceLabel, req.sourceSentence, req.missingPiece),
        LlmScript,
        lambda: prepared_script(req) or card(req),
    )
    if isinstance(result, PreparedScript):
        provider = prepared.PROVIDER
    return ExplainerResponse(**result.model_dump(), provider=provider)
