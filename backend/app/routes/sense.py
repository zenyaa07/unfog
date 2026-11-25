import re
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.llm import complete_json

router = APIRouter()

Shape = Literal["cylinder", "box", "cone", "sphere", "torus"]
MACHINE_WORDS = {"engine", "turbine", "motor", "pump", "gearbox", "compressor", "valve", "piston", "generator"}
JET_PARTS = [("fan", "cylinder"), ("compressor", "cone"), ("combustion chamber", "torus"), ("turbine", "cylinder"), ("nozzle", "cone")]


class SenseRequest(BaseModel):
    term: str = Field(min_length=1, max_length=200)
    context: str = Field(default="", max_length=8000)


class Part(BaseModel):
    label: str = Field(max_length=60)
    shape: Shape


class Edge(BaseModel):
    source: str
    target: str
    relation: str = ""


class Sensed(BaseModel):
    kind: Literal["machine", "idea"]
    parts: list[Part] = []
    nodes: list[str] = []
    edges: list[Edge] = []


class SenseResponse(Sensed):
    provider: str


def sense_prompt(term: str, context: str) -> str:
    return (
        f'Topic: "{term}"\nContext: {context[:4000]}\n'
        'Decide if the topic is a physical machine/object ("machine") or an abstract concept ("idea").\n'
        'Machine: list 3-8 parts in order, each {"label": str, "shape": one of cylinder|box|cone|sphere|torus}.\n'
        'Idea: list 4-8 "nodes" (short strings) and "edges" [{"source","target","relation"}] using node strings.\n'
        'Return JSON only: {"kind": "machine"|"idea", "parts": [...], "nodes": [...], "edges": [...]}'
    )


def rules_sense(term: str, context: str) -> Sensed:
    words = set(re.findall(r"[a-z]+", f"{term} {context}".lower()))
    if words & MACHINE_WORDS:
        return Sensed(kind="machine", parts=[Part(label=l, shape=s) for l, s in JET_PARTS])
    return Sensed(kind="idea", nodes=[term.strip()])


@router.post("/sense", response_model=SenseResponse)
async def sense(req: SenseRequest) -> SenseResponse:
    result, provider = await complete_json(
        sense_prompt(req.term, req.context),
        Sensed,
        lambda: rules_sense(req.term, req.context),
    )
    return SenseResponse(**result.model_dump(), provider=provider)
