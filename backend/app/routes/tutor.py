from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

from app.llm import complete_json
from app.prompts import tutor_prompt

router = APIRouter()

MAX_AUDIO_B64 = 2 * 1024 * 1024
RULES_FOLLOW_UP = "Can you say it in your own words, using one example?"
RULES_MISSING = "AI unavailable, so your explanation was not checked against the source"
OFFLINE_TRACE = "AI unavailable, can't grade this yet"


class TutorRequest(BaseModel):
    pieceLabel: str = Field(min_length=1, max_length=120)
    sourceSentence: str = Field(min_length=1, max_length=600)
    audioB64: str | None = Field(default=None, max_length=MAX_AUDIO_B64)
    audioMime: str = Field(default="audio/webm", pattern=r"^audio/[\w.+-]+(;\s*codecs=[\w.+-]+)?$")
    transcript: str | None = Field(default=None, max_length=2000)
    previousAnswers: list[Annotated[str, Field(max_length=2000)]] = Field(default=[], max_length=2)
    followUpQuestion: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def needs_input(self) -> "TutorRequest":
        if not (self.audioB64 or (self.transcript or "").strip()):
            raise ValueError("audioB64 or transcript is required")
        return self


class Grade(BaseModel):
    transcript: str = ""
    verdict: Literal["understood", "partly", "not_yet"]
    missing_piece: str = ""
    hesitation_noticed: str = ""
    follow_up_question: str = ""


class TutorResponse(BaseModel):
    transcript: str
    verdict: Literal["understood", "partly", "not_yet"]
    missingPiece: str
    followUp: str
    provider: str
    trace: list[str] = []


async def grade(req: TutorRequest) -> tuple[Grade, str]:
    transcript = (req.transcript or "").strip() or None

    def offline() -> Grade:
        return Grade(
            transcript=transcript or "",
            verdict="partly",
            missing_piece=RULES_MISSING,
            follow_up_question=RULES_FOLLOW_UP,
        )

    audio = None if transcript else req.audioB64
    prompt = tutor_prompt(
        req.pieceLabel, req.sourceSentence, transcript, req.previousAnswers, req.followUpQuestion
    )
    result, provider = await complete_json(prompt, Grade, offline, audio_b64=audio, audio_mime=req.audioMime)
    if provider == "rules":
        result = offline()
    return result, provider


@router.post("/tutor", response_model=TutorResponse)
async def tutor(req: TutorRequest) -> TutorResponse:
    result, provider = await grade(req)
    return TutorResponse(
        transcript=result.transcript,
        verdict=result.verdict,
        missingPiece=result.missing_piece,
        followUp=result.follow_up_question,
        provider=provider,
        trace=[OFFLINE_TRACE] if provider == "rules" else [],
    )
