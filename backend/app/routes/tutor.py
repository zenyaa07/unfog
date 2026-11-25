from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

from app import prepared
from app.llm import complete_json
from app.prompts import connect_question_prompt, tutor_prompt

router = APIRouter()

MAX_AUDIO_B64 = 2 * 1024 * 1024
RULES_FOLLOW_UP = "Can you say it in your own words, using one example?"
RULES_MISSING = "AI unavailable, so your explanation was not checked against the source"
OFFLINE_TRACE = "AI unavailable, can't grade this yet"


class RelatedPiece(BaseModel):
    label: str = Field(min_length=1, max_length=120)
    sourceSentence: str = Field(min_length=1, max_length=600)


def connect_fallback(label: str, related: list[RelatedPiece]) -> str:
    return f"How does the {label.lower()} connect to the {related[0].label.lower()}?"


class TutorRequest(BaseModel):
    pieceLabel: str = Field(min_length=1, max_length=120)
    sourceSentence: str = Field(min_length=1, max_length=600)
    audioB64: str | None = Field(default=None, max_length=MAX_AUDIO_B64)
    audioMime: str = Field(default="audio/webm", pattern=r"^audio/[\w.+-]+(;\s*codecs=[\w.+-]+)?$")
    transcript: str | None = Field(default=None, max_length=2000)
    previousAnswers: list[Annotated[str, Field(max_length=2000)]] = Field(default=[], max_length=2)
    followUpQuestion: str = Field(default="", max_length=300)
    related: list[RelatedPiece] = Field(default=[], max_length=4)
    question: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def needs_input(self) -> "TutorRequest":
        if not (self.audioB64 or (self.transcript or "").strip()):
            raise ValueError("audioB64 or transcript is required")
        return self


class Highlight(BaseModel):
    text: str
    kind: str


class Grade(BaseModel):
    transcript: str = ""
    verdict: Literal["understood", "partly", "not_yet"]
    missing_piece: str = ""
    hesitation_noticed: str = ""
    follow_up_question: str = ""
    misconception: str = ""
    highlights: list[Highlight] = []


class TutorResponse(BaseModel):
    transcript: str
    verdict: Literal["understood", "partly", "not_yet"]
    missingPiece: str
    followUp: str
    misconception: str = ""
    highlights: list[Highlight] = []
    provider: str
    trace: list[str] = []


async def grade(req: TutorRequest) -> tuple[Grade, str]:
    transcript = (req.transcript or "").strip() or None

    def offline() -> Grade:
        return Grade(
            transcript=transcript or "",
            verdict="partly",
            missing_piece=RULES_MISSING,
            follow_up_question=connect_fallback(req.pieceLabel, req.related) if req.related else RULES_FOLLOW_UP,
        )

    audio = None if transcript else req.audioB64
    prompt = tutor_prompt(
        req.pieceLabel,
        req.sourceSentence,
        transcript,
        req.previousAnswers,
        req.followUpQuestion,
        [(r.label, r.sourceSentence) for r in req.related],
        req.question,
    )
    result, provider = await complete_json(prompt, Grade, offline, audio_b64=audio, audio_mime=req.audioMime)
    if provider == "rules":
        part = prepared.part_for(req.pieceLabel, req.sourceSentence)
        if part:
            return prepared_grade(part, transcript, req.previousAnswers), prepared.PROVIDER
        result = offline()
    if result.misconception and result.verdict == "understood":
        result.verdict = "partly"
    result.highlights = [Highlight(**h) for h in filter_highlights(result.transcript or transcript or "", result.highlights)]
    return result, provider


def filter_highlights(transcript: str, items: list) -> list[dict]:
    lowered = transcript.lower()
    kept: list[dict] = []
    for item in items:
        data = item if isinstance(item, dict) else item.model_dump()
        text, kind = (data.get("text") or "").strip(), data.get("kind")
        at = lowered.find(text.lower()) if text else -1
        if at < 0 or kind not in ("right", "wrong"):
            continue
        entry = {"text": transcript[at : at + len(text)], "kind": kind}
        if entry not in kept:
            kept.append(entry)
    return kept


def prepared_grade(part: dict, transcript: str | None, previous: list[str]) -> Grade:
    if not transcript:
        return Grade(verdict="partly", missing_piece=part["facts"][0]["missing"], follow_up_question=part["question"])
    wrong = prepared.misconception(part, transcript)
    verdict, fact = prepared.grade(part, " ".join([*previous, transcript]))
    if wrong:
        return Grade(
            transcript=transcript,
            verdict="not_yet" if verdict == "not_yet" else "partly",
            missing_piece=fact["missing"] if fact else "",
            follow_up_question=wrong["recheck"],
            misconception=wrong["text"],
            highlights=prepared.highlights(part, transcript),
        )
    return Grade(
        transcript=transcript,
        verdict=verdict,
        missing_piece=fact["missing"] if fact else "",
        follow_up_question=fact["followUp"] if fact else "",
        highlights=prepared.highlights(part, transcript),
    )


@router.post("/tutor", response_model=TutorResponse)
async def tutor(req: TutorRequest) -> TutorResponse:
    result, provider = await grade(req)
    return TutorResponse(
        transcript=result.transcript,
        verdict=result.verdict,
        missingPiece=result.missing_piece,
        followUp=result.follow_up_question,
        misconception=result.misconception if provider != "rules" else "",
        highlights=[] if provider == "rules" else result.highlights,
        provider=provider,
        trace=[OFFLINE_TRACE] if provider == "rules" else [],
    )


class QuestionRequest(BaseModel):
    pieceLabel: str = Field(min_length=1, max_length=120)
    sourceSentence: str = Field(min_length=1, max_length=600)
    related: list[RelatedPiece] = Field(min_length=1, max_length=4)


class QuestionOut(BaseModel):
    question: str = Field(min_length=1, max_length=300)


class QuestionResponse(BaseModel):
    question: str
    provider: str


@router.post("/tutor/question", response_model=QuestionResponse)
async def connect_question(req: QuestionRequest) -> QuestionResponse:
    def offline() -> QuestionOut:
        return QuestionOut(question=connect_fallback(req.pieceLabel, req.related))

    related = [(r.label, r.sourceSentence) for r in req.related]
    result, provider = await complete_json(connect_question_prompt(req.pieceLabel, req.sourceSentence, related), QuestionOut, offline)
    part = prepared.part_for(req.pieceLabel, req.sourceSentence) if provider == "rules" else None
    if part:
        return QuestionResponse(question=part["connect"], provider=prepared.PROVIDER)
    return QuestionResponse(question=result.question, provider=provider)
