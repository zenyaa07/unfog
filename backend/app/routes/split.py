import os
import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app import prepared
from app.llm import complete_json
from app.prompts import split_prompt

router = APIRouter()

STOPWORDS = {
    "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "is", "are",
    "was", "were", "be", "by", "it", "its", "this", "that", "as", "at", "from", "how",
    "what", "why", "which", "uses", "use", "can", "not", "but", "if", "then", "than",
}
LABEL_MAX = 40


class SplitRequest(BaseModel):
    term: str = Field(min_length=1, max_length=300)
    context: str = Field(default="", max_length=2000)
    question: str = Field(default="", max_length=300)


class RawPiece(BaseModel):
    label: str
    question: str


class LlmSplit(BaseModel):
    pieces: list[RawPiece] = Field(min_length=3, max_length=5)


class RulesSplit(BaseModel):
    pieces: list[RawPiece] = Field(min_length=1, max_length=3)


class Piece(BaseModel):
    id: str
    label: str
    question: str


class SplitResponse(BaseModel):
    pieces: list[Piece]
    trace: list[str]
    provider: str


def slug(term: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", term.lower()).strip("-")[:30] or "term"


def trim(text: str) -> str:
    text = text.strip()
    return text if len(text) <= LABEL_MAX else text[: LABEL_MAX - 1].rstrip() + "…"


def noun_phrases(text: str) -> list[str]:
    phrases: list[str] = []
    current: list[str] = []
    for word in re.findall(r"[A-Za-z][A-Za-z\-']*|[,.;:!?()]", text):
        if word.lower() in STOPWORDS or not word[0].isalpha():
            if current:
                phrases.append(" ".join(current))
                current = []
        else:
            current.append(word)
    if current:
        phrases.append(" ".join(current))
    seen: dict[str, None] = {}
    for p in phrases:
        seen.setdefault(p.lower(), None)
    return list(seen)


def rules_split(term: str, context: str) -> RulesSplit:
    candidates = noun_phrases(term)
    if len(candidates) < 3:
        for p in noun_phrases(context):
            if p not in candidates and p.lower() not in {c.lower() for c in candidates}:
                candidates.append(p)
    candidates = candidates[:3] or [term.strip()]
    return RulesSplit(
        pieces=[
            RawPiece(label=trim(f"What is {c}?"), question=f"What is {c}, in your own words?")
            for c in candidates
        ]
    )


def count_sentences(text: str) -> int:
    return len([s for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s])


def model_for(provider: str) -> str:
    if provider == "gemini":
        return os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
    if provider == "groq":
        return os.getenv("FALLBACK_LLM_MODEL", "openai/gpt-oss-120b")
    return "local rules"


@router.post("/split", response_model=SplitResponse)
async def split(req: SplitRequest) -> SplitResponse:
    trace = [f"Read {count_sentences(req.context)} sentences of context"]
    result, provider = await complete_json(
        split_prompt(req.term, req.context, req.question),
        LlmSplit,
        lambda: rules_split(req.term, req.context),
    )
    pack = prepared.find_pack(req.term, req.context, req.question) if provider == "rules" else None
    if pack:
        trace += [f"Recognised {pack['paper'].split(':')[0]}", f"Split into the {len(pack['parts'])} main parts of the engine"]
        pieces = [Piece(id=prepared.piece_id(p), label=p["label"], question=p["question"]) for p in pack["parts"]]
        trace.append(f"Kept {len(pieces)} pieces")
        return SplitResponse(pieces=pieces, trace=trace, provider=prepared.PROVIDER)
    if provider == "rules":
        trace.append("AI models unavailable, used local rules")
    elif provider == "groq":
        trace.append(f"Gemini unavailable, switched to {model_for('groq')}")
        trace.append(f"Asked {model_for('groq')} for sub-ideas")
    else:
        trace.append(f"Asked {model_for(provider)} for sub-ideas")
    base = slug(req.term)
    pieces = [
        Piece(id=f"p-{base}-{i}", label=trim(p.label), question=p.question)
        for i, p in enumerate(result.pieces, 1)
    ]
    trace.append(f"Kept {len(pieces)} pieces")
    return SplitResponse(pieces=pieces, trace=trace, provider=provider)
