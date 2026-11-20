import asyncio
import json

import httpx
import pytest
import respx
from pydantic import BaseModel

from app.llm import complete_json

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent"
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"


class Out(BaseModel):
    answer: str


def rules() -> Out:
    return Out(answer="rules")


def gemini_body(text: str) -> dict:
    return {"candidates": [{"content": {"parts": [{"text": text}]}}]}


def groq_body(text: str) -> dict:
    return {"choices": [{"message": {"content": text}}]}


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "g-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-test")
    monkeypatch.setenv("GROQ_API_KEY", "q-key")
    monkeypatch.setenv("FALLBACK_LLM_MODEL", "gpt-oss-120b")


def run(**kwargs):
    return asyncio.run(complete_json("hi", Out, rules, **kwargs))


@respx.mock
def test_gemini_ok():
    route = respx.post(GEMINI_URL).mock(
        return_value=httpx.Response(200, json=gemini_body('{"answer": "g"}'))
    )
    result, provider = run()
    assert provider == "gemini"
    assert result == Out(answer="g")
    sent = json.loads(route.calls[0].request.content)
    assert sent["generationConfig"] == {"responseMimeType": "application/json"}
    assert route.calls[0].request.headers["x-goog-api-key"] == "g-key"


@respx.mock
def test_gemini_429_uses_groq():
    respx.post(GEMINI_URL).mock(return_value=httpx.Response(429))
    groq = respx.post(GROQ_URL).mock(
        return_value=httpx.Response(200, json=groq_body('{"answer": "q"}'))
    )
    result, provider = run()
    assert provider == "groq"
    assert result == Out(answer="q")
    sent = json.loads(groq.calls[0].request.content)
    assert sent["model"] == "openai/gpt-oss-120b"
    assert sent["response_format"] == {"type": "json_object"}


@respx.mock
def test_invalid_json_uses_next():
    respx.post(GEMINI_URL).mock(
        return_value=httpx.Response(200, json=gemini_body('{"wrong": 1}'))
    )
    respx.post(GROQ_URL).mock(
        return_value=httpx.Response(200, json=groq_body('{"answer": "q"}'))
    )
    _, provider = run()
    assert provider == "groq"


@respx.mock
def test_chain_falls_to_rules():
    respx.post(GEMINI_URL).mock(return_value=httpx.Response(500))
    respx.post(GROQ_URL).mock(side_effect=httpx.ConnectTimeout("slow"))
    result, provider = run()
    assert provider == "rules"
    assert result == Out(answer="rules")


@respx.mock
def test_missing_keys_skip_to_rules(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY")
    monkeypatch.delenv("GROQ_API_KEY")
    _, provider = run()
    assert provider == "rules"


@respx.mock
def test_audio_sent_inline_and_groq_skipped():
    gem = respx.post(GEMINI_URL).mock(return_value=httpx.Response(500))
    groq = respx.post(GROQ_URL).mock(
        return_value=httpx.Response(200, json=groq_body('{"answer": "q"}'))
    )
    _, provider = run(audio_b64="QUJD", audio_mime="audio/mp4")
    assert provider == "rules"
    assert not groq.called
    parts = json.loads(gem.calls[0].request.content)["contents"][0]["parts"]
    assert parts[1] == {"inline_data": {"mime_type": "audio/mp4", "data": "QUJD"}}


def test_log_ai_omits_audio(capsys):
    from app.log import log_ai

    log_ai("split", "gemini", 12, {"audio_b64": "AAAA", "ok": True})
    line = json.loads(capsys.readouterr().out)
    assert line["event"] == "split"
    assert line["provider"] == "gemini"
    assert line["prompt_chars"] == 12
    assert "AAAA" not in json.dumps(line)
    assert line["output"] == {"ok": True}
