import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routes import split as split_route

client = TestClient(app)
BODY = {
    "term": "backpropagation",
    "context": "Backpropagation computes gradients. It uses the chain rule.",
    "question": "How does backpropagation work?",
}


def test_split_validates_input():
    assert client.post("/split", json={**BODY, "term": ""}).status_code == 422
    assert client.post("/split", json={**BODY, "term": "x" * 301}).status_code == 422
    assert client.post("/split", json={**BODY, "context": "x" * 2001}).status_code == 422
    assert client.post("/split", json={**BODY, "question": "x" * 301}).status_code == 422


def test_split_shape(monkeypatch):
    async def fake(prompt, schema, rules_fallback, **kwargs):
        out = schema(
            pieces=[
                {"label": f"Idea {i}", "question": f"What is idea {i}?"} for i in range(4)
            ]
        )
        return out, "gemini"

    monkeypatch.setattr(split_route, "complete_json", fake)
    monkeypatch.setenv("GEMINI_MODEL", "gemini-test")
    data = client.post("/split", json=BODY).json()
    assert data["provider"] == "gemini"
    assert 3 <= len(data["pieces"]) <= 5
    assert all(len(p["label"]) <= 40 for p in data["pieces"])
    assert len({p["id"] for p in data["pieces"]}) == len(data["pieces"])
    assert data["pieces"][0]["id"] == "p-backpropagation-1"
    assert any("gemini-test" in line for line in data["trace"])
    assert any("2 sentences" in line for line in data["trace"])
    assert any("Kept 4 pieces" in line for line in data["trace"])


def test_split_rules_fallback(monkeypatch):
    async def fake(prompt, schema, rules_fallback, **kwargs):
        return rules_fallback(), "rules"

    monkeypatch.setattr(split_route, "complete_json", fake)
    data = client.post("/split", json=BODY).json()
    assert data["provider"] == "rules"
    assert 1 <= len(data["pieces"]) <= 3
    assert all(p["label"].startswith("What is ") and len(p["label"]) <= 40 for p in data["pieces"])
    assert any("local rules" in line for line in data["trace"])
    assert "AI models unavailable, used local rules" in data["trace"]


def test_split_rules_fallback_minimum_one_piece(monkeypatch):
    async def fake(prompt, schema, rules_fallback, **kwargs):
        return rules_fallback(), "rules"

    monkeypatch.setattr(split_route, "complete_json", fake)
    data = client.post("/split", json={**BODY, "term": "the", "context": ""}).json()
    assert len(data["pieces"]) == 1


def test_split_groq_trace_mentions_gemini_failure(monkeypatch):
    async def fake(prompt, schema, rules_fallback, **kwargs):
        out = schema(pieces=[{"label": f"I{i}", "question": "q"} for i in range(3)])
        return out, "groq"

    monkeypatch.setattr(split_route, "complete_json", fake)
    trace = client.post("/split", json=BODY).json()["trace"]
    assert any(line.startswith("Gemini unavailable, switched to") for line in trace)
    assert any("for sub-ideas" in line for line in trace)
