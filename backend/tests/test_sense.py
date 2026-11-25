import json

from fastapi.testclient import TestClient

from app import llm as llm_module
from app.main import app

client = TestClient(app)


def no_keys(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)


def test_machine_falls_back_to_jet_parts(monkeypatch):
    no_keys(monkeypatch)
    body = client.post("/sense", json={"term": "jet engine"}).json()
    assert body["kind"] == "machine" and body["provider"] == "rules"
    assert [p["label"] for p in body["parts"]][0] == "fan"


def test_idea_falls_back_to_single_node(monkeypatch):
    no_keys(monkeypatch)
    body = client.post("/sense", json={"term": "inflation"}).json()
    assert body["kind"] == "idea" and body["nodes"] == ["inflation"]


def test_ai_result_is_validated_and_used(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "g")

    async def fake(prompt, audio_b64, audio_mime):
        return json.dumps({"kind": "machine", "parts": [{"label": "piston", "shape": "cylinder"}]})

    monkeypatch.setattr(llm_module, "_gemini", fake)
    body = client.post("/sense", json={"term": "piston"}).json()
    assert body["provider"] == "gemini" and body["parts"][0]["shape"] == "cylinder"


def test_bad_shape_falls_through(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "g")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    async def fake(prompt, audio_b64, audio_mime):
        return json.dumps({"kind": "machine", "parts": [{"label": "x", "shape": "blob"}]})

    monkeypatch.setattr(llm_module, "_gemini", fake)
    assert client.post("/sense", json={"term": "engine"}).json()["provider"] == "rules"
