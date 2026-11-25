import math
import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.embed import embed
from app import prepared
from app.llm import complete_json
from app.prompts import resolve_prompt
from app.routes.split import STOPWORDS

router = APIRouter()

COSINE_MIN = 0.55
OVERLAP_MIN = 0.3
OFFLINE_TRACE = "AI unavailable, matched by shared keywords"
TOP_PER_PIECE = 3


class PieceIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    label: str = Field(max_length=120)
    question: str = Field(default="", max_length=300)


class SentenceIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    text: str = Field(min_length=1, max_length=600)


class ResolveRequest(BaseModel):
    pieces: list[PieceIn] = Field(min_length=1, max_length=20)
    sentences: list[SentenceIn] = Field(max_length=400)
    url: str = Field(default="", max_length=2000)


class Judgment(BaseModel):
    pieceId: str
    sentenceId: str
    yes: bool
    why: str = ""


class JudgeOut(BaseModel):
    judgments: list[Judgment]


class Match(BaseModel):
    pieceId: str
    sentenceId: str
    score: float
    why: str


class ResolveResponse(BaseModel):
    matches: list[Match]
    provider: str
    trace: list[str] = []


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in STOPWORDS}


def overlap(piece_words: set[str], sentence_words: set[str]) -> float:
    return len(piece_words & sentence_words) / len(piece_words) if piece_words else 0.0


def rules_matches(req: ResolveRequest) -> list[Match]:
    matches: list[Match] = []
    for piece in req.pieces:
        pw = words(f"{piece.label} {piece.question}")
        best: Match | None = None
        for s in req.sentences:
            score = overlap(pw, words(s.text))
            if score >= OVERLAP_MIN and (best is None or score > best.score):
                best = Match(
                    pieceId=piece.id,
                    sentenceId=s.id,
                    score=round(score, 3),
                    why="Shares key words with this idea",
                )
        if best:
            matches.append(best)
    return matches


def covers(target: str, text: str) -> bool:
    # the page may split one paper sentence in two, so a long fragment of it also counts
    return target in text or (len(text) >= 40 and text in target)


def prepared_matches(req: ResolveRequest) -> list[Match]:
    out: list[Match] = []
    for piece in req.pieces:
        part = prepared.part_for(label=piece.label)
        target = prepared.norm(part["source"]) if part else ""
        hit = next((s for s in req.sentences if target and covers(target, prepared.norm(s.text))), None)
        if hit:
            out.append(Match(pieceId=piece.id, sentenceId=hit.id, score=1.0, why=part["why"]))
    return out


@router.post("/resolve", response_model=ResolveResponse)
async def resolve(req: ResolveRequest) -> ResolveResponse:
    piece_texts = [f"{p.label}. {p.question}" for p in req.pieces]
    vectors = await embed(piece_texts + [s.text for s in req.sentences]) if req.sentences else None
    if vectors is None:
        packed = prepared_matches(req)
        if packed:
            return ResolveResponse(matches=packed, provider=prepared.PROVIDER)
        return ResolveResponse(matches=rules_matches(req), provider="rules", trace=[OFFLINE_TRACE])

    pvec, svec = vectors[: len(req.pieces)], vectors[len(req.pieces) :]
    scores: dict[tuple[str, str], float] = {}
    pairs: list[tuple[str, str, str, str, str]] = []
    for piece, pv in zip(req.pieces, pvec):
        ranked = sorted(
            ((cosine(pv, sv), s) for sv, s in zip(svec, req.sentences)),
            key=lambda x: x[0],
            reverse=True,
        )[:TOP_PER_PIECE]
        for score, s in ranked:
            if score < COSINE_MIN:
                continue
            scores[(piece.id, s.id)] = score
            pairs.append((piece.id, piece.label, piece.question, s.id, s.text))
    if not pairs:
        return ResolveResponse(matches=[], provider="embeddings")

    def offline() -> JudgeOut:
        by_piece = {p.id: words(f"{p.label} {p.question}") for p in req.pieces}
        by_sentence = {s.id: words(s.text) for s in req.sentences}
        return JudgeOut(
            judgments=[
                Judgment(
                    pieceId=pid,
                    sentenceId=sid,
                    yes=overlap(by_piece[pid], by_sentence[sid]) >= OVERLAP_MIN,
                    why="Shares key words with this idea",
                )
                for pid, _, _, sid, _ in pairs
            ]
        )

    verdict, provider = await complete_json(resolve_prompt(pairs), JudgeOut, offline)
    best: dict[str, Match] = {}
    for j in verdict.judgments:
        score = scores.get((j.pieceId, j.sentenceId))
        if not j.yes or score is None:
            continue
        cur = best.get(j.pieceId)
        if cur is None or score > cur.score:
            best[j.pieceId] = Match(
                pieceId=j.pieceId, sentenceId=j.sentenceId, score=round(score, 3), why=j.why
            )
    if provider == "rules" and (packed := prepared_matches(req)):
        return ResolveResponse(matches=packed, provider=prepared.PROVIDER)
    return ResolveResponse(
        matches=list(best.values()), provider=provider, trace=[OFFLINE_TRACE] if provider == "rules" else []
    )
