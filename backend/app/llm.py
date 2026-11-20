import os
from collections.abc import Callable

import httpx
from pydantic import BaseModel

from app.log import log_ai

TIMEOUT = 20.0
GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"


async def _gemini(prompt: str, audio_b64: str | None, audio_mime: str) -> str:
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("GEMINI_API_KEY not set")
    model = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
    parts: list[dict] = [{"text": prompt}]
    if audio_b64:
        parts.append({"inline_data": {"mime_type": audio_mime, "data": audio_b64}})
    body = {
        "contents": [{"parts": parts}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        resp = await client.post(
            f"{GEMINI_BASE}/{model}:generateContent",
            headers={"x-goog-api-key": key},
            json=body,
        )
    resp.raise_for_status()
    return resp.json()["candidates"][0]["content"]["parts"][0]["text"]


async def _groq(prompt: str) -> str:
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise RuntimeError("GROQ_API_KEY not set")
    model = os.getenv("FALLBACK_LLM_MODEL", "openai/gpt-oss-120b")
    if "/" not in model:
        model = f"openai/{model}"
    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "response_format": {"type": "json_object"},
    }
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        resp = await client.post(GROQ_URL, headers={"Authorization": f"Bearer {key}"}, json=body)
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"]


async def complete_json(
    prompt: str,
    schema: type[BaseModel],
    rules_fallback: Callable[[], BaseModel],
    audio_b64: str | None = None,
    audio_mime: str = "audio/webm",
) -> tuple[BaseModel, str]:
    # Groq has no audio input and no transcript exists, so it cannot serve audio requests.
    providers: list[tuple[str, Callable]] = [
        ("gemini", lambda: _gemini(prompt, audio_b64, audio_mime))
    ]
    if not audio_b64:
        providers.append(("groq", lambda: _groq(prompt)))

    for name, call in providers:
        try:
            result = schema.model_validate_json(await call())
        except Exception as exc:
            log_ai("provider_failed", name, len(prompt), {"error": type(exc).__name__})
            continue
        log_ai("provider_ok", name, len(prompt), result.model_dump())
        return result, name

    result = rules_fallback()
    log_ai("provider_ok", "rules", len(prompt), result.model_dump())
    return result, "rules"
